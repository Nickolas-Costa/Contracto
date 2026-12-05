"""Aplica as regras de preenchimento salvas em cada perfil."""

import re
from collections.abc import Callable
from typing import Any

from utils.cpf_validator import CpfInvalidoError, formatar_cpf
from utils.date_formatter import DataInvalidaError, formatar_data_completa_por_extenso
from utils.pis_pasep_validator import formatar_pis_pasep


def _normalizar(valor: Any) -> str:
    return str(valor if valor is not None else "").strip()


def _condicoes_atendidas(
    alternativas: list[dict[str, list[str]]],
    resolver: Callable[[str], str],
) -> bool:
    if not alternativas:
        return True
    # Comparação insensível a caixa: valores canônicos ("SIM") precisam casar
    # com condições legadas ("Sim") sem exigir migração dos perfis do usuário.
    return any(
        all(_normalizar(resolver(origem)).casefold()
            in [_normalizar(v).casefold() for v in aceitos]
            for origem, aceitos in alternativa.items())
        for alternativa in alternativas
    )


def _aplicar_formato(valor: str, formato: str) -> str:
    formato = (formato or "TEXTO").upper()
    if formato == "CPF":
        try:
            return formatar_cpf(valor) if valor else ""
        except CpfInvalidoError:
            return valor
    if formato == "PIS_PASEP":
        return formatar_pis_pasep(valor)
    if formato == "DATA_EXTENSO":
        try:
            return formatar_data_completa_por_extenso(valor)
        except DataInvalidaError:
            return ""
    if formato == "MOEDA_SEM_SIMBOLO":
        return valor.replace("R$", "").strip()
    if formato == "MOEDA":
        return f"R$ {valor.replace('R$', '').strip()}" if valor else ""
    if formato == "MAIUSCULAS":
        return valor.upper()
    if formato in ("MUNICIPIO", "UF"):
        # "Camocim/CE", "CAMOCIM-CE" ou "Camocim - CE": separa a UF (2 letras no fim) do município.
        partes = re.match(r"^(.*?)\s*[/-]\s*([A-Za-z]{2})$", valor)
        municipio, uf = (partes.group(1), partes.group(2).upper()) if partes else (valor, "")
        return municipio if formato == "MUNICIPIO" else uf
    return valor


def resolver_especificacao(especificacao: str | dict[str, Any], resolver: Callable[[str], str]) -> str:
    """Resolve mapeamentos legados ou uma regra declarativa serializável em JSON.

    Regras suportam ``origem``, ``formato``, ``condicoes`` (OR de grupos AND),
    ``valor_verdadeiro``, ``valor_falso``, ``constante``, ``modelo``, ``valor_padrao`` e
    ``mapa`` (troca o valor resolvido, ex.: "CASADO(A)" -> "casado" de um select HTML).
    """
    if isinstance(especificacao, str):
        return _normalizar(resolver(especificacao))
    if not isinstance(especificacao, dict):
        return ""

    condicoes = especificacao.get("condicoes", []) or []
    atende = _condicoes_atendidas(condicoes, resolver)
    if condicoes and not atende:
        return _normalizar(especificacao.get("valor_falso", ""))
    if condicoes and "valor_verdadeiro" in especificacao:
        return _normalizar(especificacao.get("valor_verdadeiro", ""))
    if "constante" in especificacao:
        return _normalizar(especificacao.get("constante", ""))
    if "modelo" in especificacao:
        # Texto corrido: cada {origem} do modelo vira o valor resolvido.
        valor = re.sub(r"\{([^{}]+)\}", lambda m: _normalizar(resolver(m.group(1))), str(especificacao["modelo"]))
        return _aplicar_formato(_normalizar(valor), _normalizar(especificacao.get("formato", "TEXTO")))

    origem = _normalizar(especificacao.get("origem", ""))
    valor = _normalizar(resolver(origem)) if origem else ""
    if not valor:
        valor = _normalizar(especificacao.get("valor_padrao", ""))
    valor = _normalizar((especificacao.get("mapa") or {}).get(valor, valor))
    return _aplicar_formato(valor, _normalizar(especificacao.get("formato", "TEXTO")))
