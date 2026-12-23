"""Gera os PNG/ICO do app a partir de uma proposta em docs/icone/propostas/ (Edge headless renderiza o SVG; Pillow monta o .ico).

Uso: python scripts/gerar_icone.py [atual|S3]   (requer Microsoft Edge e Pillow)
`atual` usa a logo oficial já gerada por docs/icone/gerar_logo.py (icone_contracto.svg e logo_cabecalho.svg);
um nome de proposta copia docs/icone/propostas/proposta_<NOME>.svg e renderiza as propostas para comparação.
"""
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
ICONES = RAIZ / "app" / "assets" / "icons"
FONTES = RAIZ / "docs" / "icone"  # fora de app/assets para não ir ao pacote
PROPOSTAS = FONTES / "propostas"
EDGE = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")


def renderizar(svg: Path, destino: Path, lado: int) -> Image.Image:
    # Página com o SVG em tamanho fixo e fundo transparente: o Edge salva o PNG com alfa.
    with tempfile.TemporaryDirectory() as pasta:
        html = Path(pasta, "i.html")
        html.write_text(f'<body style="margin:0;background:transparent"><img src="{svg.as_uri()}" width="{lado}" height="{lado}" style="display:block">', encoding="utf-8")
        subprocess.run([str(EDGE), "--headless", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
                        "--default-background-color=00000000", f"--window-size={lado},{lado}",
                        f"--screenshot={destino}", html.as_uri()], check=True, capture_output=True)
    return Image.open(destino).convert("RGBA")


def main() -> None:
    if not EDGE.exists():
        raise SystemExit("[ERRO] Microsoft Edge não encontrado.")
    nome = sys.argv[1] if len(sys.argv) > 1 else "S3"
    fonte = FONTES / "icone_contracto.svg"
    sem_tile = FONTES / "logo_cabecalho.svg"
    if nome != "atual":
        escolhida = PROPOSTAS / f"proposta_{nome}.svg"
        if not escolhida.exists():
            raise SystemExit(f"[ERRO] Proposta inexistente: {escolhida.name}")
        for svg in PROPOSTAS.glob("proposta_*.svg"):
            renderizar(svg, svg.with_suffix(".png"), 512)
        shutil.copy2(escolhida, fonte)
        # Cabeçalho do app: o mesmo desenho sem o tile (a barra já tem fundo próprio).
        sem_tile.write_text(re.sub(r'<rect id="tile"[^>]*/>', "", escolhida.read_text(encoding="utf-8")), encoding="utf-8")
    grande = renderizar(fonte, ICONES / "app_icon.png", 1024)
    grande.resize((512, 512), Image.LANCZOS).save(ICONES / "app_icon.png")
    grande.save(ICONES / "LOGO_OFICIAL_CONTRACTO.png")
    # Até 32 px a luz e a sombra borram: esses tamanhos saem da versão chapada, se existir.
    chapado = FONTES / "variantes" / "icone_chapado.svg"
    base_pequena = renderizar(chapado, ICONES / "_chapado.png", 256) if chapado.exists() else grande
    (ICONES / "_chapado.png").unlink(missing_ok=True)
    pequenos = [(base_pequena if t <= 32 else grande).resize((t, t), Image.LANCZOS) for t in (16, 24, 32, 48, 64, 128)]
    grande.resize((256, 256), Image.LANCZOS).save(ICONES / "app_icon.ico", sizes=[(t, t) for t in (16, 24, 32, 48, 64, 128, 256)],
                                                 append_images=pequenos)
    cabecalho = renderizar(sem_tile, RAIZ / "frontend" / "assets" / "logo.png", 512)
    cabecalho.resize((192, 192), Image.LANCZOS).save(RAIZ / "frontend" / "assets" / "logo.png")
    shutil.copy2(ICONES / "LOGO_OFICIAL_CONTRACTO.png", RAIZ / "assets" / "LOGO_OFICIAL_CONTRACTO.png")
    print(f"Ícone '{nome}' aplicado em app/assets/icons/, frontend/assets/logo.png e assets/.")


if __name__ == "__main__":
    main()
