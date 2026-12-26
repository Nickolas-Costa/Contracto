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


def montar(perfis, participantes) -> dict:
    # Pelo nome: o ID do perfil na API é sorteado a cada sessão.
    return {"formato": "contracto", "versao": 1, "criado_em": datetime.now().isoformat(timespec="seconds"),
            "perfis": [{"nome": p.nome} for p in perfis],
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
    _rascunho().unlink(missing_ok=True)


def ler_contracto(caminho: Path) -> dict:
    """Arquivo aberto com duplo clique: vem de fora, então só passa no formato esperado."""
    if caminho.suffix.lower() != ".contracto" or caminho.stat().st_size > 1_000_000:
        raise ValueError("arquivo_invalido")
    dados = _validar(json.loads(caminho.read_text(encoding="utf-8")))
    return {**dados, "pasta": str(caminho.parent), "arquivo": caminho.name}


def _validar(dados) -> dict:
    if not isinstance(dados, dict):
        raise ValueError("arquivo_invalido")
    pessoas, perfis = dados.get("participantes"), dados.get("perfis")
    if (dados.get("formato") != "contracto" or not isinstance(pessoas, list) or not 1 <= len(pessoas) <= 4
            or not all(isinstance(p, dict) and isinstance(p.get("campos_dinamicos", {}), dict) for p in pessoas)
            or not isinstance(perfis, list) or not perfis
            or not all(isinstance(p, dict) and isinstance(p.get("nome"), str) for p in perfis)):
        raise ValueError("arquivo_invalido")
    return dados


def _rascunho() -> Path:
    return config_manager._diretorio_config() / "rascunho.json"


def guardar_rascunho(dados: dict | None) -> None:
    """Dados digitados que ainda não viraram documento (sem pasta escolhida). None apaga; com o histórico desligado, não guarda."""
    if dados is None or not config_manager.carregar_config().get("guardar_historico", True):
        _rascunho().unlink(missing_ok=True)
        return
    salvar_json(_rascunho(), {**_validar({"formato": "contracto", **dados}), "versao": 1, "rascunho": True,
                              "criado_em": datetime.now().isoformat(timespec="seconds")})


def ler_rascunho() -> dict | None:
    try:
        return _validar(json.loads(_rascunho().read_text(encoding="utf-8")))
    except (OSError, ValueError):
        return None


def pasta_de(criado_em: str) -> Path:
    """Pasta de um trabalho do histórico, achado pela data: a página nunca manda caminho ao shell."""
    item = next((t for t in listar() if isinstance(t, dict) and t.get("criado_em") == criado_em), None)
    pasta = Path(str(item.get("pasta", ""))) if item else None
    if not pasta or not pasta.is_absolute() or not pasta.is_dir():
        raise ValueError("folder_missing")
    return pasta


def _caixa() -> Path:
    return config_manager._diretorio_config() / "abrir.json"


def enfileirar_aberturas(argumentos) -> None:
    """Duplo clique num .contracto: o caminho espera aqui até a página do app (aberta agora ou já aberta) pedir."""
    novos = [str(Path(a).resolve()) for a in argumentos if str(a).lower().endswith(".contracto") and Path(a).is_file()]
    if not novos:
        return
    try:
        anteriores = json.loads(_caixa().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        anteriores = []
    salvar_json(_caixa(), [*(anteriores if isinstance(anteriores, list) else []), *novos][-5:])


def retirar_aberturas() -> tuple[list[dict], int]:
    """Lê e esvazia a caixa: devolve os trabalhos válidos e quantos arquivos foram recusados."""
    try:
        caminhos = json.loads(_caixa().read_text(encoding="utf-8"))
        _caixa().unlink(missing_ok=True)
    except (OSError, ValueError):
        return [], 0
    trabalhos, recusados = [], 0
    for caminho in caminhos if isinstance(caminhos, list) else []:
        try:
            trabalhos.append(ler_contracto(Path(str(caminho))))
        except (OSError, ValueError, AttributeError, UnicodeDecodeError):
            recusados += 1
    return trabalhos, recusados
