// Primeiro paint: aplica tema, paleta, cor e fundo salvos antes do corpo aparecer (a lógica completa fica em ui.js).
(function () {
  try {
    const r = document.documentElement, s = localStorage;
    const t = s.getItem("contracto-tema"), c = s.getItem("contracto-cor"), f = s.getItem("contracto-fundo");
    const escuro = t === "dark" || ((t === "sistema" || t === "system" || !t) && matchMedia("(prefers-color-scheme: dark)").matches);
    r.dataset.theme = escuro ? "dark" : "light";
    if (/^#[0-9A-Fa-f]{6}$/.test(c || "")) r.style.setProperty("--c-primary", c);
    r.dataset.fundo = f === "brilho" || f === "liso" ? f : "ondas";
    if (window.ContractoPaletas) window.ContractoPaletas.aplicar(s.getItem("contracto-paleta") || "", escuro);
  } catch (_) { /* sem armazenamento: segue o padrão */ }
})();
