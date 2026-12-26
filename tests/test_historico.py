import json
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

    def _arquivo(self, nome, conteudo):
        caminho = Path(self.tmp.name) / nome
        caminho.write_text(conteudo if isinstance(conteudo, str) else json.dumps(conteudo), encoding="utf-8")
        return caminho

    def test_duplo_clique_chega_uma_vez_e_recusa_o_que_nao_e_do_app(self):
        bom = self._arquivo("Maria.contracto", {"formato": "contracto", "perfis": [{"nome": "ITBI"}],
                                                "participantes": [{"nome_completo": "MARIA", "cpf": "52998224725"}]})
        estranho = self._arquivo("Outro.contracto", {"formato": "contracto", "perfis": [], "participantes": "x"})
        historico.enfileirar_aberturas(["--flag", str(bom), str(estranho), str(Path(self.tmp.name) / "nao_existe.contracto")])
        trabalhos, recusados = historico.retirar_aberturas()
        self.assertEqual(([t["arquivo"] for t in trabalhos], recusados), (["Maria.contracto"], 1))
        self.assertEqual(trabalhos[0]["pasta"], self.tmp.name)
        self.assertEqual(historico.retirar_aberturas(), ([], 0))  # a caixa foi esvaziada

    def test_leitura_recusa_lista_no_lugar_do_objeto_e_outra_extensao(self):
        for nome, conteudo in [("a.contracto", "[1, 2]"), ("b.json", {"formato": "contracto"}), ("c.contracto", "{quebrado")]:
            with self.assertRaises(ValueError):
                historico.ler_contracto(self._arquivo(nome, conteudo))

    def test_montar_guarda_o_perfil_pelo_nome(self):
        class Perfil:
            nome = "MO 29300 (DAMP)"

        class Pessoa:
            def model_dump(self):
                return {"nome_completo": "JOSE"}
        self.assertEqual(historico.montar([Perfil()], [Pessoa()])["perfis"], [{"nome": "MO 29300 (DAMP)"}])


    def test_rascunho_guarda_le_e_some_ao_gerar_ou_com_o_historico_desligado(self):
        dados = {"perfis": [{"nome": "ITBI"}], "participantes": [{"nome_completo": "ANA", "campos_dinamicos": {"rg": "1"}}]}
        historico.guardar_rascunho(dados)
        lido = historico.ler_rascunho()
        self.assertTrue(lido["rascunho"])
        self.assertEqual(lido["participantes"], dados["participantes"])
        self.assertEqual(historico.listar(), [], "o rascunho não entra na lista de trabalhos gerados")
        historico.guardar_rascunho(None)
        self.assertIsNone(historico.ler_rascunho())
        with self.assertRaises(ValueError):
            historico.guardar_rascunho({"perfis": [], "participantes": []})
        with patch.object(config_manager, "carregar_config", return_value={"guardar_historico": False}):
            historico.guardar_rascunho(dados)
        self.assertIsNone(historico.ler_rascunho())

    def test_pasta_de_so_devolve_pasta_existente_do_historico(self):
        historico.registrar({"criado_em": "2026-12-24T10:00:00"}, Path(self.tmp.name))
        historico.registrar({"criado_em": "2026-12-24T11:00:00"}, Path(self.tmp.name) / "sumiu")
        self.assertEqual(historico.pasta_de("2026-12-24T10:00:00"), Path(self.tmp.name))
        for data in ("2026-12-24T11:00:00", "inexistente"):
            with self.assertRaises(ValueError):
                historico.pasta_de(data)


if __name__ == "__main__":
    unittest.main()
