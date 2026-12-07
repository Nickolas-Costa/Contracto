import tempfile
import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "app"))

from pypdf import PdfReader
from reportlab.pdfgen import canvas

from models.participant import Participant
from services.generator_service import gerar_documentos_de_perfis
from services.mapping_audit import conferir_mapeamento, renderizar_pagina_destacada
from services.profile_composer import combinar_perfis, limite_participantes_para_pagina
from utils.profile_manager import CampoEntrada, DocumentoExtra, FormularioModelo, Perfil


def _criar_pdf(caminho: Path, campo: str) -> None:
    documento = canvas.Canvas(str(caminho), pagesize=(300, 200))
    documento.drawString(20, 140, campo)
    documento.acroForm.textfield(name=campo, x=20, y=100, width=200, height=20)
    documento.showPage()
    documento.save()


class TestComposicaoPerfis(unittest.TestCase):
    def test_reune_campos_e_respeita_limite_de_participantes(self):
        primeiro = Perfil(
            nome="Primeiro", max_participantes=1,
            campos_entrada=[CampoEntrada(id="nome", rotulo="Nome")],
        )
        segundo = Perfil(
            nome="Segundo", max_participantes=4,
            campos_entrada=[CampoEntrada(id="telefone", rotulo="Telefone")],
        )

        resultado = combinar_perfis([primeiro, segundo])

        self.assertEqual(resultado.erros, [])
        self.assertEqual(resultado.perfil.max_participantes, 4)
        limites = {campo.id: campo.ate_participante for campo in resultado.perfil.campos_entrada}
        self.assertEqual(limites, {"nome": 1, "telefone": 4})
        self.assertTrue(resultado.perfil.usar_paginacao)

    def test_impede_campos_com_mesmo_nome_interno_e_tipos_diferentes(self):
        texto = Perfil(campos_entrada=[CampoEntrada(id="referencia", rotulo="Referência", tipo="TEXTO")])
        data = Perfil(campos_entrada=[CampoEntrada(id="referencia", rotulo="Referência", tipo="DATA")])

        resultado = combinar_perfis([texto, data])

        self.assertIsNone(resultado.perfil)
        self.assertTrue(any("tipos TEXTO e DATA" in erro for erro in resultado.erros))

    def test_identifica_paginas_com_o_nome_de_cada_formulario(self):
        primeiro = Perfil(
            nome="ITBI",
            campos_entrada=[CampoEntrada(id="vendedor", rotulo="Vendedor", aba="Dados do Vendedor")],
            agrupamento_paginas={"Dados do Vendedor": "Partes da operação"},
        )
        segundo = Perfil(
            nome="DAMP",
            campos_entrada=[CampoEntrada(id="modalidade", rotulo="Modalidade", aba="Operação")],
        )

        resultado = combinar_perfis([primeiro, segundo])

        # Páginas pequenas dividem a tela; o nome lista os formulários.
        self.assertEqual(resultado.perfil.obter_abas_disponiveis(), ["ITBI · DAMP"])

    def test_junta_paginas_pequenas_sem_partir_secao(self):
        campos = lambda aba, n: [CampoEntrada(id=f"{aba}_{i}", rotulo=str(i), aba=aba) for i in range(n)]
        perfil = Perfil(nome="P", usar_paginacao=True,
                        campos_entrada=campos("A", 9) + campos("B", 12) + campos("C", 3) + campos("D", 5))

        paginas = combinar_perfis([perfil]).perfil.obter_abas_disponiveis()

        self.assertEqual(paginas, ["A", "B", "C · D"])

    def test_estado_civil_e_telefone_unificados_pela_forma_mais_detalhada(self):
        from services.profile_composer import preencher_equivalencias
        damp = Perfil(nome="DAMP", campos_entrada=[
            CampoEntrada(id="estadoCivil", rotulo="Estado civil", tipo="SELECAO", obrigatorio=True,
                         opcoes=["SOLTEIRO(A)", "CASADO(A)"]),
            CampoEntrada(id="mantemUniaoEstavel", rotulo="União estável", tipo="SELECAO", opcoes=["SIM", "NÃO"]),
            CampoEntrada(id="comprador_telefone", rotulo="Telefone")])
        declaracao = Perfil(nome="Declaração", campos_entrada=[
            CampoEntrada(id="estado_civil", rotulo="Estado civil", tipo="SELECAO", opcoes=["Casado(a)", "União Estável"]),
            CampoEntrada(id="conjuge_nome", rotulo="Cônjuge",
                         visivel_quando=[{"estado_civil": ["Casado(a)", "União Estável"]}]),
            CampoEntrada(id="telefone", rotulo="Telefone", obrigatorio=True)])

        perfil = combinar_perfis([damp, declaracao]).perfil
        campos = {c.id: c for c in perfil.campos_entrada}

        self.assertNotIn("estado_civil", campos)
        self.assertNotIn("telefone", campos)
        self.assertTrue(campos["comprador_telefone"].obrigatorio)
        self.assertEqual(campos["conjuge_nome"].visivel_quando, [
            {"estadoCivil": ["CASADO(A)"]},
            {"estadoCivil": ["SOLTEIRO(A)", "DIVORCIADO(A)", "VIÚVO(A)", "SEPARADO(A) JUDICIALMENTE"],
             "mantemUniaoEstavel": ["SIM"]}])
        for valores, esperado in [({"estadoCivil": "CASADO(A)"}, "Casado(a)"),
                                  ({"estadoCivil": "SOLTEIRO(A)", "mantemUniaoEstavel": "SIM"}, "União Estável"),
                                  ({"estadoCivil": "SEPARADO(A) JUDICIALMENTE"}, "Separado(a) judicialmente")]:
            valores["comprador_telefone"] = "88999990000"
            preencher_equivalencias(valores)
            self.assertEqual(valores["estado_civil"], esperado)
            self.assertEqual(valores["telefone"], "88999990000")

    def test_preserva_extras_de_perfil_unico_e_limpa_na_combinacao(self):
        contrato = Perfil(
            nome="Contrato",
            campos_entrada=[CampoEntrada(id="nome", rotulo="Nome")],
            documentos_extras=[DocumentoExtra(rotulo="Contrato", nome_padrao="CONTRATO")],
        )
        outro = Perfil(
            nome="Outro",
            campos_entrada=[CampoEntrada(id="telefone", rotulo="Telefone")],
        )

        self.assertEqual(
            [d.nome_padrao for d in combinar_perfis([contrato]).perfil.documentos_extras],
            ["CONTRATO"],
        )
        self.assertEqual(combinar_perfis([contrato, outro]).perfil.documentos_extras, [])

    def test_respeita_limite_de_proponentes_do_formulario_da_pagina(self):
        damp = Perfil(nome="DAMP", max_participantes=1)
        cliente = Perfil(nome="Form Cliente", max_participantes=4)

        self.assertEqual(
            limite_participantes_para_pagina([damp, cliente], "DAMP • Dados pessoais"),
            1,
        )
        self.assertEqual(
            limite_participantes_para_pagina([damp, cliente], "Form Cliente • Identificação"),
            4,
        )
        self.assertEqual(limite_participantes_para_pagina([damp]), 1)

    def test_gera_todos_os_formularios_sem_sobrescrever_nomes_iguais(self):
        with tempfile.TemporaryDirectory() as diretorio:
            pasta = Path(diretorio)
            modelo_a = pasta / "a.pdf"
            modelo_b = pasta / "b.pdf"
            _criar_pdf(modelo_a, "NOME")
            _criar_pdf(modelo_b, "NOME")
            formulario_a = FormularioModelo("DOCUMENTO", str(modelo_a), mapeamento={"NOME": "participante.nome"})
            formulario_b = FormularioModelo("DOCUMENTO", str(modelo_b), mapeamento={"NOME": "participante.nome"})
            perfis = [Perfil(formularios=[formulario_a]), Perfil(formularios=[formulario_b])]
            participante = Participant(nome_completo="Maria", cpf="52998224725")

            resultado = gerar_documentos_de_perfis([participante], perfis, pasta, manter_editavel=True)

            self.assertEqual(len(resultado.arquivos_gerados), 2)
            self.assertEqual({arquivo.name for arquivo in resultado.arquivos_gerados}, {
                "DOCUMENTO - MARIA.pdf", "DOCUMENTO - MARIA (2).pdf",
            })
            for arquivo in resultado.arquivos_gerados:
                self.assertEqual(PdfReader(str(arquivo)).get_fields()["NOME"].value, "Maria")


