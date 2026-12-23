/* Calendário da data de assinatura: abre colado ao campo (abaixo, ou acima se não couber), sem cobrir a tela.
 * `aoEscolher(valor)` recebe DD/MM/AAAA. */
(function () {
  "use strict";
  const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  const ico = (id, cls = "") => `<svg class="ico ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const texto = d => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  let aberto = null;

  function fechar(devolverFoco) {
    if (!aberto) return;
    const {pop, ancora, aoFora} = aberto;
    document.removeEventListener("pointerdown", aoFora, true);
    window.removeEventListener("resize", aberto.aoRedimensionar);
    pop.remove();
    aberto = null;
    if (devolverFoco) ancora.focus();
  }

  function abrir(input, aoEscolher, botao) {
    fechar(false);
    const hoje = new Date();
    const [d, m, a] = (input.value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/) || []).slice(1).map(Number);
    const escolhido = a ? new Date(a, m - 1, d) : null;
    const base = escolhido && !isNaN(escolhido) ? escolhido : hoje;
    let ano = base.getFullYear(), mes = base.getMonth();
    const ancora = botao || input;

    const pop = document.createElement("div");
    pop.className = "calendario-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "Escolher data");
    pop.innerHTML = `
      <div class="calendario-header">
        <button type="button" class="cal-btn" data-acao="prev" aria-label="Mês anterior">${ico("i-chevron")}</button>
        <strong class="cal-mes-ano" aria-live="polite"></strong>
        <button type="button" class="cal-btn" data-acao="next" aria-label="Próximo mês">${ico("i-chevron", "ico-espelho")}</button>
      </div>
      <div class="cal-dias-semana" aria-hidden="true">${SEMANA.map(s => `<span>${s}</span>`).join("")}</div>
      <div class="cal-grid"></div>
      <div class="cal-rodape"><button type="button" class="btn btn-secondary cal-hoje" data-acao="hoje">Hoje</button></div>`;
    document.body.append(pop);

    function desenhar() {
      pop.querySelector(".cal-mes-ano").textContent = `${MESES[mes]} ${ano}`;
      const grade = pop.querySelector(".cal-grid");
      grade.replaceChildren(...Array.from({length: new Date(ano, mes, 1).getDay()}, () => document.createElement("span")));
      for (let dia = 1; dia <= new Date(ano, mes + 1, 0).getDate(); dia++) {
        const b = document.createElement("button");
        const data = new Date(ano, mes, dia);
        b.type = "button"; b.className = "cal-dia"; b.textContent = dia; b.dataset.data = texto(data);
        b.setAttribute("aria-label", `${dia} de ${MESES[mes]} de ${ano}`);
        if (texto(data) === texto(hoje)) { b.classList.add("hoje"); b.setAttribute("aria-current", "date"); }
        if (escolhido && texto(data) === texto(escolhido)) { b.classList.add("escolhido"); b.setAttribute("aria-pressed", "true"); }
        grade.append(b);
      }
    }

    function posicionar() {
      const r = (input.closest(".date-picker-wrapper") || input).getBoundingClientRect();
      const altura = pop.offsetHeight, largura = pop.offsetWidth;
      const cabeAbaixo = r.bottom + 8 + altura <= window.innerHeight || r.top < altura + 8;
      pop.classList.toggle("acima", !cabeAbaixo);
      pop.style.top = `${window.scrollY + (cabeAbaixo ? r.bottom + 6 : r.top - altura - 6)}px`;
      pop.style.left = `${window.scrollX + Math.max(8, Math.min(r.right - largura, window.innerWidth - largura - 8))}px`;
    }

    function escolher(valor) {
      input.value = valor;
      aoEscolher(valor);
      fechar(true);
    }

    pop.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.acao === "prev" || b.dataset.acao === "next") {
        mes += b.dataset.acao === "next" ? 1 : -1;
        if (mes < 0) { mes = 11; ano--; } else if (mes > 11) { mes = 0; ano++; }
        desenhar();
      } else if (b.dataset.acao === "hoje") escolher(texto(hoje));
      else if (b.dataset.data) escolher(b.dataset.data);
    });
    pop.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); fechar(true); } });
    const aoFora = e => { if (!pop.contains(e.target) && !ancora.contains(e.target)) fechar(false); };
    document.addEventListener("pointerdown", aoFora, true);
    aberto = {pop, ancora, aoFora, aoRedimensionar: posicionar};
    window.addEventListener("resize", posicionar);

    desenhar();
    posicionar();
    (pop.querySelector(".cal-dia.escolhido") || pop.querySelector(".cal-dia.hoje") || pop.querySelector(".cal-dia")).focus();
  }

  window.ContractoCalendario = {abrir, fechar};
})();
