"""Reúne os requisitos de vários perfis selecionados no modo básico."""

import copy
from dataclasses import dataclass

from utils.profile_manager import CampoEntrada, Perfil


@dataclass
class ResultadoComposicao:
    perfil: Perfil | None
    erros: list[str]


# Páginas seguidas dividem a tela até este total de campos; uma seção nunca é partida.
CAMPOS_POR_PAGINA = 10
_FORA_DAS_PAGINAS = {"nome", "nome_completo", "cpf", "data_assinatura", "local_assinatura"}

_ESTADO_CIVIL_SIMPLES = {"SOLTEIRO(A)": "Solteiro(a)", "CASADO(A)": "Casado(a)", "DIVORCIADO(A)": "Divorciado(a)",
                         "VIÚVO(A)": "Viúvo(a)", "SEPARADO(A) JUDICIALMENTE": "Separado(a) judicialmente"}
_SEM_CASAMENTO = [k for k in _ESTADO_CIVIL_SIMPLES if k != "CASADO(A)"]


def _estado_civil_simples(valores: dict) -> str:
    legal = str(valores.get("estadoCivil", ""))
    if legal != "CASADO(A)" and valores.get("mantemUniaoEstavel") == "SIM":
        return "União Estável"
    return _ESTADO_CIVIL_SIMPLES.get(legal, legal)


def _condicao_estado_civil(valor: str) -> dict:
    if valor == "União Estável":
        return {"estadoCivil": _SEM_CASAMENTO, "mantemUniaoEstavel": ["SIM"]}
    legal = next((k for k, v in _ESTADO_CIVIL_SIMPLES.items() if v == valor), valor)
    return {"estadoCivil": [legal]} if legal == "CASADO(A)" else {"estadoCivil": [legal], "mantemUniaoEstavel": ["NÃO"]}


# Mesmo dado com nomes internos diferentes. Quando os dois aparecem juntos, a tela pede só a fonte (a forma
# mais detalhada) e o outro é derivado dela: {derivado: (fonte, derivar(valores), condição(valor) -> dict)}.
EQUIVALENCIAS = {
    "estado_civil": ("estadoCivil", _estado_civil_simples, _condicao_estado_civil),
    "telefone": ("comprador_telefone", lambda v: v.get("comprador_telefone", ""), lambda valor: {"comprador_telefone": [valor]}),
}


def preencher_equivalencias(valores: dict) -> None:
    """Completa o campo derivado a partir da fonte, sem sobrescrever o que já veio preenchido."""
    for alvo, (fonte, derivar, _) in EQUIVALENCIAS.items():
        if fonte in valores and not valores.get(alvo):
            valores[alvo] = derivar(valores)


def _desde(a: CampoEntrada, b: CampoEntrada) -> int | None:
    """Campo pedido a partir de participantes diferentes vale desde o primeiro deles."""
    return min(a.desde_participante, b.desde_participante) if a.desde_participante and b.desde_participante else None


def _unir_equivalentes(campos: list[CampoEntrada], campos_por_id: dict[str, CampoEntrada]) -> None:
    removidos = {}
    for alvo, (fonte, _, condicao) in EQUIVALENCIAS.items():
        derivado, origem = campos_por_id.get(alvo), campos_por_id.get(fonte)
        if not derivado or not origem or derivado.escopo != origem.escopo:
            continue
        origem.obrigatorio = origem.obrigatorio or derivado.obrigatorio
        if not derivado.ate_participante or not origem.ate_participante:
            origem.ate_participante = None
        else:
            origem.ate_participante = max(origem.ate_participante, derivado.ate_participante)
        origem.desde_participante = _desde(origem, derivado)
        campos.remove(derivado)
        del campos_por_id[alvo]
        removidos[alvo] = condicao
    if not removidos:
        return
    # Condições que olhavam o campo removido passam a olhar a fonte: uma alternativa por valor aceito.
    for campo in campos:
        novas = []
        for grupo in campo.visivel_quando:
            alternativas = [{k: v for k, v in grupo.items() if k not in removidos}]
            for alvo, condicao in removidos.items():
                if alvo in grupo:
                    alternativas = [{**a, **condicao(valor)} for a in alternativas for valor in grupo[alvo]]
            novas.extend(alternativas)
        campo.visivel_quando = novas


def _juntar_paginas(campos: list[CampoEntrada], agrupamento: dict[str, str]) -> dict[str, str]:
    """Junta páginas seguidas pequenas até CAMPOS_POR_PAGINA campos e devolve o novo mapa seção -> página."""
    pagina_da_aba: dict[str, str] = {}
    contagem: dict[str, int] = {}
    for campo in campos:
        aba = (campo.aba or "Geral").strip() or "Geral"
        pagina = pagina_da_aba.setdefault(aba, agrupamento.get(aba, aba))
        contagem[pagina] = contagem.get(pagina, 0) + (campo.id not in _FORA_DAS_PAGINAS)
    grupos: list[list[str]] = []
    total = 0
    for pagina, quantidade in contagem.items():
        if grupos and total + quantidade <= CAMPOS_POR_PAGINA:
            grupos[-1].append(pagina)
            total += quantidade
        else:
            grupos.append([pagina])
            total = quantidade
    nome_do_grupo: dict[str, str] = {}
    usados: set[str] = set()
    for grupo in grupos:
        # "Formulário • Seção" vira só o nome do formulário quando várias seções dividem a página.
        nome = grupo[0] if len(grupo) == 1 else " · ".join(dict.fromkeys(p.split(" • ", 1)[0] for p in grupo))
        if nome in usados:
            nome = " · ".join(grupo)
        usados.add(nome)
        for pagina in grupo:
            nome_do_grupo[pagina] = nome
    return {aba: nome_do_grupo[pagina] for aba, pagina in pagina_da_aba.items()}


