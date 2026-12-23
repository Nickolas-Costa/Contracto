"""Leitura de PDFs que o próprio Contracto gerou: reconhece o modelo pelo texto fixo e lê cada campo no retângulo dele.

A geração achata os campos (viram texto comum na posição do campo); o modelo em branco diz onde cada campo estava e
o mapeamento diz de que dado ele veio. Aqui se faz o caminho de volta: retângulo → texto → regra → campo do perfil.
"""
import re
from dataclasses import dataclass
from pathlib import Path

import pypdfium2

from services.generator_service import obter_mapeamento_formulario, resolver_caminho_formulario
from services.pdf_service import PDFIUM_LOCK
from utils.filename_utils import remover_acentos

SEMELHANCA_MINIMA = 0.75   # parte das palavras fixas do modelo que precisa aparecer no documento
_MESES = ("janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro")
_PALAVRA = re.compile(r"[a-z0-9]{4,}")
_cache: dict[tuple[str, float], "_Modelo"] = {}


@dataclass
class _Modelo:
    paginas: int
    palavras: set[str]
    campos: list[tuple[str, int, tuple[float, float, float, float], str]]  # nome, página, retângulo, texto fixo dentro dele
    origem_pagina: list[tuple[float, float]]


def _palavras(texto: str) -> set[str]:
    return set(_PALAVRA.findall(remover_acentos(texto).lower()))


def _letras(pagina) -> list[tuple[float, float, str]]:
    """(x, y) do centro de cada letra da página, em ordem de leitura."""
    tp = pagina.get_textpage()
    try:
        letras = []
        for i in range(tp.count_chars()):
            c = tp.get_text_range(i, 1)
            if c and (c == " " or not c.isspace()):
                esq, base, dir_, topo = tp.get_charbox(i)
                letras.append(((esq + dir_) / 2, (base + topo) / 2, c))
        return letras
    finally:
        tp.close()


def _dentro(letras, ret, dx=0.0, dy=0.0) -> str:
    esq, base, dir_, topo = ret
    return " ".join("".join(c for x, y, c in letras if esq <= x - dx <= dir_ and base <= y - dy <= topo).split())


def _origem(pagina) -> tuple[float, float]:
    esq, base, _, _ = pagina.get_mediabox()
    return esq, base


def _modelo(caminho: Path) -> "_Modelo | None":
    from services.geometria_formulario import ler_widgets
    chave = (str(caminho), caminho.stat().st_mtime)
    if chave not in _cache:
        try:
            widgets, _ = ler_widgets(caminho)
        except Exception:  # modelo do usuário corrompido: só não serve de referência
            return None
        doc = pypdfium2.PdfDocument(str(caminho))
        try:
            letras = [_letras(doc[i]) for i in range(len(doc))]
            texto = " ".join(doc[i].get_textpage().get_text_range() for i in range(len(doc)))
            campos = [(w.nome, w.pagina, w.ret, _dentro(letras[w.pagina], w.ret)) for w in widgets if w.pagina < len(doc)]
            _cache[chave] = _Modelo(len(doc), _palavras(texto), campos, [_origem(doc[i]) for i in range(len(doc))])
        finally:
            doc.close()
    return _cache[chave]


def _sem_texto_fixo(valor: str, fixo: str) -> str:
    """Tira do valor lido as palavras que o modelo em branco já tem dentro do retângulo (rótulos, linhas)."""
    restantes = valor.split()
    for p in fixo.split():
        if p in restantes:
            restantes.remove(p)
    return " ".join(restantes)


def _data(dia: str, mes: str, ano: str) -> str:
    mes_n = mes if mes.isdigit() else str(_MESES.index(remover_acentos(mes).lower()) + 1) if remover_acentos(mes).lower() in _MESES else ""
    return f"{int(dia):02d}/{int(mes_n):02d}/{ano}" if dia.isdigit() and mes_n and re.fullmatch(r"\d{4}", ano) else ""


