"""Base do frontend web: arquivos, tokens, CSP, integridade do HTML, IDs únicos e shell."""

import re
import unittest
from html.parser import HTMLParser
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent / "frontend"
# A Etapa 1 foi fatiada em módulos (perfis, conferência, calendário); os textos
# esperados valem para o conjunto.
MODULOS_ETAPA1 = ["etapa1", "perfis", "conferencia", "calendario"]


def _etapa1() -> str:
    return "".join((RAIZ / f"js/{n}.js").read_text(encoding="utf-8") for n in MODULOS_ETAPA1)

TOKENS_OBRIGATORIOS = [
    "--c-primary", "--c-bg", "--c-surface", "--c-text", "--c-success",
    "--c-warning-badge", "--c-error", "--r-card", "--r-button", "--r-input",
]


class _IDCollectorParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []
        self.doctypes = 0
        self.head_count = 0
        self.body_count = 0
        self.app_count = 0

    def handle_decl(self, decl):
        if decl.lower().startswith("doctype"):
            self.doctypes += 1

    def handle_starttag(self, tag, attrs):
        if tag == "head":
            self.head_count += 1
        elif tag == "body":
            self.body_count += 1

        for attr, value in attrs:
            if attr == "id":
                if value == "app":
                    self.app_count += 1
                if value:
                    self.ids.append(value)


