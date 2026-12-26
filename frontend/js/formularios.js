/* Escolha do modo Simples: chips dos escolhidos na página e, num modal, busca, grupos por categoria (com "selecionar o grupo"), linhas compactas
 * e menu ⋯ por formulário (versão do modelo, arquivo do Explorer, padrão). Só desenha; a seleção fica na Etapa 1. */
(function () {
  "use strict";
  const ui = () => window.ContractoUI;
  const api = () => window.ContractoAPI;
  let busca = "";
  let perfis = [];
  let ctx = null; // {selecionados(), ocupado(), selecionar(ids), nome(p), recarregar()}

  const semAcento = s => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  function filtrar() {
    const termo = semAcento(busca.trim());
    document.querySelectorAll("#lista-formularios .forms-grupo").forEach(secao => {
      let algum = false;
      secao.querySelectorAll(".form-linha").forEach(linha => {
        linha.hidden = !!termo && !semAcento(linha.dataset.nome).includes(termo);
        algum = algum || !linha.hidden;
      });
      secao.hidden = !algum;
    });
  }

  function montar(lista, itensCatalogo, contexto) {
    ctx = contexto;
    perfis = itensCatalogo;
    document.getElementById("btn-escolher-formularios").textContent = "Escolher formulários (" + perfis.length + ")";
    const topo = document.createElement("div");
    topo.className = "field forms-topo";
    const campo = document.createElement("input");
    campo.type = "search"; campo.id = "busca-formularios"; campo.placeholder = "Buscar formulário…";
    campo.setAttribute("aria-label", "Buscar formulário");
    campo.value = busca;
    campo.addEventListener("input", () => { busca = campo.value; filtrar(); });
    const resumo = document.createElement("span");
    resumo.id = "resumo-formularios"; resumo.className = "hint"; resumo.setAttribute("aria-live", "polite");
    topo.append(campo, resumo);
    lista.append(topo);
    const grupos = new Map();
    perfis.forEach(p => {
      const g = p.category || "Meus modelos";
      if (!grupos.has(g)) grupos.set(g, []);
      grupos.get(g).push(p);
    });
    grupos.forEach((itens, nomeGrupo) => {
      const ids = itens.map(p => p.profile_id);
      const secao = document.createElement("section");
      secao.className = "forms-grupo";
      const cab = document.createElement("div");
      cab.className = "forms-grupo-cab";
      const h = document.createElement("h3");
      h.textContent = nomeGrupo;
      const todos = document.createElement("button");
      todos.type = "button"; todos.className = "btn btn-secondary btn-sm forms-grupo-todos";
      todos.dataset.ids = ids.join(" ");
      todos.setAttribute("aria-label", "Selecionar ou limpar o grupo " + nomeGrupo);
      todos.addEventListener("click", () => {
        if (ctx.ocupado()) return;
        const atuais = ctx.selecionados();
        ctx.selecionar(ids.every(id => atuais.includes(id)) ? atuais.filter(id => !ids.includes(id)) : [...new Set([...atuais, ...ids])]);
      });
      cab.append(h, todos);
      const grid = document.createElement("div");
      grid.className = "forms-grid";
      itens.forEach(p => grid.append(linha(p, lista)));
      secao.append(cab, grid);
      lista.append(secao);
    });
    filtrar();
    sincronizar(ctx.selecionados());
  }

  function linha(p, lista) {
    const item = document.createElement("div");
    item.className = "form-linha";
    item.dataset.nome = ctx.nome(p);
    const label = document.createElement("label");
    label.className = "form-card";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = p.profile_id;
    input.checked = ctx.selecionados().includes(p.profile_id);
    input.addEventListener("change", () => {
      if (ctx.ocupado()) { input.checked = !input.checked; return; }
      ctx.selecionar([...lista.querySelectorAll(".form-card input:checked")].map(el => el.value));
    });
    const corpo = document.createElement("span");
    corpo.className = "form-card-corpo";
    const nome = document.createElement("strong");
    nome.textContent = ctx.nome(p);
    const meta = document.createElement("span");
    meta.className = "hint";
    const t = p.template || {};
    const versao = (t.versions || []).find(v => v.id === t.version);
    meta.textContent = [p.max_participants > 1 ? "Até " + p.max_participants + " participantes" : "1 participante",
      t.file ? "Arquivo: " + t.file : (versao && t.versions.length > 1 ? versao.label : "")].filter(Boolean).join(" · ");
    corpo.append(nome, meta);
    label.append(input, corpo);
    item.append(label);
    if (p.template) item.append(menu(p));
    return item;
  }

  // Menu ⋯: trocar a versão, escolher outro arquivo no Explorer ou voltar ao padrão.
  function menu(p) {
    const t = p.template, versoes = t.versions || [], nome = ctx.nome(p);
    const det = document.createElement("details");
    det.className = "profile-menu form-menu";
    const sum = document.createElement("summary");
    sum.className = "btn btn-secondary btn-sm";
    sum.append(ui().icone("more"));
    sum.setAttribute("aria-label", "Opções do modelo " + nome);
    const box = document.createElement("div");
    box.className = "profile-menu-box";
    // Dentro do popup a lista rola e cortaria o menu: sem espaço abaixo, ele abre para cima.
    det.addEventListener("toggle", () => {
      box.classList.remove("acima");
      const area = det.closest("#modal-corpo");
      if (det.open && area && box.getBoundingClientRect().bottom > area.getBoundingClientRect().bottom) box.classList.add("acima");
    });
    const trocar = async (escolha, aviso) => {
      const r = await api().setTemplate(p.profile_id, escolha);
      if (r.status !== 200) { ui().toast(r.data?.message || "Não foi possível trocar o arquivo do formulário.", "error"); return; }
      ui().toast(aviso, "success");
      await ctx.recarregar();
    };
    const opcao = (texto, fn, atual, icone) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn btn-secondary btn-sm";
      b.textContent = texto;
      if (icone) b.prepend(ui().icone(icone));
      if (atual) b.setAttribute("aria-current", "true");
      b.addEventListener("click", () => { det.open = false; fn(); });
      box.append(b);
    };
    if (versoes.length > 1) {
      const titulo = document.createElement("span"); titulo.className = "menu-titulo"; titulo.textContent = "Versão do formulário";
      box.append(titulo);
      versoes.forEach(v => opcao(v.label, () => trocar({version: v.id}, nome + ": " + v.label + "."), !t.file && v.id === t.version));
      box.append(Object.assign(document.createElement("hr"), {className: "menu-divisoria"}));
    }
    opcao("Usar arquivo próprio…", async () => {
      const s = await api().selectTemplate();
      if (!s || s.cancelled) return;
      if (!s.selection_id) { ui().toast("Não foi possível usar este arquivo.", "error"); return; }
      await trocar({file_id: s.selection_id}, nome + " agora usa " + s.name + ".");
    }, false, "folder");
    const padrao = versoes[0]?.id || t.version;
    if (padrao && (t.file || t.version !== padrao))
      opcao("Restaurar padrão", () => trocar({version: padrao}, nome + " voltou ao arquivo padrão."), false, "restart");
    det.append(sum, box);
    return det;
  }

  function chips(selecionados) {
    const ul = document.getElementById("forms-chips");
    ul.replaceChildren(...perfis.filter(p => selecionados.includes(p.profile_id)).map(p => {
      const li = document.createElement("li");
      li.className = "forms-chip";
      const rotulo = document.createElement("span");
      rotulo.textContent = ctx.nome(p);
      const x = document.createElement("button");
      x.type = "button"; x.append(ui().icone("x"));
      x.setAttribute("aria-label", "Remover " + ctx.nome(p));
      x.addEventListener("click", () => {
        if (ctx.ocupado()) return;
        ctx.selecionar(ctx.selecionados().filter(id => id !== p.profile_id));
        document.getElementById("btn-escolher-formularios").focus();
      });
      li.append(rotulo, x);
      return li;
    }));
    const n = ul.children.length, $ = id => document.getElementById(id);
    $("forms-vazio").hidden = !!n; $("forms-resumo-texto").hidden = !n;
    $("forms-contagem").textContent = n || "";
    $("forms-titulo").textContent = n ? n + (n > 1 ? " formulários escolhidos" : " formulário escolhido") : "De quais formulários este atendimento precisa?";
    // Sem escolha, escolher é a próxima ação (impacto); depois vira secundário e a ação passa a ser preencher.
    $("btn-escolher-formularios").classList.toggle("btn-primary", !n); $("btn-escolher-formularios").classList.toggle("btn-secondary", !!n);
  }

  // Abre a lista completa (a mesma #forms-origem da página) no modal e a devolve ao card ao fechar.
  function abrir() {
    const origem = document.getElementById("forms-origem"), card = document.getElementById("card-selecao");
    ui().abrirModal("Escolher formulários", origem, [{texto: "Fechar", primario: true}], () => { card.append(origem); window.ContractoLeitura?.retomar(); });
    document.getElementById("busca-formularios")?.focus();
  }
  document.getElementById("btn-escolher-formularios").addEventListener("click", abrir);

  function sincronizar(selecionados) {
    chips(selecionados);
    const resumo = document.getElementById("resumo-formularios");
    if (resumo) resumo.textContent = selecionados.length ? selecionados.length + (selecionados.length > 1 ? " selecionados" : " selecionado") : "";
    document.querySelectorAll("#lista-formularios .forms-grupo-todos").forEach(b => {
      b.textContent = b.dataset.ids.split(" ").every(id => selecionados.includes(id)) ? "Limpar grupo" : "Selecionar grupo";
    });
  }

  // O <details> nativo não fecha ao clicar fora nem com Esc.
  const fechar = alvo => document.querySelectorAll(".form-menu[open]").forEach(m => { if (!alvo || !m.contains(alvo)) m.open = false; });
  document.addEventListener("click", e => fechar(e.target));
  document.addEventListener("keydown", e => { if (e.key === "Escape") fechar(null); });

  // Teclado nos menus ⋯ (formulários e perfis): setas e Home/End percorrem; Esc fecha só o menu e devolve o foco.
  document.addEventListener("keydown", e => {
    const det = e.target.closest?.(".form-menu");
    if (!det) return;
    if (e.key === "Escape" && det.open) { e.preventDefault(); e.stopPropagation(); det.open = false; det.querySelector("summary").focus(); return; }
    const itens = [...det.querySelectorAll(".profile-menu-box button:not(:disabled)")], n = itens.length, i = itens.indexOf(e.target);
    if (!n || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault(); det.open = true;
    itens[e.key === "Home" ? 0 : e.key === "End" ? n - 1 : i < 0 ? (e.key === "ArrowUp" ? n - 1 : 0) : (i + (e.key === "ArrowDown" ? 1 : n - 1)) % n].focus();
  }, true);
  document.addEventListener("focusout", e => { const det = e.target.closest?.(".form-menu[open]"); if (det && !det.contains(e.relatedTarget)) det.open = false; });

  // Lista de formulários: ↑/↓/Home/End entre as caixas, "/" vai à busca, ↓ na busca desce à lista e ↑ na primeira caixa sobe.
  document.addEventListener("keydown", e => {
    const busca = document.getElementById("busca-formularios");
    if (!busca?.checkVisibility()) return;
    if (e.key === "/" && !e.target.closest("input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable=true]")) { e.preventDefault(); busca.focus(); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) || e.altKey) return;
    const caixas = [...document.querySelectorAll("#lista-formularios .form-card input")].filter(c => !c.disabled && c.checkVisibility()), i = caixas.indexOf(e.target);
    if (e.target === busca && e.key === "ArrowDown" && caixas.length) { e.preventDefault(); caixas[0].focus(); return; }
    if (i < 0) return;
    e.preventDefault();
    if (e.key === "ArrowUp" && i === 0) busca.focus();
    else caixas[e.key === "Home" ? 0 : e.key === "End" ? caixas.length - 1 : Math.min(caixas.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))].focus();
  });

  window.ContractoFormularios = {montar, sincronizar};
})();