def _data_por_extenso(valor: str) -> str:
    m = re.fullmatch(r"(\d{1,2})\s+de\s+(\w+)\s+de\s+(\d{4})", valor.strip(), re.IGNORECASE)
    return _data(*m.groups()) if m else valor


def _molde_para_regex(molde: str) -> tuple[re.Pattern, list[str]]:
    """'Eu, {participante.nome}, CPF {x}.' → regex com um grupo por espaço reservado (o último guloso, até o fim)."""
    partes = re.split(r"\{([^{}]+)\}", molde)
    literais, origens = partes[0::2], partes[1::2]
    lit = lambda s: r"\s*".join(re.escape(t) for t in s.split()) if s.strip() else ""
    corpo = lit(literais[0])
    for i, _ in enumerate(origens):
        corpo += (r"\s*(.+?)\s*" if i < len(origens) - 1 else r"\s*(.+)\s*") + lit(literais[i + 1])
    return re.compile(corpo + r"\s*$", re.IGNORECASE | re.DOTALL), origens


def _desfazer(regra, lido: str) -> list[tuple[str, str]]:
    """Valor lido de um campo do PDF → [(origem, valor)] conforme a regra que o preencheu."""
    if isinstance(regra, str):
        return [(regra, lido)]
    if not isinstance(regra, dict) or "constante" in regra:
        return []
    condicoes = regra.get("condicoes") or []
    if condicoes and "valor_verdadeiro" in regra:
        # Marca ("X") que só aparece com uma condição de um campo e um valor: a marca revela o valor.
        if len(condicoes) == 1 and len(condicoes[0]) == 1:
            (origem, aceitos), = condicoes[0].items()
            if len(aceitos) == 1 and lido.casefold() == str(regra["valor_verdadeiro"]).strip().casefold():
                return [(origem, str(aceitos[0]))]
        return []
    if "modelo" in regra:
        padrao, origens = _molde_para_regex(str(regra["modelo"]))
        m = padrao.search(lido)
        return [(o, v.strip(" ,.;")) for o, v in zip(origens, m.groups()) if v.strip(" ,.;")] if m else []
    origem = regra.get("origem")
    if not isinstance(origem, str) or not origem:
        return []
    inverso = {str(v).casefold(): k for k, v in (regra.get("mapa") or {}).items()}
    return [(origem, inverso.get(lido.casefold(), lido))]


def _chave(origem: str) -> tuple[int, str] | None:
    """Origem do mapeamento → (pessoa, campo). Pessoa 0 = a do próprio documento; 1..4 = participante numerado."""
    partes = origem.split(".")
    pessoa = 0
    if partes[0] in ("participante", "global"):
        partes = partes[1:]
        if partes and partes[0].isdigit():
            pessoa, partes = int(partes[0]), partes[1:]
    if not partes or partes[0] == "mip":
        return None
    campo = partes[0]
    campo = {"nome": "nome_completo"}.get(campo, campo)
    campo = campo[:-len("_formatado")] if campo.endswith("_formatado") else campo
    return pessoa, ".".join([campo, *partes[1:]])