class TestFrontendBase(unittest.TestCase):
    def test_arquivos_presentes(self):
        for rel in ["index.html", "lab.html", "css/tokens.css", "css/layout.css",
                    "assets/logo.png",
                    "js/api.js", "js/ui.js", "js/etapa1.js", "js/perfis.js", "js/conferencia.js", "js/calendario.js", "js/etapa2.js",
                    "js/app.js"]:
            self.assertTrue((RAIZ / rel).is_file(), rel)

    def test_referencias_resolvem(self):
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        for attr, pasta in (("src", "js"), ("href", "css")):
            for alvo in re.findall(rf'{attr}="([^"]+)"', html):
                if alvo.startswith(("http", "#")):
                    continue
                self.assertTrue((RAIZ / alvo).is_file(), alvo)

    def test_tokens_presentes(self):
        css = (RAIZ / "css/tokens.css").read_text(encoding="utf-8")
        for token in TOKENS_OBRIGATORIOS:
            self.assertIn(token, css, token)
        self.assertIn('[data-theme="dark"]', css)

    def test_sem_rede_externa_e_sem_inline(self):
        for nome in ["index.html"] + [f"js/{n}.js" for n in ["api", "ui", "form-state", *MODULOS_ETAPA1, "etapa2", "conversao", "app"]]:
            texto = (RAIZ / nome).read_text(encoding="utf-8")
            self.assertNotIn("http://", texto, nome)
            self.assertNotIn("https://", texto, nome)
            self.assertNotIn('setAttribute("onclick"', texto, nome)
        self.assertNotIn("onclick=", (RAIZ / "index.html").read_text(encoding="utf-8"))
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        self.assertIn("Content-Security-Policy", html)

    def test_js_balanceado(self):
        for nome in ["api.js", "ui.js", "etapa1.js", "perfis.js", "conferencia.js", "calendario.js", "etapa2.js", "conversao.js", "app.js"]:
            texto = (RAIZ / "js" / nome).read_text(encoding="utf-8")
            for abre, fecha in [("{", "}"), ("(", ")"), ("[", "]")]:
                self.assertEqual(
                    texto.count(abre), texto.count(fecha), f"{nome} {abre}{fecha}"
                )

    def test_acessibilidade_basica(self):
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        css = (RAIZ / "css/layout.css").read_text(encoding="utf-8")
        for exigido in ['lang="pt-BR"', "aria-current", 'role="status"',
                        'aria-modal="true"', "<label", "prefers-reduced-motion"]:
            self.assertIn(exigido, html + css, exigido)
        # ADR 0021: nenhum indicador técnico de backend exposto ao usuário final.
        self.assertNotIn('id="conexao"', html)

    def test_tema_inicial_splash_e_fundo(self):
        from app.utils import config_manager
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        css = (RAIZ / "css/layout.css").read_text(encoding="utf-8")
        cabeca = html.split("</head>")[0]
        self.assertIn('<script src="js/tema-inicial.js"></script>', cabeca)
        self.assertIn('id="splash-texto" role="status"', html)
        self.assertIn("splash-barra", css)
        for fundo in ("brilho", "liso"):
            self.assertIn(f'[data-fundo="{fundo}"]', css)
        self.assertIn('id="cfg-fundo"', html)
        self.assertEqual(config_manager.obter_defaults()["fundo"], "ondas")
        self.assertIs(config_manager.obter_defaults()["verificar_atualizacoes"], True)
        self.assertIn('id="cfg-verificar-atualizacoes"', html)

    def test_estrutura_revisao_visual(self):
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        css = (RAIZ / "css/layout.css").read_text(encoding="utf-8")
        # Logo no lugar do "C" genérico + favicon.
        self.assertIn('assets/logo.png', html)
        self.assertIn('rel="icon"', html)
        # Stepper em 3 etapas: preencher, conferir, concluir.
        for n in ["1", "2", "3"]:
            self.assertIn(f'data-etapa="{n}"', html)
        self.assertNotIn('data-etapa="4"', html)
        # Sem contador de selecionados e sem bloco "antes de gerar".
        self.assertNotIn("selecao-resumo", html)
        self.assertNotIn("Antes de gerar", html)
        self.assertIn('id="btn-selecionar-todos"', html)
        # ADR 0021: modos dentro da toolbar, badge visível, sem painel lateral.
        self.assertIn('class="modos toolbar-mode"', html)
        self.assertNotIn('id="badge-participantes"', html)  # contador sem uso: saiu para caber Recentes
        self.assertIn('id="paginacao-form"', html)
        self.assertNotIn('class="summary"', html)
        self.assertNotIn('id="resumo-participantes"', html)
        # Scroll estilizado, faixa do modal e fundo modular.
        for exigido in ["::-webkit-scrollbar", "scrollbar-width",
                        "modal-titulo-faixa", "modal-fechar",
                        "repeating-linear-gradient"]:
            self.assertIn(exigido, css)
        # Sobre vive dentro de Configs; Config ocupa o lugar do Sobre na toolbar.
        self.assertIn('id="btn-config-topo"', html)
        self.assertNotIn('id="btn-sobre-topo"', html)
        # Foto 6: seção Sobre removida; versão dentro do modal de Ajuda.
        self.assertNotIn('id="secao-sobre"', html)
        self.assertNotIn('id="sobre-versao"', html)
        ui_js = (RAIZ / "js/ui.js").read_text(encoding="utf-8")
        self.assertNotIn('carregarSobre', ui_js)
        self.assertIn('versao-app', (RAIZ / "js/ajuda.js").read_text(encoding="utf-8"))
        # Foto 1: sem pill de fila na toolbar; andamento em toast/modal.
        self.assertNotIn('indicador-fila-global', html)
        self.assertIn('id="btn-fila"', html)
        # Loading de modelos com skeleton + retry; Revisar com destaque.
        etapa1 = _etapa1()
        for exigido in ["mostrarCarregamentoModelos", "mostrarErroModelos", "btn-recarregar-modelos"]:
            self.assertIn(exigido, etapa1, exigido)
        for exigido in ["skeleton", "spinner", "btn-revisar", "btn-sm", "action-row"]:
            self.assertIn(exigido, css, exigido)
        # v4.5.21: toolbar sem wrap, stepper 3 passos, recursos removidos.
        self.assertIn('class="toolbar-actions"', html)
        self.assertIn('>Concluir</button>', html)
        self.assertNotIn('Revisar documentos', html)
        self.assertNotIn('lista-capacidades', html)
        self.assertNotIn('recurso-badge', css)
        self.assertNotIn("backdrop-filter", css)  # sem vidro: o blur deixava áreas sem repintar no WebView2
        for exigido in ["toolbar-actions", "forms-grid", "form-card", "conf-resumo",
                        "conf-grid", "profile-menu", "modal-viewer-expandido"]:
            self.assertIn(exigido, css, exigido)
        etapa2 = (RAIZ / "js/etapa2.js").read_text(encoding="utf-8")
        for exigido in ["Abrir no leitor padrão", "Expandir", "alternarExpansao"]:
            self.assertIn(exigido, etapa2, exigido)
        self.assertIn("modal-viewer-expandido", (RAIZ / "js/ui.js").read_text(encoding="utf-8"))
        for exigido in ["nomeExibicao", "Form Seguro", "rotuloOpcao", "profile-menu-box"]:
            self.assertIn(exigido, etapa1, exigido)
        self.assertNotIn('data-etapa="4"', ui_js)
        # v4.5.22: prefill local_padrao, import/export por arquivo, validações.
        for exigido in ["local_padrao", "recarregarCatalogo", "importProfile",
                        "exportProfile", "Salvar .json", "Escolher arquivo .json",
                        "valorNumericoValid", "valorConf"]:
            self.assertIn(exigido, etapa1, exigido)
        form_js = (RAIZ / "js/form-state.js").read_text(encoding="utf-8")
        self.assertIn("valorNumericoValid", form_js)

    def test_toolbar_consolidada_adr0021(self):
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        toolbar = html.split('<header class="toolbar">', 1)[1].split("</header>", 1)[0]
        self.assertIn('id="modo-simples"', toolbar)
        self.assertIn('id="modo-contrato"', toolbar)
        self.assertNotIn('id="conexao"', toolbar)

    def test_ajustes_v4526_topbar_viewer_formato_e_perfis(self):
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        css = (RAIZ / "css/layout.css").read_text(encoding="utf-8")
        # Topbar fixa abaixo de calendário/toast/modal; estática quando quebra em linhas.
        toolbar = re.search(r"\n\.toolbar\{([^}]*)\}", css).group(1)
        self.assertIn("position:sticky", toolbar)
        z = int(re.search(r"z-index:(\d+)", toolbar).group(1))
        for seletor in (r"\.calendario-pop", r"#toasts", r"\.overlay"):
            self.assertLess(z, int(re.search(seletor + r"\{[^}]*z-index:(\d+)", css).group(1)), seletor)
        self.assertRegex(css, r"@media\(max-width:1150px\)\{\.toolbar\{[^}]*position:relative")
        # Visualizador: uma única regra de largura, sem valor fixo em px/vw.
        self.assertEqual(len(re.findall(r"\.pdf-preview\{[^}]*width:", css)), 1)
        self.assertNotIn("min(900px,80vw)", css)
        # Formato como botões (o select oculto segue como fonte do valor).
        etapa2 = (RAIZ / "js/etapa2.js").read_text(encoding="utf-8")
        conversao = (RAIZ / "js/conversao.js").read_text(encoding="utf-8")
        self.assertIn("segmentar", etapa2)
        self.assertIn("segmentar", conversao)
        self.assertIn("formato_saida", etapa2)
        self.assertIn("formato_saida", conversao)
        # Ação primária por último nas telas com botões inferiores.
        for primario, anterior in (("btn-finalizar", "btn-abrir-pasta"), ("btn-converter", "btn-conversao-abrir"),
                                   ("btn-cfg-salvar", "btn-cfg-descartar")):
            self.assertLess(html.index(f'id="{anterior}"'), html.index(f'id="{primario}"'), primario)
        self.assertLess(html.index('id="btn-voltar"'), html.index('id="btn-fila"'))
        # Perfis separados por modo; arrasto da Conversão não reabre o seletor.
        etapa1 = _etapa1()
        for exigido in ("Modo Simples", "Modo Contrato", "perfis-grupo"):
            self.assertIn(exigido, etapa1 + css, exigido)
        self.assertNotIn('addEventListener("drop", () => { anexar(); })', conversao)
        self.assertIn("receberArrasto", conversao)

    def test_etapa1_fatiada_em_modulos_carregados_antes_dela(self):
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        ordem = [html.index(f'js/{n}.js') for n in ("calendario", "conferencia", "perfis", "etapa1", "etapa2")]
        self.assertEqual(ordem, sorted(ordem))
        etapa1 = (RAIZ / "js/etapa1.js").read_text(encoding="utf-8")
        for modulo in ("ContractoPerfis", "ContractoConferencia", "ContractoCalendario"):
            self.assertIn(modulo, etapa1)
        # Cada módulo cuida do que é seu; nada de volta para o miolo da Etapa 1.
        for nome in ("renderProfilesManagement", "duplicarPerfilModal", "abrirCalendario", "HUMAN_CONF"):
            self.assertNotIn("function " + nome, etapa1)
        self.assertLess(len(etapa1.splitlines()), 900)

    def test_boot_aguarda_ponte(self):
        app_js = (RAIZ / "js/app.js").read_text(encoding="utf-8")
        api_js = (RAIZ / "js/api.js").read_text(encoding="utf-8")
        # O boot depende do adaptador, não do shell (contrato congelado).
        self.assertIn("ContractoAPI.aoPronto", app_js)
        self.assertNotIn("pywebview", app_js)
        self.assertIn("pywebviewready", api_js)
        self.assertIn("finalizarArranque", app_js)
        # Corridas e recuperação são exercitadas no teste de comportamento JS.
        self.assertIn("conectando", app_js)
        self.assertIn("ContractoEtapa2.ligar()", app_js)

    def test_shell_isolado_no_adaptador(self):
        # ADR 0024 §1: só api.js conhece o shell nativo; trocar pywebview→Tauri
        # é um único arquivo. Qualquer outro arquivo referenciando o shell falha.
        alvos = sorted((RAIZ / "js").glob("*.js")) + [RAIZ / "index.html", RAIZ / "lab.html"]
        for caminho in alvos:
            if caminho.name == "api.js":
                continue
            texto = caminho.read_text(encoding="utf-8")
            self.assertNotIn("pywebview", texto, caminho.name)
            self.assertNotIn("__TAURI__", texto, caminho.name)
        api_js = (RAIZ / "js/api.js").read_text(encoding="utf-8")
        for exigido in ["aoPronto", "__TAURI__"]:
            self.assertIn(exigido, api_js, exigido)

    def test_build_embarca_frontend(self):
        spec_path = RAIZ.parent / "scripts" / "generate_spec.py"
        spec_code = spec_path.read_text(encoding="utf-8")
        self.assertIn("(str(root_dir / 'frontend'), 'frontend')", spec_code)
        app_js = (RAIZ / "js/app.js").read_text(encoding="utf-8")
        # Capacidades carregadas no arranque para não desativar PDF/A à toa.
        self.assertIn("/api/v1/capabilities", app_js)
        self.assertIn("capacidades(", app_js)

    def test_etapa2_sem_ids_fantasmas(self):
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        etapa2 = (RAIZ / "js/etapa2.js").read_text(encoding="utf-8")
        for exigido in ['id="formato-opcoes"', 'id="capacidade-formato"',
                        'id="estado-trabalho"', 'id="fila-detalhe"']:
            self.assertIn(exigido, html)
        # Todo id lido pelo JS da Etapa 2 existe no HTML.
        for usado in sorted(set(re.findall(r'\$\("([\w-]+)"\)', etapa2))):
            self.assertIn(f'id="{usado}"', html, usado)
        self.assertIn('<select id="anexo-tipo"', html)
        self.assertIn("selectedOptions", etapa2)

    def test_conversao_sem_ids_fantasmas(self):
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        conversao = (RAIZ / "js/conversao.js").read_text(encoding="utf-8")
        for exigido in ['id="tela-conversao"', 'id="drop-conversao"',
                        'id="lista-conversao"', 'id="btn-converter"',
                        'id="modo-conversao"']:
            self.assertIn(exigido, html)
        # Todo id lido pelo JS da Conversão existe no HTML.
        for usado in sorted(set(re.findall(r'\$\("([\w-]+)"\)', conversao))):
            self.assertIn(f'id="{usado}"', html, usado)

    def test_integridade_html_e_ids_unicos(self):
        """Garante que index.html possui estrutura única e sem IDs duplicados."""
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        parser = _IDCollectorParser()
        parser.feed(html)

        self.assertEqual(parser.doctypes, 1, "HTML deve conter exatamente 1 DOCTYPE")
        self.assertEqual(parser.head_count, 1, "HTML deve conter exatamente 1 tag <head>")
        self.assertEqual(parser.body_count, 1, "HTML deve conter exatamente 1 tag <body>")
        self.assertEqual(parser.app_count, 1, "HTML deve conter exatamente 1 elemento #app")

        # Verifica unicidade de IDs no DOM
        vistos = set()
        duplicados = set()
        for elem_id in parser.ids:
            if elem_id in vistos:
                duplicados.add(elem_id)
            vistos.add(elem_id)

        self.assertEqual(duplicados, set(), f"IDs duplicados encontrados no HTML: {duplicados}")

    def test_janela_maximizada_no_shell(self):
        """Garante que webview_shell.py configura a janela principal como maximizada."""
        shell_py = (RAIZ.parent / "app" / "webview_shell.py").read_text(encoding="utf-8")
        self.assertIn("maximized=True", shell_py)

    def test_ponte_api_completa(self):
        api = (RAIZ / "js/api.js").read_text(encoding="utf-8")
        for exigido in ["getJob(", "listJobs", "getCapabilities", "selectAttachment", "openFile", "importProfile", "exportProfile", "atob("]:
            self.assertIn(exigido, api, exigido)

    def test_fila_painel_e_paginacao(self):
        etapa2 = (RAIZ / "js/etapa2.js").read_text(encoding="utf-8")
        etapa1 = _etapa1()
        form = (RAIZ / "js/form-state.js").read_text(encoding="utf-8")
        for exigido in ["painelFila", "filaConhecida", "2000", "gerar(snapshot)", "recomecar", "eraEnvio", "capacidades(data)", "pacoteProcesso", "document_type", "novoRequestId"]:
            self.assertIn(exigido, etapa2 + etapa1, exigido)
        for exigido in ["paginacao-form", "irParaPagina", "resolverPaginas", "field-textarea", "form().calcular", "sincronizarSelecao", "corpo-conferencia", "limparCampos"]:
            self.assertIn(exigido, etapa1, exigido)
        for exigido in ["paginaDe", "if_field", "formula"]:
            self.assertIn(exigido, form, exigido)
        ui = (RAIZ / "js/ui.js").read_text(encoding="utf-8")
        self.assertIn("sincronizarStepper", ui)
        self.assertIn("etapaLiberada", ui)
        app = (RAIZ / "js/app.js").read_text(encoding="utf-8")
        self.assertNotIn("lista-capacidades", app)
        self.assertIn("/api/v1/capabilities", app)
        ui = (RAIZ / "js/ui.js").read_text(encoding="utf-8")
        # Config com rascunho: aplica somente ao salvar; sem densidade.
        for exigido in ["cfgCarregarRascunho", "cfgSalvar", "cfgDescartar", "btn-cfg-salvar", "local_padrao"]:
            self.assertIn(exigido, ui, exigido)
        html = (RAIZ / "index.html").read_text(encoding="utf-8")
        self.assertNotIn("cfg-tamanho-quadros", html)
        self.assertNotIn("(Backend)", html)
        self.assertIn('id="cfg-cores"', html)
        for exigido in ["CORES_PREDEFINIDAS", "marcarSwatch", "#1E6FB3"]:
            self.assertIn(exigido, ui, exigido)
        css = (RAIZ / "css/layout.css").read_text(encoding="utf-8")
        self.assertIn("color-swatches", css)
        self.assertNotIn("color:#fff", css.replace(" ", ""))


class EquivalenciasEspelhadas(unittest.TestCase):
    def test_form_state_conhece_todas_as_equivalencias_do_backend(self):
        # Reabrir/trocar de modelos completa os dois nomes no navegador; um par novo no Python precisa entrar lá também.
        import sys
        sys.path.insert(0, str(RAIZ.parent / "app"))
        from services.profile_composer import EQUIVALENCIAS
        js = (RAIZ / "js/form-state.js").read_text(encoding="utf-8")
        for derivado, (fonte, _, _) in EQUIVALENCIAS.items():
            self.assertIn(f'usar("{fonte}", "{derivado}")', js)
            self.assertIn(f'usar("{derivado}", "{fonte}")', js)


if __name__ == "__main__":
    unittest.main()
