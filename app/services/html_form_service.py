"""Formulários em HTML (ex.: DAMP MO29300 v042): preenche como um usuário e imprime em PDF pelo Edge.

O HTML da CAIXA tem a própria lógica (jQuery): marcar uma opção esconde as outras.
Por isso o valor não é escrito no arquivo; um script injetado clica/digita nos campos
e o Microsoft Edge sem janela imprime a página. Arquivos ao lado do HTML (a logo)
seguem junto, porque o HTML os referencia pelo nome.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

EXTENSOES_HTML = {".html", ".htm"}

# Roda depois dos scripts da página: selects e caixas primeiro (podem esconder/limpar trechos),
# textos por último. Fecha os avisos (modais) que a própria página abre ao marcar opções.
# Impressão: escala de 85% (como no painel do navegador; a 90%, com FGTS marcado, o rodapé ainda caía numa 3ª página) e campos do tamanho
# do texto. Zoom no body, não no html: no html o Edge some com o rodapé (URL e nº de página). A largura automática da página mede antes de a fonte carregar e cortava o texto sob carga.
_SCRIPT = """<style>@media print { body { zoom: 0.85; }
  .autoajuste, .select_resizable { field-sizing: content; width: auto !important; min-width: 2ch; }
  ::placeholder { color: transparent; } }</style>
<script>
$(window).on("load", function () {
  var valores = %s;
  $.fx.off = true;
  var texto = function (el) { return el.type !== "checkbox" && el.tagName !== "SELECT"; };
  [false, true].forEach(function (fase) {
    Object.keys(valores).forEach(function (seletor) {
      var valor = valores[seletor];
      if (valor === "") return;
      $(seletor).each(function () {
        if (texto(this) !== fase) return;
        if (this.type === "checkbox") { if (!this.checked) $(this).trigger("click"); }
        else if (this.tagName === "SELECT") { $(this).val(valor).trigger("change"); }
        else if (this.isContentEditable) { $(this).text(valor); }
        else { $(this).val(valor).trigger("change"); }
      });
    });
  });
  $(".modal").modal("hide");
  $(".modal-backdrop").remove();
  $("body").removeClass("modal-open");
});
</script>
"""


_REPARAR = ("Feche o Edge e tente de novo; se continuar, repare-o em Configurações > Aplicativos > Microsoft Edge > "
            "Modificar, ou escolha a versão em PDF no menu ⋯ do formulário.")


class HtmlFormError(RuntimeError):
    """Falha ao preencher ou imprimir um formulário HTML."""


def localizar_edge() -> Path | None:
    for base in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles"), os.environ.get("LOCALAPPDATA")):
        if base and (caminho := Path(base) / "Microsoft" / "Edge" / "Application" / "msedge.exe").exists():
            return caminho
    encontrado = shutil.which("msedge")
    return Path(encontrado) if encontrado else None


def recursos_locais(modelo: Path) -> list[str]:
    """Arquivos que o HTML carrega da própria pasta (ex.: a logo em `src="logo.png"`)."""
    conteudo = modelo.read_text(encoding="utf-8-sig", errors="ignore")
    return sorted(set(re.findall(r"""src=["']([^"':/\\]+)["']""", conteudo)))


def html_preenchido(modelo: Path, valores: dict[str, str]) -> str:
    """HTML do modelo com o script que aplica os valores ao abrir."""
    conteudo = modelo.read_text(encoding="utf-8-sig")
    # Todo "<" vira <: nem "</script>" nem "<!--" digitados num campo saem do bloco <script>.
    dados = json.dumps(valores, ensure_ascii=False).replace("<", "\\u003c")
    script = _SCRIPT % dados
    posicao = conteudo.lower().rfind("</body>")
    return conteudo[:posicao] + script + conteudo[posicao:] if posicao >= 0 else conteudo + script


def copiar_com_recursos(modelo: Path, conteudo: str, destino_html: Path) -> list[Path]:
    """Grava o HTML e copia os arquivos que ficam ao lado dele (ex.: logo); devolve o que gravou."""
    destino_html.parent.mkdir(parents=True, exist_ok=True)
    destino_html.write_text(conteudo, encoding="utf-8")
    gravados = [destino_html]
    for recurso in modelo.parent.iterdir():
        if recurso.is_file() and recurso.suffix.lower() not in EXTENSOES_HTML:
            alvo = destino_html.parent / recurso.name
            if not alvo.exists():
                shutil.copy2(recurso, alvo)
                gravados.append(alvo)
    return gravados


def preencher_html(modelo: Path, valores: dict[str, str], saida_pdf: Path, html_editavel: Path | None = None) -> list[Path]:
    """Gera `saida_pdf`; com `html_editavel`, grava também o HTML preenchido e devolve os arquivos dele."""
    edge = localizar_edge()
    if edge is None:
        raise HtmlFormError("O Microsoft Edge não foi encontrado; ele é necessário para gerar formulários em HTML. "
                            "Instale o Edge ou escolha a versão em PDF no menu ⋯ do formulário.")
    conteudo = html_preenchido(modelo, valores)
    with tempfile.TemporaryDirectory(prefix="Contracto_tmp_html_") as tmp:
        pasta = Path(tmp)
        # O rodapé impresso mostra o local da página: ela fica na pasta de destino, com o nome do PDF. Sem HTML editável
        # ela é provisória e sai depois; se já houver um arquivo com esse nome, imprime da pasta temporária (nada é apagado).
        pagina = html_editavel if html_editavel is not None else saida_pdf.with_suffix(".html")
        provisoria = html_editavel is None
        if provisoria and pagina.exists():
            pagina = pasta / "pagina" / modelo.name
        gravados = copiar_com_recursos(modelo, conteudo, pagina)
        temporario = pasta / "saida.pdf"
        comando = [str(edge), "--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
                   # Cabeçalho/rodapé do navegador ligados (data e hora da emissão, local e nº de página), como na
                   # impressão manual com "Cabeçalhos e rodapés"; o --print-to-pdf já imprime gráficos de fundo.
                   f"--user-data-dir={pasta / 'perfil'}",
                   "--virtual-time-budget=10000", f"--print-to-pdf={temporario}", pagina.as_uri()]
        try:
            subprocess.run(comando, capture_output=True, timeout=90, check=False,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise HtmlFormError(f"O Microsoft Edge não respondeu ao gerar '{modelo.name}' ({exc}). {_REPARAR}") from exc
        finally:
            if provisoria:
                for arquivo in gravados:
                    arquivo.unlink(missing_ok=True)
        if not temporario.exists() or temporario.stat().st_size == 0:
            raise HtmlFormError(f"O Microsoft Edge não gerou o PDF de '{modelo.name}'. {_REPARAR}")
        saida_pdf.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(temporario), saida_pdf)
    return gravados if not provisoria else []
