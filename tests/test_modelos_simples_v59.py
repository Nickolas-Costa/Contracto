"""Modelos do modo Simples adicionados na 5.9: geração ponta a ponta com dados sintéticos."""

import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from pypdf import PdfReader

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "app"))

from models.participant import Participant
from services.form_validation import preparar_participantes
from services.generator_service import gerar_documentos, resolver_variavel
from services.html_form_service import localizar_edge
from services.mapping_engine import resolver_especificacao
from services import historico
from utils import config_manager, profile_manager

COMUM = {"data_assinatura": "08/06/2026", "local_assinatura": "CAMOCIM-CE"}


def gerar(identificador, pessoas):
    """Gera sem ler os perfis do usuário (só os que acompanham o app)."""
    with tempfile.TemporaryDirectory() as tmp, \
            patch.object(profile_manager, "_caminho_perfis", return_value=Path(tmp) / "nao_existe.json"):
        profile_manager.invalidar_cache()
        perfil = next(p for p in profile_manager.carregar_perfis(forcar_disco=True) if p.identificador == identificador)
        profile_manager.invalidar_cache()
        participantes, erros = preparar_participantes([Participant(**p) for p in pessoas], perfil)
        resultado = gerar_documentos(participantes, perfil, Path(tmp), manter_editavel=True)
        assert not erros and not resultado.avisos, (erros, resultado.avisos)
        return [{k: str(v.get("/V", "")) for k, v in (PdfReader(str(a)).get_fields() or {}).items()}
                for a in resultado.arquivos_gerados]


class TestRegrasDeTexto(unittest.TestCase):
    def test_modelo_monta_texto_corrido(self):
        regra = {"modelo": "Eu, {participante.nome}, CPF {participante.cpf}.", "formato": "MAIUSCULAS"}
        valores = {"participante.nome": "ana", "participante.cpf": "1"}
        self.assertEqual(resolver_especificacao(regra, valores.get), "EU, ANA, CPF 1.")

    def test_modelo_respeita_condicao(self):
        regra = {"modelo": "Eu, {x}", "condicoes": [{"c": ["SIM"]}], "valor_falso": ""}
        self.assertEqual(resolver_especificacao(regra, {"c": "NÃO", "x": "A"}.get), "")

    def test_participante_indexado_ausente_fica_em_branco(self):
        p = Participant(nome_completo="ANA", cpf="52998224725")
        self.assertEqual(resolver_variavel("participante.3.conjuge_nome", p, [p]), "")
        self.assertEqual(resolver_variavel("texto livre", p), "texto livre")


