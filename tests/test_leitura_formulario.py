"""Leitura de PDFs gerados pelo próprio Contracto: modelo reconhecido e campos lidos na posição deles (dados sintéticos)."""

import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "app"))

from models.participant import Participant
from services import leitura_formulario as lf
from services import pdf_extraction as ex
from services.form_validation import preparar_participantes
from services.generator_service import gerar_documentos
from utils import profile_manager


def perfis_do_app():
    with tempfile.TemporaryDirectory() as tmp, \
            patch.object(profile_manager, "_caminho_perfis", return_value=Path(tmp) / "nao_existe.json"):
        profile_manager.invalidar_cache()
        perfis = profile_manager.carregar_perfis(forcar_disco=True)
        profile_manager.invalidar_cache()
        return perfis


class TestRegrasDeVolta(unittest.TestCase):
    def test_molde_de_texto_corrido_volta_aos_campos(self):
        regra = {"modelo": "Eu, {participante.nome}, CPF {participante.cpf_formatado}, resido em {participante.endereco}."}
        lido = "Eu, ANA DE SOUSA, CPF 529.982.247-25, resido em RUA A, 12, CENTRO."
        self.assertEqual(lf._desfazer(regra, lido), [("participante.nome", "ANA DE SOUSA"),
                                                     ("participante.cpf_formatado", "529.982.247-25"),
                                                     ("participante.endereco", "RUA A, 12, CENTRO")])

    def test_marca_revela_o_valor_da_condicao(self):
        regra = {"condicoes": [{"participante.estado_civil": ["CASADO(A)"]}], "valor_verdadeiro": "X"}
        self.assertEqual(lf._desfazer(regra, "X"), [("participante.estado_civil", "CASADO(A)")])
        ambigua = {"condicoes": [{"a": ["1", "2"]}], "valor_verdadeiro": "X"}
        self.assertEqual(lf._desfazer(ambigua, "X"), [])

    def test_mapa_e_constante(self):
        self.assertEqual(lf._desfazer({"origem": "global.ec", "mapa": {"CASADO(A)": "casado"}}, "casado"), [("global.ec", "CASADO(A)")])
        self.assertEqual(lf._desfazer({"constante": "X"}, "X"), [])

    def test_chave_normaliza_origem(self):
        self.assertEqual(lf._chave("participante.2.cpf_formatado"), (2, "cpf"))
        self.assertEqual(lf._chave("participante.nome"), (0, "nome_completo"))
        self.assertEqual(lf._chave("global.matricula"), (0, "matricula"))
        self.assertIsNone(lf._chave("participante.1.mip"))

    def test_datas_por_extenso_e_em_partes(self):
        self.assertEqual(lf._data_por_extenso("8 de Junho de 2026"), "08/06/2026")
        self.assertEqual(lf._data("08", "Março", "2026"), "08/03/2026")
        self.assertEqual(lf._data("08", "Brumário", "2026"), "")


class TestPdfGeradoVolta(unittest.TestCase):
    """Gera o PDF achatado (como o usuário recebe) e confere que a leitura recupera o que foi digitado."""

    @classmethod
    def setUpClass(cls):
        cls.perfis = perfis_do_app()

    def gerar_e_ler(self, identificador, pessoas):
        perfil = next(p for p in self.perfis if p.identificador == identificador)
        participantes, erros = preparar_participantes([Participant(**p) for p in pessoas], perfil)
        self.assertEqual(erros, [])
        with tempfile.TemporaryDirectory() as tmp:
            resultado = gerar_documentos(participantes, perfil, Path(tmp), manter_editavel=False)
            arquivo = next(a for a in resultado.arquivos_gerados if a.suffix == ".pdf")
            leitura = ex.ler_pdf(arquivo)
            self.assertEqual(leitura.campos, {}, "o PDF entregue é achatado")
            leitura.formulario = lf.reconhecer(arquivo, self.perfis)
        propostas = {p["campo_id"]: p for papel in ("participante", "compartilhado") for p in ex.propor(leitura, perfil, papel)}
        return leitura, propostas

    def test_isencao_texto_corrido_e_data_em_partes(self):
        _, p = self.gerar_e_ler("isencao_tributos", [{"nome_completo": "ANA MARIA DE SOUSA", "cpf": "52998224725", "campos_dinamicos": {
            "rg": "2001234567", "estado_civil": "CASADO(A)", "endereco": "RUA DAS FLORES, 12, CENTRO", "matricula": "4.321",
            "data_assinatura": "08/06/2026", "local_assinatura": "CAMOCIM-CE"}}])
        self.assertEqual(p["nome_completo"]["valor"], "ANA MARIA DE SOUSA")
        self.assertEqual(p["cpf"]["valor"], "529.982.247-25")
        self.assertEqual(p["rg"]["valor"], "2001234567")
        self.assertEqual(p["endereco"]["valor"], "RUA DAS FLORES, 12, CENTRO")
        self.assertEqual(p["matricula"]["valor"], "4.321")
        self.assertEqual(p["data_assinatura"]["valor"], "08/06/2026")
        self.assertEqual(p["nome_completo"]["metodo"], "formulario")

    def test_parentesco_proponente_vem_primeiro(self):
        comum = {"data_assinatura": "08/06/2026", "local_assinatura": "CAMOCIM-CE", "endereco_compartilhado": "RUA B, 3"}
        _, p = self.gerar_e_ler("parentesco", [
            {"nome_completo": "ANA MARIA DE SOUSA", "cpf": "52998224725", "campos_dinamicos": dict(comum)},
            {"nome_completo": "JOAO PEDRO DE SOUSA", "cpf": "39053344705", "campos_dinamicos": {
                **comum, "estado_civil": "SOLTEIRO(A)", "grau_parentesco": "FILHO(A)"}}])
        self.assertEqual(p["nome_completo"]["ordenadas"][:2], ["ANA MARIA DE SOUSA", "JOAO PEDRO DE SOUSA"])

    def test_pdf_qualquer_nao_casa_com_modelo(self):
        with tempfile.TemporaryDirectory() as tmp:
            from pypdf import PdfWriter
            caminho = Path(tmp) / "branco.pdf"
            escritor = PdfWriter()
            escritor.add_blank_page(595, 842)
            escritor.write(caminho)
            self.assertEqual(lf.reconhecer(caminho, self.perfis), [])


