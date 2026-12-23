"""Logo oficial do Contracto: C3 da rodada 8 (casa com C e a peça azul), escolhida em 2026-12-22.

Gera em docs/icone/: icone_contracto.svg (ícone do app: quadro escuro do ícone original, casa azul), logo_cabecalho.svg e, em variantes/,
logo sem quadro (clara e negativa), horizontal com o nome, preto e branco, ícone com a casa branca e ícone chapado
(sem luz e sombra, para 16–32 px). Depois: python scripts/gerar_icone.py atual
Uso: python docs/icone/gerar_logo.py
"""
import pathlib

PASTA = pathlib.Path(__file__).parent
VAR = PASTA / "variantes"
NAVY, AZUL, AZUL_ICONE = "#142236", "#1766E8", "#3D8BFF"
FUNDO_CHAPADO, BORDA = "#06122A", "#1B3F94"  # fundo e fio do ícone original
ESCALA = 0.90
SUBIR = 8  # a base grossa da casa pesa embaixo: subir um pouco centra o desenho a olho
CASA = ("M32.0 210.0L32.0 101.4Q32.0 95.4 37.2 92.4L122.8 43.0Q128.0 40.0 133.2 43.0L218.8 92.4Q224.0 95.4 224.0 101.4L224.0 131.0"
        "Q224.0 137.0 218.8 134.0L133.2 84.6Q128.0 81.6 122.8 84.6L73.2 113.2Q68.0 116.2 68.0 122.2L68.0 174.0Q68.0 180.0 74.0 180.0"
        "L218.0 180.0Q224.0 180.0 224.0 186.0L224.0 210.0Q224.0 216.0 218.0 216.0L38.0 216.0Q32.0 216.0 32.0 210.0Z")
PECA = ("M80.0 162.0L80.0 129.1Q80.0 123.1 85.2 120.1L122.8 98.4Q128.0 95.4 133.2 98.4L218.8 147.9Q224.0 150.9 224.0 156.9"
        "L224.0 186.4Q224.0 192.4 218.8 189.4L133.2 140.0Q128.0 137.0 122.8 140.0L121.2 140.9Q116.0 143.9 116.0 149.9L116.0 162.0"
        "Q116.0 168.0 110.0 168.0L86.0 168.0Q80.0 168.0 80.0 162.0Z")

# Luz de cima à esquerda: cada cor da casa ganha um degradê curto (claro → base) e uma sombra leve no quadro.
DEFS = f"""<defs>
<linearGradient id="azul" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5AA2FF"/><stop offset="1" stop-color="#2468E0"/></linearGradient>
<linearGradient id="azul_logo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3A86FF"/><stop offset="1" stop-color="#1257CF"/></linearGradient>
<linearGradient id="navy" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22385A"/><stop offset="1" stop-color="#0F1B2D"/></linearGradient>
<radialGradient id="fundo" cx="50%" cy="6%" r="100%"><stop offset="0" stop-color="#0B1C3A"/><stop offset=".6" stop-color="#06122A"/><stop offset="1" stop-color="#040B17"/></radialGradient>
<linearGradient id="branco" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#DCE7F8"/></linearGradient>
<filter id="sombra" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="7" flood-color="#000" flood-opacity=".38"/></filter>
<filter id="sombra_leve" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#0B1A33" flood-opacity=".22"/></filter>
</defs>"""


def desenho(casa, peca, sombra=""):
    filtro = f' filter="url(#{sombra})"' if sombra else ""
    return f'<g{filtro}><path fill="{casa}" d="{CASA}"/><path fill="{peca}" d="{PECA}"/></g>'


def em_quadro(corpo, fundo, borda=BORDA):
    # Quadro do ícone original do Contracto (5.x): degradê escuro com luz no alto e fio azul; a luz forte fica só na casa.
    t = 128 - 128 * ESCALA
    fio = f' stroke="{borda}" stroke-width="2"' if borda else ""
    return (f'<rect id="tile" x="1.5" y="1.5" width="253" height="253" rx="56" fill="{fundo}"{fio}/>'
            f'<g transform="translate({t:.1f} {t - SUBIR:.1f}) scale({ESCALA})">{corpo}</g>')


def svg(corpo, largura=256, altura=256, viewbox="0 0 256 256", defs=True):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{viewbox}" width="{largura}" height="{altura}">'
            f'{DEFS if defs else ""}{corpo}</svg>')


def horizontal(casa, peca, texto, sombra=""):
    # Símbolo 256 + nome em Segoe UI semibold espaçado, alinhado pela altura do x ao corpo da casa.
    nome = (f'<text x="292" y="168" font-family="Segoe UI Semibold, Segoe UI, Arial, sans-serif" font-weight="600" '
            f'font-size="96" letter-spacing="14" fill="{texto}">CONTRACTO</text>')
    return svg(desenho(casa, peca, sombra) + nome, 1120, 256, "0 0 1120 256")