class TestModelosSimplesNovos(unittest.TestCase):
    def test_pesquisa_vendedor_varios_vendedores_em_um_documento(self):
        docs = gerar("pesquisa_vendedor", [
            {"nome_completo": "JOSE", "cpf": "52998224725", "campos_dinamicos": {
                "tipo_unidade": "AG", "codigo_unidade": "1234", "conjuge_nome": "MARIA", "conjuge_cpf": "11144477735", **COMUM}},
            {"nome_completo": "ANTONIA", "cpf": "39053344705", "campos_dinamicos": {}}])
        self.assertEqual(len(docs), 1)
        v = docs[0]
        self.assertEqual((v["X_AG"], v["X_CCA"], v["COD_AG_PA"], v["COD_UL_CCA"]), ("X", "", "1234", ""))
        self.assertEqual((v["X_PESQUISA_PF"], v["X_PESQUISA_PJ"]), ("X", ""))
        self.assertEqual((v["NOME_VENDEDOR_2"], v["CPF_VENDEDOR_2"]), ("ANTONIA", "390.533.447-05"))
        self.assertEqual((v["CPF_CONJUGE_1"], v["NOME_CONJUGE_3"]), ("111.444.777-35", ""))
        self.assertEqual((v["DIA"], v["MES"], v["ANO"]), ("08", "Junho", "2026"))

    def test_parentesco_paragrafo_do_conjuge_so_se_casado(self):
        # O principal é o proponente; a declaração sai só para o parente (participante 2).
        proponente = {"nome_completo": "CARLOS", "cpf": "11144477735",
                      "campos_dinamicos": {"endereco_compartilhado": "Rua A, 1", **COMUM}}
        base = {"grau_parentesco": "mãe", "conjuge_nome": "RAIMUNDO"}
        casado, = gerar("parentesco", [proponente, {"nome_completo": "FRANCISCA", "cpf": "52998224725",
                                                    "campos_dinamicos": {**base, "estado_civil": "Casado(a)"}}])
        solteiro, = gerar("parentesco", [proponente, {"nome_completo": "FRANCISCA", "cpf": "52998224725",
                                                      "campos_dinamicos": {**base, "estado_civil": "Solteiro(a)"}}])
        self.assertTrue(casado["DECLARACAO_PARENTE"].startswith("Eu, FRANCISCA, CPF 529.982.247-25, estado civil Casado(a)"))
        self.assertIn("que sou mãe do proponente CARLOS, CPF 111.444.777-35", casado["DECLARACAO_PARENTE"])
        self.assertTrue(casado["DECLARACAO_CONJUGE"].startswith("Eu, RAIMUNDO, declaro"))
        self.assertEqual(solteiro["DECLARACAO_CONJUGE"], "")
        self.assertEqual(casado["DATA"], "08 de Junho de 2026")

    def test_demais_modelos_geram_um_pdf_por_pessoa(self):
        casos = {
            "autorizacao_fgts": ({"tipo_unidade": "CCA"}, "NOME_CLIENTE", "ANA"),
            "ppe_simples": ({}, "NOME COMPLETO", "ANA"),
            "descontinuidade_renda": ({"documento_identidade": "RG nº 1", "profissao": "vendedora", "endereco": "Rua A",
                                       "exercicio_ir": "2025/2026", "fonte_pagadora": "07.660.350/0001-23",
                                       "valor_renda": "500,00"}, "DECLARACAO", "no valor total de R$ 500,00"),
            "cancelamento_avaliacao": ({"telefone": "(88) 99999-1234"}, "TELEFONE", "(88) 99999-1234"),
            "averbacao_cadastro": ({"profissao": "empresário", "rg": "1 SSP/CE", "endereco": "Rua A",
                                    "matricula": "12.345", "iptu": "01.02"}, "ENDERECAMENTO", "DO 2º OFÍCIO"),
            "habite_se": ({"endereco_obra": "Rua B", "banheiros_obra": "2", "numero_alvara": "1",
                           "numero_art_rrt": "2"}, "DECLARACAO", "município de Camocim/CE"),
        }
        for ident, (extra, campo, esperado) in casos.items():
            with self.subTest(ident):
                docs = gerar(ident, [{"nome_completo": "ANA", "cpf": "52998224725",
                                      "campos_dinamicos": {**extra, **COMUM}}])
                self.assertEqual(len(docs), 1)
                self.assertIn(esperado, docs[0][campo])


class TestParentescoComDamp(unittest.TestCase):
    """Proponente = participante principal (o do DAMP); o parente que declara entra como participante 2."""

    def _perfis(self, *ids):
        with tempfile.TemporaryDirectory() as tmp, \
                patch.object(profile_manager, "_caminho_perfis", return_value=Path(tmp) / "nao_existe.json"):
            profile_manager.invalidar_cache()
            perfis = {p.identificador: p for p in profile_manager.carregar_perfis(forcar_disco=True)}
            profile_manager.invalidar_cache()
        return [perfis[i] for i in ids]

    def test_campos_do_parente_so_a_partir_do_participante_2(self):
        from services.profile_composer import combinar_perfis
        combinado = combinar_perfis(self._perfis("inicial_01", "parentesco")).perfil
        campos = {c.id: c for c in combinado.campos_entrada}
        self.assertEqual(combinado.max_participantes, 4)
        self.assertEqual(campos["grau_parentesco"].desde_participante, 2)
        self.assertIsNone(campos["estadoCivil"].desde_participante)  # o DAMP também pede o do proponente
        self.assertNotIn("proponente_nome", campos)
        proponente = Participant(nome_completo="CARLOS", cpf="11144477735")
        parente = Participant(nome_completo="FRANCISCA", cpf="52998224725", campos_dinamicos={"grau_parentesco": "mãe"})
        _, erros = preparar_participantes([proponente, parente], combinado)
        self.assertNotIn({"participant": 1, "field": "grau_parentesco"}, erros)
        _, erros = preparar_participantes([proponente, Participant(nome_completo="F", cpf="52998224725")], combinado)
        self.assertIn({"participant": 2, "field": "grau_parentesco"}, erros)

    def test_cada_perfil_gera_so_para_os_participantes_que_cabem_nele(self):
        from services import generator_service
        damp, parentesco = self._perfis("inicial_01", "parentesco")
        pessoas = [Participant(nome_completo="CARLOS", cpf="11144477735"), Participant(nome_completo="FRANCISCA", cpf="52998224725")]
        vistos = {}
        falso = lambda participantes, perfil, **_: vistos.setdefault(perfil.nome, len(participantes)) and generator_service.ResultadoGeracao()
        with patch.object(generator_service, "gerar_documentos", side_effect=falso):
            generator_service.gerar_documentos_de_perfis(pessoas, [damp, parentesco], Path("."))
        self.assertEqual(vistos, {"MO 29300 (DAMP)": 1, "Declaração de Parentesco": 2})
        erros = generator_service.validar_antes_de_gerar(pessoas[:1], parentesco, Path("."))
        self.assertTrue(any(e.startswith("Declaração de Parentesco: o participante principal é o proponente") for e in erros))

    def test_perfil_salvo_antigo_recebe_a_correcao(self):
        antigo = {"nome": "Declaração de Parentesco", "identificador": "parentesco", "modo_fluxo": "formulario_simples",
                  "formularios": [{"nome": "Declaração de Parentesco", "caminho": "", "geracao": "por_participante",
                                   "recurso": "modelo_10"}],
                  "campos_entrada": [{"id": "grau_parentesco", "rotulo": "Grau", "escopo": "participante"},
                                     {"id": "proponente_nome", "rotulo": "Nome do proponente", "escopo": "global"}]}
        with tempfile.TemporaryDirectory() as tmp, \
                patch.object(profile_manager, "_caminho_perfis", return_value=Path(tmp) / "perfis.json"):
            (Path(tmp) / "perfis.json").write_text(json.dumps([antigo]), encoding="utf-8")
            profile_manager.invalidar_cache()
            perfil = next(p for p in profile_manager.carregar_perfis(forcar_disco=True) if p.identificador == "parentesco")
            profile_manager.invalidar_cache()
        self.assertEqual(perfil.formularios[0].geracao, "por_dependente")
        self.assertEqual([c.id for c in perfil.campos_entrada], ["grau_parentesco", "aviso_parentesco"])
        self.assertEqual(perfil.campos_entrada[0].desde_participante, 2)