# Texto que o Edge imprime do DAMP v042 (trechos com dados; nomes e números sintéticos).
DAMP_CASADO = """Sou, ANA MARIA DE SOUSA, nascido(a) em 15/03/1985, CPF nº 529.982.247-25 , PIS/PASEP nº 120.56412.54-7 , declaro sob as penas da Lei,
que:
1 - ESTADO CIVIL
Sou CASADO(A)
Sob regime de COMUNHÃO PARCIAL DE BENS desde 20/05/2010.
2 - SITUAÇÃO OCUPACIONAL
Sou PROFESSORA e exerço minha ocupação principal no município de SOBRAL / CE .
3 - RESIDÊNCIA
Resido em: CAMOCIM/ CE há 7 anos e 4 meses e:
POSSUO IMÓVEL EM GRANJA/ CE .
4 - DECLARAÇÃO DE IMPOSTO DE RENDA
A Declaração do Imposto de Renda entregue à CAIXA é cópia fiel à última declaração apresentada à Receita Federal ano base 2025,
exercício 2026.
5 - IMÓVEL OBJETO DO FINANCIAMENTO
O imóvel objeto da aquisição/construção está localizado à
RUA DAS FLORES, 12, CENTRO
CAMOCIM/CE
6 - USUFRUTO
RENUNCIEI À CONDIÇÃO DE USUFRUTUÁRIO DE IMÓVEL, REGISTRADA NO RI NO MUNICIPÍO BARROQUINHA/ CE .
7 - MODALIDADE
Aquisição Imóvel Concluído - Venda e Compra: R$ 45.678,90
8 - ENQUADRAMENTO
CARTA DE CRÉDITO FGTS – CCFGTS/PMCMV OU CCFGTS-OPERAÇÕES ESPECIAIS
Possuo 36 meses³ de trabalho sob o regime do FGTS:
SIM
Já fui beneficiado com desconto/subsídio concedido pelo FGTS (exceto para Aquisição de Material de Construção – AMC):
NÃO
Operação com cessão de direitos creditórios do FGTS Futuro?
SIM
Operação com utilização de Conta(s) Vinculada(s) do FGTS?
NÃO
decorrente do crédito concedido, com a conseqüente cobrança administrativa/judicial.
CAMOCIM-CE , 08 de JUNHO de 2026
Local/Data
29.300 v042"""


class TestDampHtml(unittest.TestCase):
    def test_estrutura_do_29300_volta_a_todos_os_campos(self):
        perfil = next(p for p in perfis_do_app() if p.identificador == "inicial_01")
        leitura = ex.Leitura(paginas=[DAMP_CASADO])
        leitura.formulario = lf.ler_damp(leitura.paginas)
        p = {i["campo_id"]: i["valor"] for i in ex.propor(leitura, perfil, "participante")}
        esperado = {"nome_completo": "ANA MARIA DE SOUSA", "dataNascimento": "15/03/1985", "estadoCivil": "CASADO(A)",
                    "regimeCasamento": "COMUNHÃO PARCIAL DE BENS", "dataCasamentoOuUniaoEstavel": "20/05/2010",
                    "situacaoOcupacional": "ATIVO", "profissaoMaiorRendimento": "PROFESSORA", "municipioUfOcupacaoPrincipal": "SOBRAL-CE",
                    "municipioUfResidencia": "CAMOCIM-CE", "tempoResidenciaAnos": "7", "tempoResidenciaMeses": "4", "possuiImovel": "SIM",
                    "municipioUfImovelPossuido": "GRANJA-CE", "situacaoImpostoRenda": "DECLARACAO_ENTREGUE", "irAnoBase": "2025",
                    "enderecoImovelFinanciado": "RUA DAS FLORES, 12, CENTRO", "usufruto": "RENUNCIEI_AO_USUFRUTO",
                    "modalidade": "AQUISICAO_IMOVEL_CONCLUIDO", "valorModalidade": "45.678,90",
                    "enquadramento": "CCFGTS_PMCMV_OU_OPERACOES_ESPECIAIS", "jaRecebeuSubsidio": "NÃO", "utilizaContaFgts": "NÃO",
                    "data_assinatura": "08/06/2026", "local_assinatura": "CAMOCIM-CE"}
        self.assertEqual({k: p.get(k) for k in esperado}, esperado)

    def test_zero_meses_e_dado_e_exemplo_nao(self):
        texto = DAMP_CASADO.replace("há 7 anos e 4 meses", "há 2 anos e 0 meses").replace("SOBRAL / CE", "MUNICIPIO/UF")
        lidos = {i["campo"]: i["valor"] for i in lf.ler_damp([texto])}
        self.assertEqual(lidos["tempoResidenciaMeses"], "0")
        self.assertNotIn("municipioUfOcupacaoPrincipal", lidos)

    def test_outro_documento_nao_e_damp(self):
        self.assertEqual(lf.ler_damp(["Contrato de compra e venda. Sou, FULANO, nascido(a) em 01/01/1990"]), [])


if __name__ == "__main__":
    unittest.main()
