import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))

from services import historico
from utils import config_manager


class TestHistorico(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        env = patch.dict(os.environ, {"APPDATA": self.tmp.name, "LOCALAPPDATA": self.tmp.name})
        env.start()
        self.addCleanup(env.stop)
        config_manager.invalidar_cache()
        self.addCleanup(config_manager.invalidar_cache)

    def test_lista_guarda_os_ultimos_com_o_mais_recente_primeiro(self):
        for n in range(historico.LIMITE + 5):
            historico.registrar({"n": n}, Path(self.tmp.name))
        itens = historico.listar()
        self.assertEqual(len(itens), historico.LIMITE)
        self.assertEqual(itens[0]["n"], historico.LIMITE + 4)
        historico.limpar()
        self.assertEqual(historico.listar(), [])

    def test_arquivo_nao_sobrescreve_outro_trabalho(self):
        pasta = Path(self.tmp.name)
        a = historico.gravar_arquivo(pasta, "Maria", {"x": 1})
        b = historico.gravar_arquivo(pasta, "Maria", {"x": 2})
        self.assertEqual((a.name, b.name), ("Maria.contracto", "Maria (2).contracto"))

    def test_lista_corrompida_vira_lista_vazia(self):
        historico._caminho().parent.mkdir(parents=True, exist_ok=True)
        historico._caminho().write_text("{quebrado", encoding="utf-8")
        self.assertEqual(historico.listar(), [])


if __name__ == "__main__":
    unittest.main()