VARIANTES = {
    # nome: (conteúdo, descrição)
    "icone_contracto": (svg(em_quadro(desenho("url(#azul)", "url(#branco)", "sombra_leve"), "url(#fundo)")), "ícone do app"),
    "variantes/icone_casa_branca": (svg(em_quadro(desenho("url(#branco)", "url(#azul)", "sombra_leve"), "url(#fundo)")), "ícone, casa branca"),
    "variantes/icone_chapado": (svg(em_quadro(desenho(AZUL_ICONE, "#FFFFFF"), FUNDO_CHAPADO), defs=False), "ícone chapado (16–32 px)"),
    "variantes/icone_pb": (svg(em_quadro(desenho("#FFFFFF", "#FFFFFF"), "#000000", None), defs=False), "ícone preto e branco"),
    "variantes/logo": (svg(desenho("url(#navy)", "url(#azul_logo)", "sombra_leve")), "logo, fundo claro"),
    "variantes/logo_negativa": (svg(desenho("url(#branco)", "url(#azul)", "sombra")), "logo, fundo escuro"),
    "variantes/logo_pb": (svg(desenho("#000000", "#000000"), defs=False), "logo preta"),
    "variantes/logo_pb_negativa": (svg(desenho("#FFFFFF", "#FFFFFF"), defs=False), "logo branca"),
    "variantes/logo_horizontal": (horizontal("url(#navy)", "url(#azul_logo)", NAVY, "sombra_leve"), "horizontal, fundo claro"),
    "variantes/logo_horizontal_negativa": (horizontal("url(#branco)", "url(#azul)", "#FFFFFF", "sombra"), "horizontal, fundo escuro"),
    "variantes/logo_horizontal_pb": (horizontal("#000000", "#000000", "#000000"), "horizontal preta"),
}
# Na PB a peça teria a cor da casa: a folga em volta dela é recortada da casa por máscara (fica transparente).
MASCARA = (f'<defs><mask id="folga" maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"><rect width="256" height="256" fill="#fff"/>'
           f'<path d="{PECA}" fill="#000" stroke="#000" stroke-width="12" stroke-linejoin="round"/></mask></defs>')


def desenho_pb(cor):
    return f'{MASCARA}<path fill="{cor}" mask="url(#folga)" d="{CASA}"/><path fill="{cor}" d="{PECA}"/>'


VARIANTES["variantes/icone_pb"] = (svg(em_quadro(desenho_pb("#FFFFFF"), "#000000", None), defs=False), "ícone preto e branco")
VARIANTES["variantes/logo_pb"] = (svg(desenho_pb("#000000"), defs=False), "logo preta")
VARIANTES["variantes/logo_pb_negativa"] = (svg(desenho_pb("#FFFFFF"), defs=False), "logo branca")
VARIANTES["variantes/logo_horizontal_pb"] = (horizontal("#000000", "#000000", "#000000").replace(desenho("#000000", "#000000"), desenho_pb("#000000")), "horizontal preta")


if __name__ == "__main__":
    VAR.mkdir(exist_ok=True)
    for nome, (conteudo, _) in VARIANTES.items():
        (PASTA / f"{nome}.svg").write_text(conteudo, encoding="utf-8")
    # Cabeçalho do app: o ícone inteiro (o quadro dá contraste nos temas claro e escuro).
    (PASTA / "logo_cabecalho.svg").write_text(VARIANTES["icone_contracto"][0], encoding="utf-8")
    fundos = {"negativa": "#142236", "pb_negativa": "#000000", "icone": "#F4F6F9"}
    celulas = "".join(
        f'<figure style="background:{next((c for k, c in fundos.items() if nome.endswith(k)), "#FFFFFF")}">'
        f'<img src="{nome}.svg" style="height:{"96px" if "horizontal" in nome else "150px"}"><figcaption>{desc}</figcaption></figure>'
        for nome, (_, desc) in VARIANTES.items())
    tamanhos = "".join(f'<img src="{n}.svg" width="{s}" height="{s}">' for n in ("icone_contracto", "variantes/icone_chapado") for s in (64, 32, 16))
    (PASTA / "_logo.html").write_text(f"""<!DOCTYPE html><html lang="pt-BR"><meta charset="utf-8"><title>Contracto · logo oficial</title>
<style>body{{margin:0;padding:28px;background:#E9EDF3;font-family:"Segoe UI",system-ui,sans-serif;color:{NAVY};width:1240px}}
h1{{font-size:20px;margin:0 0 4px}} p{{margin:0 0 18px;color:#506179;font-size:13px}}
.grade{{display:flex;flex-wrap:wrap;gap:14px}} figure{{margin:0;padding:18px;border-radius:14px;border:1px solid #D8E0EC;display:flex;flex-direction:column;align-items:center;gap:10px}}
figcaption{{font-size:12px;color:#7B8BA3}} .tam{{display:flex;gap:14px;align-items:flex-end;background:#fff;padding:18px;border-radius:14px;margin-top:14px;width:max-content}}</style>
<h1>Contracto · logo oficial (C3, casa azul)</h1><p>Navy {NAVY} · azul {AZUL} · azul do ícone {AZUL_ICONE} · luz de cima à esquerda, sombra suave sob a casa</p>
<div class="grade">{celulas}</div><div class="tam">{tamanhos}<small>com luz e sombra · chapado (64, 32, 16 px)</small></div></html>""", encoding="utf-8")
    print("ok")