class TestTrocaDeModelo(unittest.TestCase):
    """Menu ⋯ do bloco de escolha: versão do app ou arquivo do Explorer, salvo num perfil temporário."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.pasta = Path(tmp.name)
        patcher = patch.object(profile_manager, "_caminho_perfis", return_value=self.pasta / "perfis.json")
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(profile_manager.invalidar_cache)
        profile_manager.invalidar_cache()
        from api.jobs import Jobs
        self.jobs = Jobs()
        self.addCleanup(self.jobs.close)

    def _id(self, nome):
        return next(p["profile_id"] for p in self.jobs.catalog() if p["name"] == nome)

    def _modelo(self, nome):
        return next(p["template"] for p in self.jobs.catalog() if p["name"] == nome)

    def _arquivo(self, nome):
        (self.pasta / nome).write_text("x", encoding="utf-8")
        return self.jobs.selections.register(self.pasta / nome, "template")

    def test_damp_alterna_versoes_e_aceita_html_do_explorer(self):
        from api.models import TemplateInput
        damp = self._id("MO 29300 (DAMP)")
        self.assertEqual(self._modelo("MO 29300 (DAMP)")["version"], "modelo_15")
        self.jobs.set_template(damp, TemplateInput(version="modelo_01"))
        self.assertEqual(self._modelo("MO 29300 (DAMP)"), {"version": "modelo_01", "file": "", "versions": [
            {"id": "modelo_15", "label": "v042 (HTML)"}, {"id": "modelo_01", "label": "v039 (PDF)"}]})
        # Um HTML novo vai para a versão HTML, mesmo estando no PDF.
        self.jobs.set_template(damp, TemplateInput(file_id=self._arquivo("ndamp_v43.html")))
        modelo = self._modelo("MO 29300 (DAMP)")
        self.assertEqual((modelo["version"], modelo["file"]), ("modelo_15", "ndamp_v43.html"))

    def test_arquivo_escolhido_vira_copia_com_a_logo(self):
        from api.jobs import ApiError
        from api.models import TemplateInput
        damp = self._id("MO 29300 (DAMP)")
        (self.pasta / "novo.html").write_text('<img src="logo.png">', encoding="utf-8")
        selecao = self.jobs.selections.register(self.pasta / "novo.html", "template")
        with self.assertRaisesRegex(ApiError, "logo.png"):
            self.jobs.set_template(damp, TemplateInput(file_id=selecao))
        (self.pasta / "logo.png").write_bytes(b"png")
        self.jobs.set_template(damp, TemplateInput(file_id=selecao))
        (self.pasta / "novo.html").unlink()  # o original some: o perfil usa a cópia
        (self.pasta / "logo.png").unlink()
        copia = self.pasta / "modelos" / "inicial_01"
        self.assertEqual(sorted(a.name for a in copia.iterdir()), ["logo.png", "novo.html"])
        perfil = next(p for p in profile_manager.carregar_perfis(forcar_disco=True) if p.identificador == "inicial_01")
        self.assertEqual(Path(perfil.formularios[0].caminho), copia / "novo.html")

    def test_tela_perfis_devolve_entrada_do_catalogo_sem_erro(self):
        from dataclasses import asdict
        from api.http import _mesclar_edicao
        entrada = next(p for p in self.jobs.catalog() if p["name"] == "MO 29300 (DAMP)")
        final = _mesclar_edicao(asdict(profile_manager.Perfil(nome="X")), {"category": "CAIXA", "template": entrada["template"]})
        self.assertEqual(final["categoria"], "CAIXA")

    def test_modelo_so_pdf_recusa_html(self):
        from api.jobs import ApiError
        from api.models import TemplateInput
        parentesco = self._id("Declaração de Parentesco")
        with self.assertRaises(ApiError):
            self.jobs.set_template(parentesco, TemplateInput(file_id=self._arquivo("x.html")))
        self.jobs.set_template(parentesco, TemplateInput(file_id=self._arquivo("novo.pdf")))
        self.assertEqual(self._modelo("Declaração de Parentesco")["file"], "novo.pdf")
        self.jobs.set_template(parentesco, TemplateInput(version="modelo_10"))  # restaurar padrão
        self.assertEqual(self._modelo("Declaração de Parentesco")["file"], "")


@unittest.skipUnless(sys.platform == "win32" and localizar_edge(), "Formulário HTML precisa do Microsoft Edge (Windows).")
class TestDampHtml(unittest.TestCase):
    def test_rodape_mostra_a_pasta_de_destino_e_o_leitor_le_de_volta(self):
        from services.html_form_service import preencher_html
        from services.generator_service import obter_mapeamento_formulario, resolver_caminho_formulario
        from services import leitura_formulario, pdf_extraction
        with tempfile.TemporaryDirectory() as tmp, \
                patch.object(profile_manager, "_caminho_perfis", return_value=Path(tmp) / "nao_existe.json"):
            profile_manager.invalidar_cache()
            perfil = next(p for p in profile_manager.carregar_perfis(forcar_disco=True) if p.identificador == "inicial_01")
            profile_manager.invalidar_cache()
            formulario = perfil.formularios[0]
            valores = {nome: {"#text_nome": "MARIA TESTE", "#text_cpf": "529.982.247-25"}.get(nome, "")
                       for nome in obter_mapeamento_formulario(formulario)}
            saida = Path(tmp) / "Pasta Destino"
            pdf = saida / "DAMP MARIA.pdf"
            self.assertEqual(preencher_html(resolver_caminho_formulario(formulario), valores, pdf), [])
            self.assertEqual([a.name for a in saida.iterdir()], ["DAMP MARIA.pdf"])  # a página provisória saiu
            paginas = pdf_extraction.ler_pdf(pdf).paginas
        self.assertIn("Pasta%20Destino/DAMP%20MARIA.html", " ".join(paginas))
        self.assertNotIn("Contracto_tmp_html_", " ".join(paginas))
        lidos = {i["campo"]: i["valor"] for i in leitura_formulario.ler_damp(paginas)}
        self.assertEqual((lidos.get("nome_completo"), lidos.get("cpf")), ("MARIA TESTE", "529.982.247-25"))

    def test_damp_v042_pela_fila_publica_pdf_e_html_editavel(self):
        from api.jobs import Jobs
        from api.models import GenerateInput
        dados = {"dataNascimento": "01/02/1980", "estadoCivil": "CASADO(A)", "regimeCasamento": "PARTICIPAÇÃO FINAL NOS AQUESTOS",
                 "dataCasamentoOuUniaoEstavel": "10/10/2005", "situacaoOcupacional": "ATIVO",
                 "profissaoMaiorRendimento": "COMERCIANTE", "municipioUfOcupacaoPrincipal": "CAMOCIM/CE",
                 "municipioUfResidencia": "SOBRAL-CE", "tempoResidenciaAnos": "10", "tempoResidenciaMeses": "2",
                 "possuiImovel": "NÃO", "situacaoImpostoRenda": "ISENTO", "irAnoBase": "2025", "irExercicio": "2026",
                 "enderecoImovelFinanciado": "RUA A, 100, CENTRO", "municipioUfImovelFinanciado": "Granja-CE", "usufruto": "RENUNCIEI_AO_USUFRUTO",
                 "municipioUfUsufruto": "Viçosa do Ceará/CE",
                 "modalidade": "AQUISICAO_IMOVEL_CONCLUIDO", "valorModalidade": "150.000,00",
                 "enquadramento": "AQUISICAO_OU_CONSTRUCAO_A_VISTA", "fgtsFuturo": "NÃO", "utilizaContaFgts": "SIM"}
        with tempfile.TemporaryDirectory() as tmp, \
                patch.object(profile_manager, "_caminho_perfis", return_value=Path(tmp) / "nao_existe.json"), \
                patch.dict(os.environ, {"APPDATA": tmp, "LOCALAPPDATA": tmp}):
            profile_manager.invalidar_cache()
            config_manager.invalidar_cache()
            saida = Path(tmp) / "saida"
            saida.mkdir()
            jobs = Jobs()
            self.addCleanup(jobs.close)
            damp = next(p["profile_id"] for p in jobs.catalog() if p["name"] == "MO 29300 (DAMP)")
            job = jobs.generate(GenerateInput(
                profile_ids=[damp], output_id=jobs.selections.register(saida, "directory"), manter_editavel=True,
                participants=[{"nome_completo": "JOSE DE SOUSA", "cpf": "52998224725", "data_assinatura": "08/06/2026",
                               "local_assinatura": "CAMOCIM-CE", "campos_dinamicos": dados}]))
            for _ in range(600):
                estado = jobs.snapshot(job["job_id"] if isinstance(job, dict) else job.job_id)
                if estado.status in {"completed", "failed", "cancelled"}:
                    break
                time.sleep(0.1)
            self.assertEqual(estado.status, "completed", estado.error)
            self.assertEqual([f.name for f in estado.files], ["MO 29300 (DAMP) JOSE.pdf"])  # só PDFs na lista
            nomes = sorted(a.name for a in saida.iterdir())
            pdf = jobs.selections.resolve(estado.file_ids[0], "file")
            paginas = PdfReader(str(pdf)).pages
            textos = [p.extract_text() for p in paginas]
            texto = " ".join(textos)
            historico_salvo = historico.listar()
            dados_salvos = json.loads((saida / "Jose.contracto").read_text(encoding="utf-8"))
        config_manager.invalidar_cache()
        self.assertEqual(nomes, ["Jose.contracto", "MO 29300 (DAMP) JOSE.html", "MO 29300 (DAMP) JOSE.pdf", "logocaixagrayscale.png"])
        self.assertEqual(dados_salvos["participantes"][0]["campos_dinamicos"]["valorModalidade"], "150.000,00")
        self.assertEqual([h["pasta"] for h in historico_salvo], [str(saida)])
        self.assertEqual(len(paginas), 2, textos[-1][:600])  # escala de 85%: sem a 3ª página quase vazia, mesmo com FGTS
        for trecho in ("JOSE DE SOUSA", "529.982.247-25", "PARTICIPAÇÃO FINAL NOS AQUESTOS", "SOBRAL", "GRANJA",
                       "VIÇOSA DO CEARÁ", "R$ 150.000,00", "29.300 v042"):
            self.assertIn(trecho, texto)
        self.assertNotIn("DESEMPREGADO", texto.upper())  # alternativas não marcadas somem do PDF
        self.assertNotIn("PARTICIPANTE.", texto.upper())  # variável ausente fica em branco, não vira o nome
        # Cabeçalho/rodapé do navegador: data/hora da emissão, local do arquivo e numeração de página.
        self.assertIn("1/2", textos[0])
        self.assertIn("2/2", textos[1])
        self.assertIn("file:///", texto)


class TestHtmlPreenchido(unittest.TestCase):
    def test_valor_digitado_nao_escapa_do_script(self):
        from services.html_form_service import html_preenchido
        with tempfile.TemporaryDirectory() as tmp:
            modelo = Path(tmp) / "f.html"
            modelo.write_text("<html><body></body></html>", encoding="utf-8")
            html = html_preenchido(modelo, {"nome": "</script><!--<script>alert(1)</script>"})
        self.assertEqual(html.count("<script>"), 1)
        self.assertEqual(html.count("</script>"), 1)
        self.assertIn("\\u003c/script>", html)


if __name__ == "__main__":
    unittest.main()
