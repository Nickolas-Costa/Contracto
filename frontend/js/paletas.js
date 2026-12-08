/* Paletas 60/30/10: fundo (60), marca e texto (30), impacto (10, só a próxima ação).
 * No tema claro a cor clara é o fundo; no escuro elas trocam. Carregado no <head> (primeiro desenho) e usado pelo ui.js. */
(function () {
  "use strict";
  // [id, nome, clara, escura, impacto]; origem e usos em docs/adr/0041 e no portfólio do autor.
  const PALETAS = [
    ["classico", "Contracto Clássico", "#F4F6F9", "#14304F", "#F2B33D"],
    ["fachada", "Fachada", "#F4F8FB", "#1E4E8C", "#F28A1E"],
    ["marinho", "Marinho e Ouro", "#F4F1EA", "#172D4D", "#B58A45"],
    ["petroleo", "Areia e Petróleo", "#EFE9DF", "#0F3B3F", "#E0A526"],
    ["meia-noite", "Meia-Noite e Coral", "#CFE8E1", "#002941", "#FD6E6E"],
    ["artico", "Névoa Ártica", "#EEF2F5", "#1B2A3A", "#2EC4B6"],
    ["calcario", "Calcário e Cobre", "#F2EFE9", "#2A2D32", "#B8643A"],
    ["incandescente", "Grafite e Laranja", "#D9DCE1", "#121417", "#FF5A1F"],
    ["medalha", "Ônix e Dourado", "#F2F1EC", "#0E0E0E", "#C9A45C"],
    ["vinho", "Vinho e Linho", "#F1ECE4", "#4A1525", "#D9A441"],
    ["berinjela", "Berinjela e Papaia", "#F3EEE6", "#3A1E3F", "#FF6420"],
    ["uva", "Uva e Gema", "#D9CCFF", "#2B0F54", "#FFC300"],
    ["ganache", "Ganache e Kelly", "#EFE7D8", "#3B251D", "#1FD15A"],
    ["oliva", "Oliva e Tijolo", "#F5E8D9", "#3F5228", "#D8492E"],
    ["floresta", "Floresta e Coral", "#CFDCC8", "#1F3D2E", "#FF5E3A"],
    ["musgo", "Musgo e Fúcsia", "#D8C6A6", "#1E2119", "#FF2D8F"],
    ["esmeralda", "Esmeralda e Volt", "#CDB9FF", "#06392C", "#E6FF3A"],
    ["girassol", "Céu e Girassol", "#CFE6F5", "#7A1F12", "#FFD23F"]
  ];

  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const hex = c => "#" + c.map(v => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();
  const misturar = (a, b, pa) => hex(rgb(a).map((v, i) => v * pa + rgb(b)[i] * (1 - pa)));
  function luz(h) {
    const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contraste(a, b) { const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }
  // Empurra `cor` para longe de `fundo` (clareia ou escurece) até atingir `minimo`.
  function legivel(cor, fundo, minimo) {
    const alvo = luz(fundo) > 0.18 ? "#000000" : "#FFFFFF";
    let c = cor;
    for (let p = 0.95; contraste(c, fundo) < minimo && p > 0; p -= 0.05) c = misturar(cor, alvo, p);
    return c;
  }

  // Variáveis que só existem com paleta; removidas ao voltar para "Personalizada".
  const VARS = ["--c-bg", "--c-surface", "--c-surface-variant", "--c-border", "--c-control-border", "--c-text", "--c-text-secondary",
    "--c-primary", "--c-on-primary", "--c-primary-hover", "--c-primary-light", "--c-primary-text", "--c-info", "--c-focus",
    "--c-glass-bg", "--c-glass-border", "--c-impacto", "--c-on-impacto", "--c-impacto-marca"];

  function tokens(p, escuro) {
    const [, , clara, escura, imp] = p;
    const fundo = escuro ? escura : clara, marca = escuro ? clara : escura;
    const sup = escuro ? misturar(clara, escura, 0.07) : misturar(clara, "#FFFFFF", 0.45);
    const onImp = contraste(imp, "#111111") >= contraste(imp, "#FFFFFF") ? "#111111" : "#FFFFFF";
    const impacto = legivel(imp, onImp, 4.5);
    return {
      "--c-bg": fundo, "--c-surface": sup, "--c-surface-variant": misturar(marca, fundo, escuro ? 0.12 : 0.06),
      "--c-border": misturar(marca, fundo, escuro ? 0.22 : 0.16), "--c-control-border": legivel(misturar(marca, fundo, 0.5), sup, 3),
      "--c-text": marca, "--c-text-secondary": legivel(misturar(marca, fundo, 0.72), sup, 4.5),
      "--c-primary": marca, "--c-on-primary": fundo, "--c-primary-hover": misturar(marca, escuro ? "#FFFFFF" : fundo, 0.85),
      "--c-primary-light": misturar(marca, fundo, escuro ? 0.16 : 0.1), "--c-primary-text": marca, "--c-info": marca,
      "--c-glass-bg": `color-mix(in srgb, ${sup} 88%, transparent)`, "--c-glass-border": `color-mix(in srgb, ${misturar(marca, fundo, 0.2)} 65%, transparent)`,
      // Impacto em marca fina (progresso, caixa marcada) precisa se destacar do fundo; senão vai a cor da marca.
      "--c-impacto": impacto, "--c-on-impacto": onImp, "--c-impacto-marca": contraste(imp, sup) >= 3 ? imp : marca,
      "--c-focus": contraste(imp, sup) >= 3 ? imp : marca
    };
  }

  // Aplica a paleta `id` no tema dado; id vazio/desconhecido remove a paleta e devolve false.
  function aplicar(id, escuro) {
    const raiz = document.documentElement, p = PALETAS.find(x => x[0] === id);
    if (!p) {
      if (raiz.dataset.paleta) { VARS.forEach(v => raiz.style.removeProperty(v)); delete raiz.dataset.paleta; }
      return false;
    }
    raiz.dataset.paleta = id;
    Object.entries(tokens(p, escuro)).forEach(([k, v]) => raiz.style.setProperty(k, v));
    return true;
  }

  window.ContractoPaletas = {lista: PALETAS.map(([id, nome, clara, escura, impacto]) => ({id, nome, clara, escura, impacto})),
    aplicar, contraste, legivel, tokens: (id, escuro) => tokens(PALETAS.find(x => x[0] === id), escuro)};
})();