class TestConferenciaMapeamento(unittest.TestCase):
    def test_classifica_ligacoes_e_incompatibilidades(self):
        campos = {
            "NOME": {"tipo": "/Tx", "estados": []},
            "ACEITE": {"tipo": "/Btn", "estados": ["/Off", "/Sim"]},
            "LIVRE": {"tipo": "/Tx", "estados": []},
        }
        mapeamento = {
            "NOME": "participante.nome",
            "ACEITE": {"origem": "participante.aceite", "valor_verdadeiro": "/Yes"},
            "ANTIGO": "participante.valor",
        }

        resultado = conferir_mapeamento(campos, mapeamento)

        self.assertEqual(resultado.ligados, ["NOME"])
        self.assertEqual(resultado.sem_ligacao, ["LIVRE"])
        self.assertEqual(resultado.nao_encontrados, ["ANTIGO"])
        self.assertEqual(resultado.estados_invalidos, ["ACEITE"])

    def test_renderiza_a_previa_sem_alterar_o_pdf(self):
        with tempfile.TemporaryDirectory() as diretorio:
            caminho = Path(diretorio) / "modelo.pdf"
            _criar_pdf(caminho, "NOME")
            tamanho_original = caminho.stat().st_size
            conferencia = conferir_mapeamento(
                {"NOME": {"tipo": "/Tx", "estados": []}},
                {"NOME": "participante.nome"},
            )

            imagem, total = renderizar_pagina_destacada(caminho, 0, conferencia)

            self.assertEqual(total, 1)
            self.assertGreater(imagem.width, 0)
            self.assertEqual(caminho.stat().st_size, tamanho_original)

    def test_damp_real_compoe_sozinho_e_com_os_demais_simples(self):
        # Regressão: o MO 29300 (único com TEXTO_LONGO) deixava a Etapa 1 sem campos.
        import json
        from dataclasses import asdict
        from utils import profile_manager
        damp = profile_manager.obter_perfil("MO 29300 (DAMP)")
        outros = [p for p in profile_manager.carregar_perfis()
                  if p.modo_fluxo == "formulario_simples" and p.nome != damp.nome]
        for grupo in ([damp], [damp, *outros]):
            resultado = combinar_perfis(grupo)
            self.assertEqual(resultado.erros, [])
            ids_longos = {c.id for c in resultado.perfil.obter_campos_participante() if c.tipo in ("TEXTO_LONGO", "ENDERECO")}
            self.assertTrue({"enderecoImovelFinanciado"} <= ids_longos)
            json.dumps(asdict(resultado.perfil), allow_nan=False)

    def test_cache_de_perfis_preserva_todos_os_atributos(self):
        # Regressão: o clone campo a campo do cache perdia `apresentacao`.
        from utils import profile_manager
        perfis = profile_manager.carregar_perfis(forcar_disco=True)
        campo = next(c for p in perfis for c in p.campos_entrada)
        campo.apresentacao = "checkbox"
        perfis[0].apresentacao = "checkbox"
        profile_manager._perfis_cache = perfis
        try:
            copia = profile_manager.carregar_perfis()
            self.assertEqual(copia, perfis)
            self.assertIsNot(copia[0], perfis[0])
        finally:
            profile_manager.invalidar_cache()

    def test_perfil_composto_informa_o_formato_do_perfil_unico(self):
        pdf = Perfil(nome="A", formato_saida="PDF", campos_entrada=[CampoEntrada(id="x", rotulo="X")])
        pdfa = Perfil(nome="B", formato_saida="PDF/A-2b", campos_entrada=[CampoEntrada(id="y", rotulo="Y")])
        self.assertEqual(combinar_perfis([pdfa]).perfil.formato_saida, "PDF/A-2b")
        self.assertEqual(combinar_perfis([pdf, pdfa]).perfil.formato_saida, "PDF")


if __name__ == "__main__":
    unittest.main()
