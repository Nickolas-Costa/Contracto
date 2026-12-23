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