def reconhecer(caminho: Path, perfis) -> list[dict]:
    """Valores de um PDF gerado pelo Contracto: [{campo, valor, pessoa, formulario}]; vazio se nenhum modelo casar."""
    formularios = {}
    for perfil in perfis:
        for f in perfil.formularios:
            modelo = resolver_caminho_formulario(f)
            if modelo is not None and modelo.suffix.lower() == ".pdf":
                formularios.setdefault(str(modelo), (modelo, f))
    with PDFIUM_LOCK:
        doc = pypdfium2.PdfDocument(str(caminho))
        try:
            texto = " ".join(doc[i].get_textpage().get_text_range() for i in range(len(doc)))
            palavras = _palavras(texto)
            melhor, nota = None, SEMELHANCA_MINIMA
            for modelo_pdf, formulario in formularios.values():
                m = _modelo(modelo_pdf)
                if m is None or m.paginas != len(doc) or not m.palavras:
                    continue
                semelhanca = len(m.palavras & palavras) / len(m.palavras)
                if semelhanca > nota or (semelhanca == nota and melhor and len(m.palavras) > len(melhor[0].palavras)):
                    melhor, nota = (m, formulario), semelhanca
            if melhor is None:
                return []
            m, formulario = melhor
            letras = [_letras(doc[i]) for i in range(len(doc))]
            deslocamento = [tuple(a - b for a, b in zip(_origem(doc[i]), m.origem_pagina[i])) for i in range(len(doc))]
        finally:
            doc.close()
    mapeamento = obter_mapeamento_formulario(formulario)
    achados: dict[tuple[int, str], str] = {}
    for nome, pagina, ret, fixo in m.campos:
        lido = _sem_texto_fixo(_dentro(letras[pagina], ret, *deslocamento[pagina]), fixo)
        if not lido or nome not in mapeamento:
            continue
        for origem, valor in _desfazer(mapeamento[nome], lido):
            chave = _chave(origem)
            if chave and valor and chave not in achados:
                achados[chave] = valor
    # Partes de data ("data.dia", "x.mes") voltam a DD/MM/AAAA; datas por extenso também.
    for (pessoa, campo) in [k for k in achados if k[1].endswith(".dia")]:
        base = campo[:-4] if campo != "data.dia" else "data_assinatura"
        prefixo = campo[:-4]
        data = _data(achados.get((pessoa, campo), ""), achados.get((pessoa, prefixo + ".mes"), ""), achados.get((pessoa, prefixo + ".ano"), ""))
        if data:
            achados.setdefault((pessoa, base), data)
    return [{"campo": c, "valor": _data_por_extenso(v), "pessoa": p, "formulario": formulario.nome}
            for (p, c), v in achados.items() if "." not in c]


# --- DAMP 29300 em HTML: o Edge imprime texto corrido; cada seção tem frase fixa em volta do dado -------------------

_MODALIDADES = (("TERRENO PROPRIO", "CONSTRUCAO_EM_TERRENO_PROPRIO"), ("TERRENO E CONSTRUCAO", "AQUISICAO_TERRENO_E_CONSTRUCAO"),
                ("EM CONSTRUCAO", "AQUISICAO_IMOVEL_EM_CONSTRUCAO"), ("CONCLUIDO", "AQUISICAO_IMOVEL_CONCLUIDO"),
                ("REFORMA", "CCFGTS_REFORMA_OU_AMPLIACAO"), ("AMPLIACAO", "CCFGTS_REFORMA_OU_AMPLIACAO"), ("CONCLUSAO", "CCFGTS_CONCLUSAO"))
_ENQUADRAMENTOS = (("MATERIAL DE CONSTRUCAO", "AQUISICAO_MATERIAL_CONSTRUCAO_AMC"), ("CCFGTS", "CCFGTS_PMCMV_OU_OPERACOES_ESPECIAIS"),
                   ("COTISTA", "PRO_COTISTA"), ("CONJUGE", "SBPE_CONJUGE_OU_COMPANHEIRO"), ("COMPANHEIRO", "SBPE_CONJUGE_OU_COMPANHEIRO"),
                   ("SBPE", "SBPE_COM_USO_DO_FGTS"), ("VISTA", "AQUISICAO_OU_CONSTRUCAO_A_VISTA"))


# Campo vazio no HTML imprime o exemplo do próprio formulário: não é dado.
_EXEMPLO = re.compile(r"0{2,}(?:/0{2,})*|MUNIC[IÍ]PIO|CIDADE|UF|PIS/PASEP|PROFISS[ÃA]O DE MAIOR RENDIMENTO.*", re.IGNORECASE)


def _por_palavra(texto: str, tabela) -> str:
    plano = remover_acentos(texto).upper()
    return next((codigo for chave, codigo in tabela if chave in plano), "")