def limite_participantes_para_pagina(perfis: list[Perfil], pagina: str | None = None) -> int:
    """Resolve quantos proponentes se aplicam ao formulário da página atual."""
    if not perfis:
        return 1

    if pagina and " • " in pagina:
        nome_formulario = pagina.split(" • ", 1)[0]
        perfil_pagina = next((perfil for perfil in perfis if perfil.nome == nome_formulario), None)
        if perfil_pagina is not None:
            return max(1, perfil_pagina.max_participantes)

    if len(perfis) == 1:
        return max(1, perfis[0].max_participantes)
    return max(1, max(perfil.max_participantes for perfil in perfis))


def _unir_condicoes(
    primeira: list[dict[str, list[str]]],
    segunda: list[dict[str, list[str]]],
) -> list[dict[str, list[str]]]:
    if not primeira or not segunda:
        return []
    resultado = copy.deepcopy(primeira)
    for alternativa in segunda:
        if alternativa not in resultado:
            resultado.append(copy.deepcopy(alternativa))
    return resultado


def _unir_campo(atual: CampoEntrada, novo: CampoEntrada) -> str | None:
    if atual.escopo != novo.escopo:
        return "é usado uma vez em um perfil e por participante em outro"
    if atual.tipo != novo.tipo:
        # Endereço em partes é um texto a mais: quem pede só texto recebe o texto completo montado.
        if {atual.tipo, novo.tipo} != {"TEXTO", "ENDERECO"}:
            return f"usa os tipos {atual.tipo} e {novo.tipo}"
        atual.tipo = "ENDERECO"

    atual.obrigatorio = atual.obrigatorio or novo.obrigatorio
    atual.opcoes = list(dict.fromkeys([*atual.opcoes, *novo.opcoes]))
    atual.visivel_quando = _unir_condicoes(atual.visivel_quando, novo.visivel_quando)
    atual.limpar_quando_oculto = atual.limpar_quando_oculto and novo.limpar_quando_oculto

    limites = [valor for valor in (atual.ate_participante, novo.ate_participante) if valor]
    atual.ate_participante = max(limites) if limites else None
    atual.desde_participante = _desde(atual, novo)

    if atual.minimo is None:
        atual.minimo = novo.minimo
    elif novo.minimo is not None:
        atual.minimo = max(atual.minimo, novo.minimo)
    if atual.maximo is None:
        atual.maximo = novo.maximo
    elif novo.maximo is not None:
        atual.maximo = min(atual.maximo, novo.maximo)
    if atual.minimo is not None and atual.maximo is not None and atual.minimo > atual.maximo:
        return "possui limites numéricos incompatíveis"

    if atual.calculo and novo.calculo and atual.calculo != novo.calculo:
        return "possui cálculos automáticos diferentes"
    if not atual.calculo:
        atual.calculo = novo.calculo
    return None


def combinar_perfis(perfis: list[Perfil]) -> ResultadoComposicao:
    """Cria a tela combinada sem alterar os perfis originais."""
    if not perfis:
        return ResultadoComposicao(None, ["Selecione ao menos um formulário."])

    campos: list[CampoEntrada] = []
    campos_por_id: dict[str, CampoEntrada] = {}
    erros: list[str] = []
    agrupamento_paginas: dict[str, str] = {}

    separar_por_formulario = len(perfis) > 1
    for perfil in perfis:
        for campo_original in perfil.campos_entrada:
            campo = copy.deepcopy(campo_original)
            if separar_por_formulario:
                nome_secao = campo.aba.strip() if campo.aba else "Geral"
                campo.aba = f"{perfil.nome} • {nome_secao}"
                pagina = perfil.obter_pagina_do_campo(campo_original)
                agrupamento_paginas[campo.aba] = f"{perfil.nome} • {pagina}"
            if campo.escopo == "participante":
                campo.ate_participante = campo.ate_participante or perfil.max_participantes

            existente = campos_por_id.get(campo.id)
            if existente is None:
                campos_por_id[campo.id] = campo
                campos.append(campo)
                continue
            motivo = _unir_campo(existente, campo)
            if motivo:
                erros.append(
                    f"O campo interno '{campo.id}' {motivo}. "
                    "Altere um dos nomes internos nas configurações dos modelos."
                )

    if erros:
        return ResultadoComposicao(None, list(dict.fromkeys(erros)))
    _unir_equivalentes(campos, campos_por_id)

    nomes = [perfil.nome for perfil in perfis]
    perfil_combinado = Perfil(
        nome=nomes[0] if len(nomes) == 1 else f"{len(nomes)} formulários selecionados",
        formularios=[copy.deepcopy(formulario) for perfil in perfis for formulario in perfil.formularios],
        # Perfil único (ex. modo Contrato) mantém seus extras; a combinação de
        # vários perfis simples não tem etapa de organização.
        documentos_extras=copy.deepcopy(perfis[0].documentos_extras) if len(perfis) == 1 else [],
        campos_entrada=campos,
        # Informativo: a geração usa o formato pedido na Etapa 2, não o do perfil.
        formato_saida=perfis[0].formato_saida if len(perfis) == 1 else "PDF",
        modo_fluxo="formulario_simples",
        max_participantes=max(perfil.max_participantes for perfil in perfis),
        usar_paginacao=any(perfil.usar_paginacao for perfil in perfis) or len(perfis) > 1,
        agrupamento_paginas=_juntar_paginas(
            campos, agrupamento_paginas if separar_por_formulario else perfis[0].agrupamento_paginas
        ),
    )
    return ResultadoComposicao(perfil_combinado, [])
