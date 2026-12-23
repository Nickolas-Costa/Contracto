"""Arquivo .contracto (cópia dos dados ao lado dos documentos) e histórico de trabalhos (ADR 0043).

Os dois guardam o mesmo JSON: perfis usados e os dados digitados de cada participante.
O histórico fica na pasta de dados do app e não depende de a pasta dos documentos ser movida ou apagada.
"""
import json
from datetime import datetime
from pathlib import Path

from utils import config_manager
from utils.json_storage import salvar_json

LIMITE = 30  # alguns KB por trabalho: o histórico inteiro fica bem abaixo de 1 MB


def montar(profile_ids, perfis, participantes) -> dict:
    return {"formato": "contracto", "versao": 1, "criado_em": datetime.now().isoformat(timespec="seconds"),
            "perfis": [{"id": i, "nome": p.nome} for i, p in zip(profile_ids, perfis)],
            "participantes": [p.model_dump() for p in participantes]}


def gravar_arquivo(pasta: Path, nome: str, dados: dict) -> Path:
    caminho, contador = pasta / f"{nome}.contracto", 1
    while caminho.exists():  # outro trabalho com os mesmos primeiros nomes: não sobrescreve
        contador += 1
        caminho = pasta / f"{nome} ({contador}).contracto"
    caminho.write_text(json.dumps(dados, ensure_ascii=False, indent=2), encoding="utf-8")
    return caminho


def _caminho() -> Path:
    return config_manager._diretorio_config() / "historico.json"


def listar() -> list[dict]:
    try:
        itens = json.loads(_caminho().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return itens if isinstance(itens, list) else []


def registrar(dados: dict, pasta: Path) -> None:
    salvar_json(_caminho(), [{**dados, "pasta": str(pasta)}, *listar()][:LIMITE])


def limpar() -> None:
    _caminho().unlink(missing_ok=True)