def ler_damp(paginas: list[str]) -> list[dict]:
    """Campos do perfil "MO 29300 (DAMP)" lidos do PDF que o Edge imprime do HTML v042; vazio se não for esse documento."""
    linhas = [" ".join(l.split()) for p in paginas for l in p.splitlines() if l.strip()]
    texto = " ".join(linhas)
    if "29.300 v0" not in texto or "ESTADO CIVIL" not in texto:
        return []
    achados: dict[str, str] = {}

    def pegar(padrao, *campos, transformar=None):
        m = re.search(padrao, texto, re.IGNORECASE)
        if m:
            if any(v and _EXEMPLO.fullmatch(v.strip()) for v in m.groups()):
                return None  # trecho com exemplo do formulário: a seção não foi preenchida
            for campo, valor in zip(campos, m.groups()):
                valor = (transformar or str)(valor.strip()) if valor else ""
                if valor:
                    achados.setdefault(campo, valor)
        return m

    def uma_so(*padroes):
        """Seção com alternativas: só vale se exatamente uma aparece (vazia, o HTML mostra todas)."""
        presentes = [i for i, p in enumerate(padroes) if re.search(p, texto, re.IGNORECASE)]
        return presentes[0] if len(presentes) == 1 else None

    identidade = re.search(r"Sou, (.+?)\s*, nascido\(a\) em\s*(\S*)\s*, CPF nº\s*(\S*)\s*, PIS/PASEP nº\s*(\S*)\s*,", texto)
    if identidade:
        for campo, valor in zip(("nome_completo", "dataNascimento", "cpf", "pisPasep"), identidade.groups()):
            if valor and not _EXEMPLO.fullmatch(valor) and (campo == "nome_completo" or re.search(r"\d[1-9]|[1-9]\d", valor)):
                achados[campo] = valor
    m = re.search(r"1 - ESTADO CIVIL Sou (.+?) (?:Sob regime|Mantenho|N[ÃA]O mantenho|2 - SITUA)", texto, re.IGNORECASE)
    if m:  # o HTML junta divorciado e separado numa opção só; fica a primeira
        civil = m.group(1).split("/")[0].strip()
        achados["estadoCivil"] = "VIÚVO(A)" if remover_acentos(civil).upper().startswith("VIUV") else civil.upper()
    pegar(r"Sob regime de (.+?) desde (\d{2}/\d{2}/\d{4})", "regimeCasamento", "dataCasamentoOuUniaoEstavel", transformar=str.upper)
    if pegar(r"Mantenho uni[ãa]o est[áa]vel desde (\d{2}/\d{2}/\d{4})", "dataCasamentoOuUniaoEstavel"):
        achados["mantemUniaoEstavel"] = "SIM"
    elif re.search(r"N[ÃA]O mantenho uni[ãa]o est[áa]vel", texto, re.IGNORECASE):
        achados["mantemUniaoEstavel"] = "NÃO"
    if pegar(r"2 - SITUA\S* OCUPACIONAL Sou (.+?) e exer[çc]o minha ocupa[çc][ãa]o principal no munic[íi]pio de (.+?)\s*/\s*([A-Z]{2})\s*\.", "profissaoMaiorRendimento", "_mun", "_uf"):
        achados["situacaoOcupacional"] = "ATIVO"
        achados["municipioUfOcupacaoPrincipal"] = f'{achados.pop("_mun")}-{achados.pop("_uf")}'
    else:
        situacao = uma_so(r"Estou desempregad", r"Sou aposentad|pensionista\.")
        if situacao is not None:
            achados["situacaoOcupacional"] = ("DESEMPREGADO", "APOSENTADO_OU_PENSIONISTA")[situacao]
    if pegar(r"Resido em: (.+?)\s*/\s*([A-Z]{2}) h[áa] (\d+) anos e (\d+) meses", "_mun", "_uf", "tempoResidenciaAnos", "tempoResidenciaMeses"):
        achados["municipioUfResidencia"] = f'{achados.pop("_mun")}-{achados.pop("_uf")}'
    imovel = uma_so(r"(?<!N[ÃA]O )POSSUO IM[ÓO]VEL EM", r"N[ÃA]O POSSUO IM[ÓO]VEL")
    if imovel == 0 and pegar(r"POSSUO IM[ÓO]VEL EM (.+?)\s*/\s*([A-Z]{2})", "_mun", "_uf"):
        achados["possuiImovel"] = "SIM"
        achados["municipioUfImovelPossuido"] = f'{achados.pop("_mun")}-{achados.pop("_uf")}'
    elif imovel == 1:
        achados["possuiImovel"] = "NÃO"
    ir = uma_so(r"isento\(a\) da Declara[çc][ãa]o do IR", r"Receita Federal ano base")
    if ir == 0 and pegar(r"isento\(a\) da Declara[çc][ãa]o do IR ano base (\d{4}), exerc[íi]cio (\d{4})", "irAnoBase", "irExercicio"):
        achados["situacaoImpostoRenda"] = "ISENTO"
    elif ir == 1 and pegar(r"Receita Federal ano base (\d{4}),\s*exerc[íi]cio (\d{4})", "irAnoBase", "irExercicio"):
        achados["situacaoImpostoRenda"] = "DECLARACAO_ENTREGUE"
    # Imóvel: o endereço e o "MUNICÍPIO/UF" vêm cada um numa linha, logo depois da frase fixa.
    for i, linha in enumerate(linhas):
        if linha.endswith("está localizado à") and i + 2 < len(linhas):
            achados["enderecoImovelFinanciado"] = linhas[i + 1]
            mun = re.fullmatch(r"(.+?)\s*/\s*([A-Z]{2})", linhas[i + 2])
            if mun:
                achados["municipioUfImovelFinanciado"] = f"{mun.group(1)}-{mun.group(2)}"
        if linha.startswith("7 - MODALIDADE") and i + 1 < len(linhas):
            achados["modalidade"] = _por_palavra(linhas[i + 1], _MODALIDADES)
            valor = re.search(r"R\$\s*([\d.]+,\d{2})", linhas[i + 1])
            if valor:
                achados["valorModalidade"] = valor.group(1)
        if linha.startswith("8 - ENQUADRAMENTO") and i + 1 < len(linhas):
            achados["enquadramento"] = _por_palavra(linhas[i + 1], _ENQUADRAMENTOS)
    if pegar(r"RENUNCIEI [ÀA] CONDI[ÇC][ÃA]O DE USUFRUTU[ÁA]RIO.*?MUNICIP[ÍI]O (.+?)\s*/\s*([A-Z]{2})", "_mun", "_uf"):
        achados["usufruto"] = "RENUNCIEI_AO_USUFRUTO"
        achados["municipioUfUsufruto"] = f'{achados.pop("_mun")}-{achados.pop("_uf")}'
    elif re.search(r"N[ÃA]O SOU USUFRUTU[ÁA]RIO", texto):
        achados["usufruto"] = "NAO_SOU_USUFRUTUARIO"
    sim_nao = r"(SIM|N[ÃA]O)\b"
    pegar(r"Possuo 36 meses\S* de trabalho sob o regime do FGTS: " + sim_nao, "possui36MesesFgts")
    pegar(r"J[áa] fui beneficiado com desconto/subs[íi]dio.*?AMC\): " + sim_nao, "jaRecebeuSubsidio")
    pegar(r"FGTS Futuro\? " + sim_nao, "fgtsFuturo")
    pegar(r"Conta\(s\) Vinculada\(s\) do FGTS\? " + sim_nao, "utilizaContaFgts")
    local = re.search(r"([^,]+?)\s*,\s*(\d{1,2}) de (\w+) de (\d{4}) Local/Data", texto)
    if local:
        achados["local_assinatura"] = local.group(1).split(". ")[-1].strip()
        achados["data_assinatura"] = _data(local.group(2), local.group(3), local.group(4))
    sim_nao_valor = {"NAO": "NÃO"}
    return [{"campo": c, "valor": sim_nao_valor.get(remover_acentos(v).upper(), v), "pessoa": 0, "formulario": "MO 29300 (DAMP)"}
            for c, v in achados.items() if v and not c.startswith("_")]
