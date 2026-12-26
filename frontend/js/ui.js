/* Toasts, modal e navegação entre telas/etapas. */
(function () {
  "use strict";

  const ICONES = { success: "check", info: "marca-info", warning: "marca-alerta", error: "x" };
  // Fase 1 (DESIGN.md §7): temporário some em 6s com pausa sob hover/foco;
  // erro que exige correção permanece no contexto (duration 0 = persistente).
  // Máximo 3 visíveis: o mais antigo temporário é dispensado.
  function toast(message, type, duration) {
    type = type || "success";
    const caixa = document.getElementById("toasts");
    caixa.querySelectorAll(".toast").forEach(el => {
      if (caixa.children.length > 2 && !el.dataset.persistente) el.remove();
    });
    const el = document.createElement("div");
    el.className = "toast " + type;
    const ins = document.createElement("span");
    ins.className = "insignia";
    ins.append(icone(ICONES[type] || ICONES.info));
    const txt = document.createElement("span");
    txt.textContent = message;
    el.append(ins, txt);
    caixa.append(el);
    // duration 0 = persistente (dispensa com Escape); padrão 6s.
    const ms = duration === undefined ? 6000 : duration;
    let timer = null, restante = ms, inicio = 0;
    const remover = () => { if (timer) clearTimeout(timer); timer = null; el.remove(); };
    const pausar = () => { if (!timer) return; clearTimeout(timer); timer = null; restante -= Date.now() - inicio; };
    const retomar = () => {
      if (ms === 0 || timer || restante <= 0) return;
      inicio = Date.now();
      timer = setTimeout(remover, restante);
    };
    if (ms === 0) {
      el.dataset.persistente = "1";
    } else {
      retomar();
      el.addEventListener("mouseenter", pausar);
      el.addEventListener("mouseleave", retomar);
      el.addEventListener("focusin", pausar);
      el.addEventListener("focusout", retomar);
    }
    el.tabIndex = 0;
    el.addEventListener("keydown", (ev) => {
      // Se há modal aberto, o Escape pertence a ele (elemento mais interno);
      // não dispensa o toast atrás do overlay.
      if (ev.key === "Escape" && !document.getElementById("overlay").hidden) return;
      if (ev.key === "Escape") remover();
    });
    return el;
  }

  let ultimoFoco = null;
  let aoFechar = null;
  let bloqueado = false; // modal de progresso: sem X, Esc nem clique fora
  let progressoAtual = null;

  function abrirModal(titulo, corpoHTML, botoes, cleanup) {
    if (!document.getElementById("overlay").hidden) fecharModal();
    ultimoFoco = document.activeElement;
    aoFechar = cleanup || null;
    const overlay = document.getElementById("overlay");
    const tituloEl = document.getElementById("modal-titulo");
    tituloEl.textContent = titulo;
    if (!tituloEl.parentElement.classList.contains("modal-titulo-faixa")) {
      const faixa = document.createElement("div");
      faixa.className = "modal-titulo-faixa";
      tituloEl.replaceWith(faixa);
      faixa.append(tituloEl);
      const fechar = document.createElement("button");
      fechar.type = "button";
      fechar.className = "modal-fechar";
      fechar.innerHTML = '<svg class="ico" width="18" height="18" aria-hidden="true"><use href="#i-x"/></svg>';
      fechar.setAttribute("aria-label", "Fechar diálogo");
      fechar.addEventListener("click", fecharModal);
      faixa.append(fechar);
    }
    const corpo = document.getElementById("modal-corpo");
    corpo.innerHTML = "";
    if (typeof corpoHTML === "string") {
      const p = document.createElement("p");
      p.textContent = corpoHTML;
      corpo.append(p);
    } else if (corpoHTML) {
      corpo.append(corpoHTML);
    }
    const acoes = document.getElementById("modal-acoes");
    acoes.innerHTML = "";
    (botoes || [{ texto: "Entendi", primario: true }]).forEach((b) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = b.texto;
      btn.className = "btn " + (b.perigo ? "btn-secondary btn-danger" : b.primario ? "btn-primary" : "btn-secondary");
      if (b.icone) btn.prepend(icone(b.icone));
      // `manter`: ação que não encerra o diálogo (ex.: Expandir/Reduzir do visualizador).
      btn.addEventListener("click", () => { if (!b.manter) fecharModal(); if (b.aoClicar) b.aoClicar(btn); });
      acoes.append(btn);
    });
    overlay.hidden = false;
    document.getElementById("app").inert = true;
    // Convenção (DESIGN.md §7): o foco inicial vai ao primeiro botão, que
    // deve ser a opção segura — confirmações destrutivas listam "Cancelar" /
    // "Voltar" antes da ação irreversível. Modais nunca empilham: abrir um
    // novo fecha o anterior (linha acima).
    const primeiro = acoes.querySelector("button");
    if (primeiro) primeiro.focus();
  }

  // Alterna o visualizador entre normal e expandido; o botão passa a oferecer o inverso.
  function alternarExpansao(btn) {
    const expandido = document.querySelector(".modal")?.classList.toggle("modal-viewer-expandido");
    if (btn) btn.textContent = expandido ? "Reduzir" : "Expandir";
  }

  function fecharModal() {
    document.getElementById("overlay").hidden = true;
    document.getElementById("app").inert = false;
    document.getElementById("modal-corpo").replaceChildren();
    document.querySelector(".modal")?.classList.remove("modal-viewer", "modal-viewer-expandido", "modal-leitura", "modal-progresso");
    if (aoFechar) { aoFechar(); aoFechar = null; }
    if (ultimoFoco?.isConnected && ultimoFoco.checkVisibility()) ultimoFoco.focus();
    else focarTela();
    ultimoFoco = null;
  }
  // Foco que ficou numa tela escondida (ou no diálogo fechado) vai para o título da tela visível (TEC-06).
  function focarTela() {
    const titulo = document.querySelector('#telas > section:not([hidden]) h1') || document.getElementById("telas");
    titulo.tabIndex = -1;
    titulo.focus({ preventScroll: true });
  }

  // Texto do tempo restante mostrado ao lado da porcentagem; `seg` é a estimativa em segundos (> 0).
  // Arredonda para não "tremer" a cada consulta (2 s).
  function tempoRestante(seg) {
    if (seg < 10) return "Quase pronto";
    if (seg < 60) return "Cerca de " + Math.round(seg / 5) * 5 + " s restantes";
    const min = Math.round(seg / 60);
    return "Cerca de " + min + (min === 1 ? " minuto restante" : " minutos restantes");
  }

  // Modal de carregamento (giratório + barra): só some por `fechar()` de quem o abriu. `aoCancelar` opcional
  // mostra o botão Cancelar. `atualizar(mensagem, detalhe, pct)`: pct numérico = barra medida; omitido = faixa deslizante.
  function abrirProgresso(titulo, opcoes) {
    const corpo = document.createElement("div");
    corpo.className = "progresso-modal";
    const roda = document.createElement("div");
    roda.className = "splash-roda";
    roda.setAttribute("aria-hidden", "true");
    const msg = document.createElement("strong");
    msg.setAttribute("role", "status");
    const det = document.createElement("p");
    det.className = "hint";
    const barra = document.createElement("div");
    barra.className = "progresso indeterminado";
    const preenchimento = document.createElement("div");
    barra.append(preenchimento);
    barra.setAttribute("role", "progressbar");
    const rotulo = document.createElement("div");
    rotulo.className = "progresso-rotulo";
    rotulo.hidden = true;
    const pctEl = document.createElement("strong");
    const etaEl = document.createElement("span");
    rotulo.append(pctEl, etaEl);
    let inicioMedido = null;
    corpo.append(roda, msg, det, barra, rotulo);
    const aoCancelar = opcoes && opcoes.aoCancelar;
    abrirModal(titulo, corpo, aoCancelar ? [{ texto: "Cancelar", manter: true, aoClicar: (b) => { b.disabled = true; aoCancelar(); } }] : [],
      () => { bloqueado = false; progressoAtual = null; });
    bloqueado = true;
    document.querySelector(".modal")?.classList.add("modal-progresso");
    const dono = {};
    progressoAtual = dono;
    return {
      atualizar(mensagem, detalhe, pct) {
        msg.textContent = mensagem || "";
        det.textContent = detalhe || "";
        const medido = typeof pct === "number";
        barra.classList.toggle("indeterminado", !medido);
        roda.hidden = rotulo.hidden = !medido;
        if (!medido) { preenchimento.style.width = ""; barra.removeAttribute("aria-valuenow"); return; }
        const p = Math.max(0, Math.min(100, Math.round(pct)));
        preenchimento.style.width = p + "%";
        barra.setAttribute("aria-valuenow", p);
        pctEl.textContent = p + "%";
        // Estimativa linear: o tempo gasto desde a primeira medição, projetado sobre o que falta.
        inicioMedido ??= Date.now();
        const gasto = (Date.now() - inicioMedido) / 1000;
        etaEl.textContent = p > 0 && p < 100 && gasto >= 2 ? tempoRestante(gasto * (100 - p) / p) : "Calculando tempo restante…";
      },
      fechar() { if (progressoAtual === dono) fecharModal(); }
    };
  }

  let inicioNoFundo = false;
  document.getElementById("overlay").addEventListener("pointerdown", (ev) => { inicioNoFundo = ev.target.id === "overlay"; });
  document.getElementById("overlay").addEventListener("click", (ev) => {
    if (ev.target.id === "overlay" && inicioNoFundo && !bloqueado) fecharModal();
  });
  document.addEventListener("keydown", (ev) => {
    const overlay = document.getElementById("overlay");
    if (overlay.hidden) return;
    if (ev.key === "Escape") { ev.preventDefault(); if (!bloqueado) fecharModal(); }
    if (ev.key === "Tab") {
      const focusable = [...overlay.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), iframe, [tabindex="0"]')].filter(el => !el.hidden);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (ev.shiftKey && (document.activeElement === first || !overlay.contains(document.activeElement))) { ev.preventDefault(); last?.focus(); }
      else if (!ev.shiftKey && (document.activeElement === last || !overlay.contains(document.activeElement))) { ev.preventDefault(); first?.focus(); }
    }
  });

  function etapaLiberada(n) {
    if (n <= 1) return true;
    if (n === 2) return !!(window.ContractoEtapa1 && window.ContractoEtapa1.composto());
    if (n >= 3) return !!(window.ContractoEtapa1 && window.ContractoEtapa1.composto()) && !!(window.ContractoEtapa2 && window.ContractoEtapa2.temBase());
    return true;
  }
  function etapaAtiva(nome) {
    return nome === "inicio" ? 1 : nome === "conferir" ? 2 : nome === "etapa2" ? 3 : 0;
  }
  function sincronizarStepper() {
    document.querySelectorAll("#stepper [data-etapa]").forEach(b => {
      const n = Number(b.dataset.etapa);
      const locked = !etapaLiberada(n);
      b.disabled = locked;
      b.title = locked ? "Conclua a etapa anterior para avançar" : "";
    });
    marcarProgresso(etapaAtual);
  }
  // Etapas anteriores à atual ganham check e o trilho entre elas se preenche.
  let etapaAtual = 1;
  function marcarProgresso(etapa) {
    etapaAtual = etapa || etapaAtual;
    document.querySelectorAll("#stepper [data-etapa]").forEach(b => b.classList.toggle("feito", Number(b.dataset.etapa) < etapaAtual));
    document.querySelectorAll("#stepper .step-divider").forEach((d, i) => d.classList.toggle("feito", i + 1 < etapaAtual));
  }
  function mostrarTela(nome) {
    if (!["inicio", "conferir", "etapa2", "perfis", "recentes", "config", "conversao"].includes(nome)) return;
    const antes = document.activeElement;
    document.querySelector(".toolbar")?.classList.toggle("fora-dos-documentos", !["inicio", "conferir", "etapa2", "conversao"].includes(nome));
    document.getElementById("stepper").hidden = !["inicio", "conferir", "etapa2"].includes(nome);
    ["inicio", "conferir", "etapa2", "perfis", "recentes", "config", "conversao"].forEach((t) => {
      const el = document.getElementById("tela-" + t);
      if (el) el.hidden = t !== nome;
    });
    document.querySelectorAll("[data-tela]").forEach((b) => {
      if (b.dataset.tela === nome || (["conferir", "etapa2", "conversao"].includes(nome) && b.dataset.tela === "inicio")) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    const etapa = etapaAtiva(nome);
    if (etapa) marcarProgresso(etapa);
    document.querySelectorAll("#stepper [data-etapa]").forEach(b => {
      if (etapa && Number(b.dataset.etapa) === etapa) b.setAttribute("aria-current", "step");
      else b.removeAttribute("aria-current");
    });
    if (nome === "perfis" && window.ContractoEtapa1?.carregarTelaPerfis) {
      window.ContractoEtapa1.carregarTelaPerfis();
    }
    if (nome === "recentes") window.ContractoRecentes?.carregar();
    if (nome === "inicio" || nome === "config" || nome === "conversao" || nome === "conferir") {
      window.ContractoEtapa2?.atualizar();
    }
    if (nome === "config") {
      cfgCarregarRascunho();
    }
    window.scrollTo(0, 0);
    if (antes && antes !== document.body && !antes.checkVisibility()) focarTela();
  }

  function irEtapa(n) {
    if (n === 1) { mostrarTela("inicio"); return; }
    if (!etapaLiberada(n)) {
      if (n === 2) toast("Preencha o formulário e selecione modelos compatíveis antes de conferir.", "warning");
      else toast("Gere os documentos primeiro para poder concluir o trabalho.", "warning");
      mostrarTela("inicio");
      return;
    }
    if (n === 2) {
      if (window.ContractoEtapa1 && window.ContractoEtapa1.conferir) {
        window.ContractoEtapa1.conferir();
      } else {
        mostrarTela("conferir");
      }
      return;
    }
    if (n === 3) {
      if (window.ContractoEtapa1 && !window.ContractoEtapa1.composto()) {
        toast("Preencha o formulário e confira os dados antes de avançar.", "warning");
        mostrarTela("inicio");
        return;
      }
      mostrarTela("etapa2");
      const avancado = window.ContractoEtapa1 && window.ContractoEtapa1.modo() !== "simples";
      const alvo = avancado ? document.getElementById("btn-finalizar") : null;
      if (alvo && !alvo.hidden && !alvo.disabled) {
        alvo.focus({ preventScroll: true });
        alvo.scrollIntoView({ block: "nearest" });
      } else {
        document.getElementById("tela-etapa2")?.scrollIntoView({ block: "start" });
      }
      return;
    }
  }

  document.querySelectorAll("[data-tela]").forEach((b) => {
    // Conversão é um modo de Documentos: voltar à aba reabre o modo que estava ativo.
    b.addEventListener("click", () => mostrarTela(b.dataset.tela === "inicio" && document.getElementById("modo-conversao")?.getAttribute("aria-current") ? "conversao" : b.dataset.tela));
  });
  document.querySelectorAll("#stepper [data-etapa]").forEach((b) => {
    b.addEventListener("click", () => irEtapa(Number(b.dataset.etapa)));
  });

  document.addEventListener("DOMContentLoaded", sincronizarStepper);

  // O guia de ajuda mora em ajuda.js (para ser refeito sem mexer aqui).
  function ajudaModal() { window.ContractoAjuda?.abrir(); }
  // Recarregar a página é o único jeito de garantir que nada do trabalho anterior sobra na memória.
  let recomecando = false;
  function comecarDoZero() {
    if (window.ContractoEtapa2?.ocupado?.()) return;
    abrirModal(
      "Começar do zero",
      "Os campos preenchidos e a lista deste trabalho serão apagados. Os arquivos já salvos na pasta não são afetados.",
      [
        // DESIGN.md §7: a opção segura vem primeiro e recebe o foco.
        { texto: "Cancelar" },
        { texto: "Apagar e recomeçar", perigo: true, aoClicar: () => {
          try { localStorage.removeItem("contracto-local-assinatura"); } catch (_) {}
          recomecando = true;
          window.location.reload();
        } }
      ]
    );
  }

  document.querySelectorAll(".btn-zerar").forEach(b => b.addEventListener("click", comecarDoZero));
  // Recarregar a página (F5, menu Atualizar) perde o que foi digitado; "Começar do zero" já confirmou e passa direto.
  window.addEventListener("beforeunload", (ev) => { if (!recomecando && window.ContractoEtapa1?.naoGerado?.()) { ev.preventDefault(); ev.returnValue = ""; } });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "F1" && document.getElementById("overlay").hidden) { ev.preventDefault(); ajudaModal(); }
  });
  // Alt+←/→ trocam a página do formulário; Ctrl+Enter avança (confere na etapa 1, gera na Conferência) quando o botão está liberado.
  document.addEventListener("keydown", (ev) => {
    if (!document.getElementById("overlay").hidden || ev.repeat) return;
    const id = ev.altKey && ev.key === "ArrowLeft" ? "btn-pagina-anterior" : ev.altKey && ev.key === "ArrowRight" ? "btn-pagina-proxima"
      : ev.ctrlKey && ev.key === "Enter" ? (document.getElementById("tela-conferir").hidden ? "btn-gerar" : "btn-conferir-confirmar") : "";
    const botao = id && document.getElementById(id);
    if (!botao || botao.disabled || botao.closest("[hidden]")) return;
    ev.preventDefault();
    botao.click();
  });
  async function boasVindasSePreciso() {
    try {
      const r = await window.ContractoAPI.getSettings();
      if (r.status === 200 && r.data && r.data.primeira_execucao) {
        // Guia primeiro; ao terminar, pergunta a cidade padrão e o município do ITBI (sem cidade de fábrica).
        window.ContractoAjuda?.abrir(() => window.ContractoMunicipios?.configuracaoInicial(r.data));
      }
    } catch (_) { /* sem ponte: não bloqueia o arranque */ }
  }
  const btnAjuda = document.getElementById("btn-ajuda-topo");
  if (btnAjuda && !btnAjuda.dataset.ligado) {
    btnAjuda.dataset.ligado = "1";
    btnAjuda.addEventListener("click", ajudaModal);
  }
  document.addEventListener("DOMContentLoaded", () => { setTimeout(boasVindasSePreciso, 800); });

  let corAtual = "#1E6FB3", paletaAtual = "";

  function aplicarTema(nome) {
    document.documentElement.dataset.theme = nome === "dark" ? "dark" : "light";
    // As variáveis derivadas (--c-primary-light/-hover) dependem do tema;
    // recomputa quando o tema muda (manual ou pelo sistema).
    aplicarPaleta(paletaAtual);
  }

  // Paleta (ADR 0041) vence a cor livre; "" volta para a cor de destaque ("Personalizada").
  function aplicarPaleta(id) {
    paletaAtual = id || "";
    const escuro = document.documentElement.dataset.theme === "dark";
    if (!window.ContractoPaletas?.aplicar(paletaAtual, escuro)) { paletaAtual = ""; aplicarCor(corAtual); }
    try { localStorage.setItem("contracto-paleta", paletaAtual); } catch (_) {}
  }

  function aplicarCor(cor) {
    corAtual = cor;
    if (paletaAtual) return;
    document.documentElement.style.setProperty("--c-primary", cor);
    const r = parseInt(cor.slice(1, 3), 16), g = parseInt(cor.slice(3, 5), 16), b = parseInt(cor.slice(5, 7), 16);
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const onPrimary = luminance > 0.5 ? "#172435" : "#FFFFFF";
    // Base do mix do fundo claro depende do TEMA: no claro usa branco, senão
    // destaques escuros geravam azul-escuro sobre azul-escuro (badges/pills).
    const lightBase = document.documentElement.dataset.theme === "dark" ? "#0F1419" : "#FFFFFF";
    const light = `color-mix(in srgb, ${cor} 15%, ${lightBase})`;
    const hover = `color-mix(in srgb, ${cor} 85%, ${luminance > 0.5 ? "#FFFFFF" : "#0F1419"})`;
    document.documentElement.style.setProperty("--c-on-primary", onPrimary);
    document.documentElement.style.setProperty("--c-primary-light", light);
    document.documentElement.style.setProperty("--c-primary-hover", hover);
    // Cor como texto (selos, links, nomes): no escuro, destaques escuros sumiam no fundo.
    const P = window.ContractoPaletas, escuro = document.documentElement.dataset.theme === "dark";
    const texto = P ? P.legivel(cor, escuro ? "#182537" : "#FFFFFF", 4.5) : cor;
    [["--c-primary-text", texto], ["--c-impacto", cor], ["--c-on-impacto", onPrimary], ["--c-impacto-marca", texto]]
      .forEach(([k, v]) => document.documentElement.style.setProperty(k, v));
    document.body.style.backgroundImage = "none";
  }

  function normalizarFundo(v) { return v === "brilho" || v === "liso" ? v : "ondas"; }

  // Fundo vem de data-fundo no <html> (CSS decide o que aparece); guarda no cache do primeiro paint.
  function aplicarFundo(v) {
    const fundo = normalizarFundo(v);
    document.documentElement.dataset.fundo = fundo;
    try { localStorage.setItem("contracto-fundo", fundo); } catch (_) {}
    return fundo;
  }

  // O "change" faz o segmentar() refletir o valor nos botões.
  function cfgDefinirFundo(v) {
    const s = document.getElementById("cfg-fundo");
    if (s) { s.value = normalizarFundo(v); s.dispatchEvent(new Event("change")); }
  }

  // Fase 3 — paridade com o legado (settings_frame.py): "Padrão do Sistema"
  // resolve via matchMedia e acompanha trocas do SO enquanto ativo.
  function resolverTema(pref) {
    if (pref === "dark") return "dark";
    if (pref === "light") return "light";
    try {
      if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
    } catch (_) {}
    return "light";
  }

  function normalizarPref(valor) {
    if (valor === "dark" || valor === "light") return valor;
    return "sistema";
  }

  function aplicarTemaInicial() {
    // Arranque: aplica SOMENTE os valores já salvos; edição na tela Config
    // usa rascunho e só persiste/aplica em "Salvar configurações".
    // Backend (%APPDATA%/Contracto/contracto_config.json) é a fonte canônica;
    // localStorage é cache rápido para o primeiro paint. A reconciliação com
    // o backend acontece em sincronizarTemaBackend() pós-conexão.
    let pref = "sistema";
    let corSalva = null;
    try {
      const salvo = localStorage.getItem("contracto-tema");
      if (salvo === "light" || salvo === "dark" || salvo === "sistema") {
        pref = salvo;
      } else if (salvo === "system") {
        pref = "sistema"; // valor legado do backend
      }
      const cor = localStorage.getItem("contracto-cor");
      if (cor && /^#[0-9A-Fa-f]{6}$/.test(cor)) corSalva = cor;
      aplicarDensidade(localStorage.getItem("contracto-densidade"));
    } catch (e) { /* sem armazenamento: segue o claro */ }
    corAtual = corSalva || "#1E6FB3";
    try { paletaAtual = localStorage.getItem("contracto-paleta") || ""; } catch (_) {}
    aplicarTema(resolverTema(pref));
    try { aplicarFundo(localStorage.getItem("contracto-fundo")); } catch (_) { aplicarFundo(); }
    if (window.matchMedia) {
      try {
        const mq = window.matchMedia("(prefers-color-scheme: dark)");
        const acompanhar = (e) => {
          let atual = "sistema";
          try { atual = localStorage.getItem("contracto-tema") || "sistema"; } catch (_) {}
          if (atual === "sistema" || atual === "system") aplicarTema(e.matches ? "dark" : "light");
        };
        if (mq.addEventListener) mq.addEventListener("change", acompanhar);
        else if (mq.addListener) mq.addListener(acompanhar);
      } catch (_) {}
    }
    const sel = document.getElementById("cfg-tema");
    if (sel) sel.value = (pref === "light" || pref === "dark") ? pref : "sistema";
    cfgDefinirFundo(document.documentElement.dataset.fundo);
    const input = document.getElementById("cfg-cor");
    const texto = document.getElementById("cfg-cor-texto");
    if (input && corSalva) input.value = corSalva;
    if (texto && corSalva) texto.value = corSalva;
  }

  function cfgLerSalvos() {
    let tema = "sistema", cor = "#1E6FB3";
    try {
      const t = localStorage.getItem("contracto-tema");
      if (t === "light" || t === "dark") tema = t;
      else if (t === "sistema" || t === "system" || t === null) tema = "sistema";
      const c = localStorage.getItem("contracto-cor");
      if (c && /^#[0-9A-Fa-f]{6}$/.test(c)) cor = c;
    } catch (e) { /* sem armazenamento */ }
    return { tema, cor };
  }

  // Paridade com o legado (settings_frame.py: CORES_PREDEFINIDAS).
  const CORES_PREDEFINIDAS = [
    ["#1E6FB3", "Azul Institucional"], ["#00234E", "Azul Royal"],
    ["#00838F", "Ciano"], ["#2E7D32", "Verde"],
    ["#6A1B9A", "Roxo"], ["#AD1457", "Rosa"],
    ["#E65100", "Laranja"], ["#455A64", "Cinza Azulado"]
  ];

  function marcarSwatch(cor) {
    document.querySelectorAll("#cfg-cores .color-swatch").forEach(b => {
      b.setAttribute("aria-pressed", b.dataset.cor === cor ? "true" : "false");
    });
  }

  // Paletas (rascunho até Salvar): "" = Personalizada, que mostra a cor livre.
  function marcarPaleta(id) {
    const host = document.getElementById("cfg-paletas");
    if (!host) return;
    host.dataset.valor = id || "";
    host.querySelectorAll(".paleta").forEach(b => b.setAttribute("aria-checked", String(b.dataset.paleta === host.dataset.valor)));
    const livre = document.getElementById("cfg-cor-livre");
    if (livre) livre.hidden = !!host.dataset.valor;
  }

  const PALETAS_VISIVEIS = 6;
  function renderizarPaletas() {
    const host = document.getElementById("cfg-paletas");
    if (!host || host.dataset.ligado || !window.ContractoPaletas) return;
    host.dataset.ligado = "1";
    const cor = () => document.getElementById("cfg-cor-texto")?.value || corAtual;
    [...window.ContractoPaletas.lista, {id: "", nome: "Personalizada"}].forEach((p, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = i < PALETAS_VISIVEIS ? "paleta" : "paleta extra"; b.dataset.paleta = p.id; b.setAttribute("role", "radio");
      const faixa = document.createElement("span"); faixa.className = "paleta-faixa"; faixa.setAttribute("aria-hidden", "true");
      (p.id ? [p.clara, p.escura, p.impacto] : ["#EEF2F7", "#142236", cor()]).forEach(c => {
        const s = document.createElement("i"); s.style.background = c; faixa.append(s);
      });
      const nome = document.createElement("span"); nome.textContent = p.nome;
      b.append(faixa, nome);
      b.addEventListener("click", () => marcarPaleta(p.id));
      host.append(b);
    });
    host.addEventListener("keydown", e => {
      if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.key)) return;
      const itens = [...host.querySelectorAll(".paleta")].filter(b => b.offsetParent), i = itens.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const alvo = itens[(i + (["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : -1) + itens.length) % itens.length];
      alvo.focus(); alvo.click();
    });
    const mais = document.getElementById("cfg-paletas-mais");
    if (mais) mais.addEventListener("click", () => {
      const todas = host.classList.toggle("todas");
      mais.setAttribute("aria-expanded", String(todas));
      mais.textContent = todas ? "Mostrar menos" : "Mostrar todas as paletas";
    });
    marcarPaleta(paletaAtual);
  }

  function renderizarSwatches() {
    const host = document.getElementById("cfg-cores");
    if (!host || host.dataset.ligado) return;
    host.dataset.ligado = "1";
    CORES_PREDEFINIDAS.forEach(([hex, nome]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "color-swatch";
      b.dataset.cor = hex;
      b.title = nome;
      b.setAttribute("aria-label", "Cor " + nome);
      b.setAttribute("aria-pressed", "false");
      b.style.background = hex;
      b.addEventListener("click", () => {
        // Rascunho: só preenche os campos; aplicar acontece em Salvar.
        const cor = document.getElementById("cfg-cor");
        const texto = document.getElementById("cfg-cor-texto");
        if (cor) cor.value = hex;
        if (texto) texto.value = hex;
        marcarSwatch(hex);
      });
      host.append(b);
    });
  }

  // Densidade da tela inicial: substitui a antiga largura dos quadros (o CSS faz o resto por data-densidade).
  const DENSIDADES = ["compacta", "confortavel", "duas_colunas"];
  function aplicarDensidade(valor) {
    const d = DENSIDADES.includes(valor) ? valor : "confortavel";
    document.documentElement.dataset.densidade = d;
    const h1 = document.querySelector("#tela-inicio h1");
    if (h1) h1.textContent = d === "confortavel" ? "Um novo documento começa aqui" : "Novo trabalho";
    try { localStorage.setItem("contracto-densidade", d); } catch (_) {}
    return d;
  }
  // Menus de até 4 opções viram pílulas (como os modos); cada um devolve o sincronizador dos botões.
  const sincronizarPilulas = [];
  function pilulas(raiz) {
    raiz?.querySelectorAll("select").forEach(s => {
      if (s.dataset.ligado || s.options.length > 4) return;
      s.dataset.ligado = "1";
      sincronizarPilulas.push(segmentar(s, document.querySelector('label[for="' + s.id + '"]')?.textContent || s.getAttribute("aria-label") || ""));
    });
  }

  async function sincronizarTemaBackend() {
    // Reconciliação pós-conexão: o backend vence. Sem ela, limpar o
    // Local Storage do WebView fazia o tema voltar ao padrão mesmo com
    // contracto_config.json correto em %APPDATA%/Contracto/.
    if (!window.ContractoAPI || !window.ContractoAPI.getSettings) return;
    try {
      const r = await window.ContractoAPI.getSettings();
      if (r.status !== 200 || !r.data) return;
      const backend = r.data;
      const pref = backend.aparencia === "dark" || backend.aparencia === "light" ? backend.aparencia : "sistema";
      const cor = /^#[0-9A-Fa-f]{6}$/.test(backend.cor_destaque || "") ? backend.cor_destaque : "#1E6FB3";
      try {
        localStorage.setItem("contracto-tema", pref);
        localStorage.setItem("contracto-cor", cor);
      } catch (_) {}
      corAtual = cor; paletaAtual = typeof backend.paleta === "string" ? backend.paleta : "";
      aplicarTema(resolverTema(pref));
      aplicarDensidade(backend.densidade);
      aplicarFundo(backend.fundo);
      desenharFundoSenoidal();
      cfgDefinirFundo(backend.fundo);
      const sel = document.getElementById("cfg-tema");
      if (sel) sel.value = pref;
      const input = document.getElementById("cfg-cor");
      if (input) input.value = cor;
      const texto = document.getElementById("cfg-cor-texto");
      if (texto) texto.value = cor;
    } catch (_) { /* offline: mantém cache local */ }
  }

  async function cfgCarregarRascunho() {
    const salvos = cfgLerSalvos();
    const sel = document.getElementById("cfg-tema");
    if (sel) sel.value = salvos.tema;
    const cor = document.getElementById("cfg-cor");
    if (cor) cor.value = salvos.cor;
    const texto = document.getElementById("cfg-cor-texto");
    if (texto) texto.value = salvos.cor;
    marcarSwatch(salvos.cor);
    marcarPaleta(paletaAtual);
    cfgDefinirFundo(document.documentElement.dataset.fundo);
    if (window.ContractoAPI && window.ContractoAPI.getSettings) {
      try {
        const r = await window.ContractoAPI.getSettings();
        if (r.status === 200 && r.data) {
          const backend = r.data;
          if (backend.aparencia === "dark" || backend.aparencia === "light" || backend.aparencia === "system") {
            const pref = backend.aparencia === "system" ? "sistema" : backend.aparencia;
            if (sel) sel.value = pref;
          }
          if (typeof backend.fundo === "string") cfgDefinirFundo(backend.fundo);
          if (typeof backend.paleta === "string") marcarPaleta(backend.paleta);
          if (/^#[0-9A-Fa-f]{6}$/.test(backend.cor_destaque || "")) {
            if (cor) cor.value = backend.cor_destaque;
            if (texto) texto.value = backend.cor_destaque;
            marcarSwatch(backend.cor_destaque);
          }
          const local = document.getElementById("cfg-local-padrao");
          if (local && typeof r.data.local_padrao === "string") local.value = r.data.local_padrao;
          const den = document.getElementById("cfg-densidade");
          if (den) den.value = DENSIDADES.includes(r.data.densidade) ? r.data.densidade : "confortavel";
          const fmt = document.getElementById("cfg-formato");
          if (fmt && typeof r.data.formato_saida === "string") fmt.value = r.data.formato_saida;
          const verif = document.getElementById("cfg-verificar-atualizacoes");
          if (verif) verif.checked = r.data.verificar_atualizacoes !== false;
          for (const [id, chave] of [["cfg-salvar-contracto", "salvar_arquivo_contracto"], ["cfg-guardar-historico", "guardar_historico"]]) {
            const caixa = document.getElementById(id);
            if (caixa) caixa.checked = r.data[chave] !== false;
          }
          window.ContractoMunicipios?.montar(document.getElementById("cfg-municipios"), r.data.municipios_itbi, r.data.municipios_itbi_padrao);
          window.ContractoPadroes?.montar(document.getElementById("cfg-padroes"), r.data.padroes_leitura);
          aplicarDensidade(r.data.densidade);
        }
      } catch (_) { /* mantém o que está digitado */ }
    }
    sincronizarPilulas.forEach(f => f());
  }

  async function cfgSalvar() {
    const sel = document.getElementById("cfg-tema");
    const cor = document.getElementById("cfg-cor");
    const texto = document.getElementById("cfg-cor-texto");
    const local = document.getElementById("cfg-local-padrao");
    const den = document.getElementById("cfg-densidade");
    const fmt = document.getElementById("cfg-formato");
    const corFinal = (/^#[0-9A-Fa-f]{6}$/.test((texto && texto.value) || "") ? texto.value : (cor && cor.value)) || "#1E6FB3";
    const prefFinal = (sel && (sel.value === "dark" || sel.value === "light")) ? sel.value : "sistema";
    const fundoFinal = normalizarFundo(document.getElementById("cfg-fundo")?.value);
    try {
      localStorage.setItem("contracto-tema", prefFinal);
      localStorage.setItem("contracto-cor", corFinal);
    } catch (e) { /* sem armazenamento */ }
    const paletaFinal = document.getElementById("cfg-paletas")?.dataset.valor || "";
    corAtual = corFinal; paletaAtual = paletaFinal;
    aplicarTema(resolverTema(prefFinal));
    aplicarFundo(fundoFinal);
    desenharFundoSenoidal();
    if (cor) cor.value = corFinal;
    if (texto) texto.value = corFinal;
    try {
      const payload = {
        local_padrao: ((local && local.value) || "").trim(),
        aparencia: prefFinal === "sistema" ? "system" : prefFinal, // canônico do backend
        cor_destaque: corFinal,
        paleta: paletaFinal,
        fundo: fundoFinal
      };
      if (den && den.value) payload.densidade = den.value;
      if (fmt && fmt.value) payload.formato_saida = fmt.value;
      const verif = document.getElementById("cfg-verificar-atualizacoes");
      if (verif) payload.verificar_atualizacoes = verif.checked;
      for (const [id, chave] of [["cfg-salvar-contracto", "salvar_arquivo_contracto"], ["cfg-guardar-historico", "guardar_historico"]]) {
        const caixa = document.getElementById(id);
        if (caixa) payload[chave] = caixa.checked;
      }
      const mun = window.ContractoMunicipios?.ler(document.getElementById("cfg-municipios"));
      if (mun) { payload.municipios_itbi = mun.municipios; payload.municipios_itbi_padrao = mun.padrao; }
      if (window.ContractoPadroes) payload.padroes_leitura = window.ContractoPadroes.ler(document.getElementById("cfg-padroes"));
      aplicarDensidade(den && den.value);
      const r = await window.ContractoAPI.updateSettings(payload);
      if (r.status !== 200) toast("Tema e cor salvos, mas as outras configurações não foram salvas. Tente de novo.", "warning");
      else toast("Configurações salvas.", "success");
    } catch (_) {
      toast("Tema e cor salvos, mas o serviço local não respondeu e as outras configurações não foram salvas. Feche e abra o Contracto.", "warning");
    }
  }

  function cfgDescartar() {
    cfgCarregarRascunho();
    toast("Alterações descartadas.", "info");
  }

  async function cfgReparo() {
    try {
      const r = await window.ContractoAPI.request("POST", "/api/v1/system/repair");
      if (r.status === 200) toast("Diagnóstico e reparo concluídos.", "success");
      else toast("Não foi possível concluir o reparo. Tente de novo.", "error");
    } catch (_) {
      toast("Não foi possível executar o reparo: serviço local indisponível. Feche e abra o Contracto.", "error");
    }
  }

  const ERROS_ATUALIZACAO = {
    unsupported: "A atualização pelo aplicativo só existe na versão instalada.",
    job_active: "Há um trabalho em andamento. Conclua ou cancele antes de atualizar.",
    update_install_failed: "Não foi possível baixar ou validar a atualização. Nada foi alterado.",
    open_failed: "Não foi possível abrir a página de download."
  };
  async function cfgAtualizar() {
    const consulta = abrirProgresso("Verificando atualizações");
    consulta.atualizar("Consultando a lista de versões…", "");
    let r = null;
    try { r = await window.ContractoAPI.checkUpdate(); } catch (_) { /* tratado abaixo */ }
    consulta.fechar();
    if (!r || !r.ok) { toast(ERROS_ATUALIZACAO[r && r.code] || "Não foi possível verificar. Confira a conexão com a internet.", "error"); return; }
    if (!r.available) { toast("Você já está na versão mais recente.", "success"); return; }
    ofertarAtualizacao(r);
  }

  // Verificação automática ao abrir (agendada pelo app.js): silenciosa, sem toast, e nunca por cima de outro diálogo.
  async function atualizacaoAoAbrir() {
    const livre = () => document.getElementById("overlay").hidden;
    if (!livre()) return;
    let r = null;
    try { r = await window.ContractoAPI.checkUpdate(); } catch (_) { return; }
    if (r && r.ok && r.available && livre()) ofertarAtualizacao(r);
  }

  async function ofertarAtualizacao(r) {
    // Com o histórico desligado o rascunho não é gravado: aí o aviso continua dizendo que os dados se perdem.
    let guarda = true;
    try { guarda = (await window.ContractoAPI.getSettings()).data?.guardar_historico !== false; } catch (_) { /* assume o padrão (ligado) */ }
    const corpo = document.createElement("div");
    const titulo = document.createElement("p");
    titulo.textContent = "A versão " + r.version + " está disponível." + (r.portable ? " Esta é a cópia portátil: baixe o novo ZIP na página de versões." : " O aplicativo fecha, instala e abre de novo; modelos e configurações são mantidos."
      + (!window.ContractoEtapa1?.naoGerado?.() ? "" : guarda ? " Os dados digitados ficam guardados: depois de abrir, continue em Recentes ou em Continuar o último." : " Os dados digitados que ainda não viraram documento serão perdidos, porque o histórico está desligado."));
    corpo.append(titulo);
    if (r.notes) {
      const notas = document.createElement("p");
      notas.className = "hint";
      notas.style.whiteSpace = "pre-wrap";
      notas.textContent = String(r.notes).slice(0, 1500);
      corpo.append(notas);
    }
    abrirModal("Atualização disponível", corpo, [
      { texto: "Adiar", icone: "clock" },
      { texto: r.portable ? "Abrir página de download" : "Atualizar agora", primario: true, icone: "download", aoClicar: async () => {
        const baixa = r.portable ? null : abrirProgresso("Baixando a atualização");
        baixa?.atualizar("Baixando e validando o instalador…", "Cerca de 50 MB. O aplicativo fecha sozinho ao terminar.");
        // O app fecha ao instalar: grava o rascunho pendente antes, sem esperar o atraso.
        try { await window.ContractoEtapa1?.gravarRascunho?.(); } catch (_) { /* o rascunho anterior continua valendo */ }
        let i = null;
        try { i = await window.ContractoAPI.installUpdate(); } catch (_) { /* tratado abaixo */ }
        baixa?.fechar();
        if (!i || !i.ok) toast(ERROS_ATUALIZACAO[i && i.code] || "Não foi possível atualizar. Confira a conexão com a internet.", "error", 8000);
      } }
    ]);
  }

  function cfgApagarHistorico() {
    const p = document.createElement("p");
    p.textContent = "Apagar a lista dos últimos trabalhos guardada no app? Os documentos e os arquivos .contracto nas pastas continuam onde estão.";
    abrirModal("Apagar histórico", p, [
      { texto: "Cancelar", primario: false },
      {
        texto: "Apagar histórico", perigo: true, aoClicar: async () => {
          try {
            const r = await window.ContractoAPI.clearHistory();
            toast(r.status === 200 ? "Histórico apagado." : "Não foi possível apagar o histórico. Tente de novo.", r.status === 200 ? "success" : "error");
            if (r.status === 200) { window.ContractoRecentes?.esconderFaixa?.(); window.ContractoRecentes?.carregar?.(); }
          } catch (_) { toast("Não foi possível apagar o histórico.", "error"); }
        }
      }
    ]);
  }

  async function cfgRestaurar() {
    const wrap = document.createElement("div");
    const p = document.createElement("p");
    p.textContent = "Restaurar tema, cor, local, densidade e formato para os padrões? Esta ação não apaga modelos nem documentos.";
    wrap.append(p);
    abrirModal("Restaurar padrões", wrap, [
      { texto: "Cancelar", primario: false },
      {
        texto: "Restaurar padrões", primario: true, aoClicar: async () => {
          try {
            const r = await window.ContractoAPI.restoreSettings();
            if (r.status !== 200) { toast("Não foi possível restaurar os padrões.", "error"); return; }
            const pref = (r.data.aparencia === "dark" || r.data.aparencia === "light") ? r.data.aparencia : "sistema";
            try { localStorage.setItem("contracto-tema", pref); localStorage.setItem("contracto-cor", r.data.cor_destaque || "#1E6FB3"); } catch (_) {}
            corAtual = r.data.cor_destaque || "#1E6FB3"; paletaAtual = r.data.paleta || "";
            aplicarTema(resolverTema(pref));
            aplicarFundo(r.data.fundo);
            desenharFundoSenoidal();
            aplicarDensidade(r.data.densidade);
            await cfgCarregarRascunho();
            toast("Padrões restaurados.", "success");
          } catch (_) { toast("Não foi possível restaurar os padrões: serviço local indisponível. Feche e abra o Contracto.", "error"); }
        }
      }
    ]);
  }
  function ligarConfig() {
    renderizarSwatches();
    renderizarPaletas();
    pilulas(document.getElementById("tela-config"));
    // Aplica a largura salva logo no arranque (sem exigir abrir Config).
    // Tema/cor vêm do backend via sincronizarTemaBackend() (fonte canônica).
    if (window.ContractoAPI && window.ContractoAPI.getSettings) {
      window.ContractoAPI.getSettings()
        .then(r => { if (r.status === 200 && r.data) {
          aplicarDensidade(r.data.densidade);
          const pref = r.data.aparencia === "dark" || r.data.aparencia === "light" ? r.data.aparencia : "sistema";
          const cor = /^#[0-9A-Fa-f]{6}$/.test(r.data.cor_destaque || "") ? r.data.cor_destaque : null;
          if (cor || pref !== "sistema") {
            try {
              const atualTema = localStorage.getItem("contracto-tema");
              const atualCor = localStorage.getItem("contracto-cor");
              if (!atualTema || !atualCor) {
                if (cor) { aplicarCor(cor); }
                aplicarTema(resolverTema(pref));
                desenharFundoSenoidal();
              }
            } catch (_) {}
          }
        } })
        .catch(() => {});
    }
    // Abas das Configurações: o rascunho é um só; trocar de aba só mostra outra parte dele.
    const abas = [...document.querySelectorAll("#cfg-abas [role=tab]")];
    const irAba = (i, foco) => abas.forEach((b, j) => {
      b.setAttribute("aria-selected", String(i === j));
      b.tabIndex = i === j ? 0 : -1;
      document.getElementById(b.getAttribute("aria-controls")).hidden = i !== j;
      if (foco && i === j) b.focus();
    });
    abas.forEach((b, i) => {
      b.addEventListener("click", () => irAba(i));
      b.addEventListener("keydown", e => {
        const alvo = { ArrowRight: (i + 1) % abas.length, ArrowLeft: (i + abas.length - 1) % abas.length, Home: 0, End: abas.length - 1 }[e.key];
        if (alvo === undefined) return;
        e.preventDefault();
        irAba(alvo, true);
      });
    });
    const salvar = document.getElementById("btn-cfg-salvar");
    if (salvar && !salvar.dataset.ligado) {
      salvar.dataset.ligado = "1";
      salvar.addEventListener("click", cfgSalvar);
    }
    const descartar = document.getElementById("btn-cfg-descartar");
    if (descartar && !descartar.dataset.ligado) {
      descartar.dataset.ligado = "1";
      descartar.addEventListener("click", cfgDescartar);
    }
    const restaurar = document.getElementById("btn-cfg-restaurar");
    if (restaurar && !restaurar.dataset.ligado) {
      restaurar.dataset.ligado = "1";
      restaurar.addEventListener("click", cfgRestaurar);
    }
    const apagarHist = document.getElementById("btn-apagar-historico");
    if (apagarHist && !apagarHist.dataset.ligado) {
      apagarHist.dataset.ligado = "1";
      apagarHist.addEventListener("click", cfgApagarHistorico);
    }
    const atualizar = document.getElementById("btn-cfg-atualizar");
    if (atualizar && !atualizar.dataset.ligado) {
      atualizar.dataset.ligado = "1";
      atualizar.addEventListener("click", cfgAtualizar);
    }
    const addMun = document.getElementById("btn-cfg-municipio-add");
    if (addMun && !addMun.dataset.ligado) {
      addMun.dataset.ligado = "1";
      addMun.addEventListener("click", () => window.ContractoMunicipios?.adicionar(document.getElementById("cfg-municipios")));
    }
    const addPadrao = document.getElementById("btn-cfg-padrao-add");
    if (addPadrao && !addPadrao.dataset.ligado) {
      addPadrao.dataset.ligado = "1";
      addPadrao.addEventListener("click", () => window.ContractoPadroes?.adicionar(document.getElementById("cfg-padroes")));
    }
    const reparo = document.getElementById("btn-cfg-reparo");
    if (reparo && !reparo.dataset.ligado) {
      reparo.dataset.ligado = "1";
      reparo.addEventListener("click", cfgReparo);
    }
  }
  document.addEventListener("DOMContentLoaded", ligarConfig);

  function desenharFundoSenoidal() {
    // Sonda WebView2 real: prefers-reduced-motion pode vir True mesmo sem
    // animação na página. As ondas são estáticas (sem animação contínua),
    // então movimento reduzido não as remove; só o alto contraste.
    try {
      if (window.matchMedia && window.matchMedia("(forced-colors: active)").matches) {
        document.querySelector(".bg-waves-container")?.remove();
        return;
      }
    } catch (_) {}
    let container = document.querySelector(".bg-waves-container");
    if (!container) {
      container = document.createElement("div");
      container.className = "bg-waves-container";
      container.setAttribute("aria-hidden", "true");
      container.innerHTML = '<div class="bg-glow-orb bg-glow-top"></div><div class="bg-glow-orb bg-glow-bottom"></div><svg class="bg-waves-svg" id="bg-waves-svg" preserveAspectRatio="none" viewBox="0 0 1440 400"></svg>';
      document.body.prepend(container);
    }
    const svg = document.getElementById("bg-waves-svg");
    if (!svg) return;
    svg.innerHTML = "";
    if (document.documentElement.dataset.fundo !== "ondas") return;
    const largura = 1440;
    const altura = 900;
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const corPrimaria = getComputedStyle(document.documentElement).getPropertyValue("--c-primary").trim() || "#1455A0";

    const destaqueIndices = new Set([6]);
    const numLinhas = 13; // as de índice 13 em diante nascem abaixo da viewBox (y > 400) e nunca apareciam
    const steps = 60;

    for (let i = 0; i < numLinhas; i++) {
      const yOffset = (i - 5) * (altura / 18.0);
      let pathData = "";

      for (let s = 0; s <= steps; s++) {
        const x = (s / steps) * largura;
        const y = yOffset + (x * 0.28) + Math.sin(s * 0.14 + i * 0.22) * (altura * 0.05);
        pathData += (s === 0 ? "M " + x.toFixed(1) + " " + y.toFixed(1) : " L " + x.toFixed(1) + " " + y.toFixed(1));
      }

      const path = document.createElementNS("http" + "://www.w3.org/2000/svg", "path");
      path.setAttribute("d", pathData);
      path.setAttribute("fill", "none");

      if (destaqueIndices.has(i)) {
        path.setAttribute("stroke", corPrimaria);
        path.setAttribute("stroke-width", "2");
        path.setAttribute("stroke-opacity", isDark ? "0.55" : "0.45");
      } else {
        // Secundárias acompanham o acento com bem menos opacidade.
        path.setAttribute("stroke", corPrimaria);
        path.setAttribute("stroke-width", "1");
        path.setAttribute("stroke-opacity", isDark ? "0.14" : "0.22");
      }

      svg.appendChild(path);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    desenharFundoSenoidal();
  });

  // Troca o <select> por botões de alternância; o select (oculto) segue como fonte do valor.
  // Devolve sincronizar(): reflete valor, disabled do select e das opções nos botões.
  function segmentar(select, rotulo) {
    const grupo = document.createElement("div");
    grupo.className = "modos-seletor formato-seletor";
    grupo.setAttribute("role", "group");
    grupo.setAttribute("aria-label", rotulo);
    const botoes = [...select.options].map(op => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "seletor-item";
      b.dataset.valor = op.value;
      b.textContent = op.textContent;
      b.addEventListener("click", () => {
        if (b.disabled || select.value === op.value) return;
        select.value = op.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      return b;
    });
    grupo.append(...botoes);
    select.hidden = true;
    select.after(grupo);
    function sincronizar() {
      botoes.forEach(b => {
        const op = [...select.options].find(o => o.value === b.dataset.valor);
        b.setAttribute("aria-pressed", String(select.value === b.dataset.valor));
        b.disabled = select.disabled || !!op?.disabled;
      });
    }
    select.addEventListener("change", sincronizar);
    sincronizar();
    return sincronizar;
  }

  // Ícone do sprite (index.html) como elemento, para botões criados em JS.
  function icone(nome) {
    const NS = "http" + "://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg"), uso = document.createElementNS(NS, "use");
    svg.setAttribute("class", "ico"); svg.setAttribute("width", "18"); svg.setAttribute("height", "18"); svg.setAttribute("aria-hidden", "true");
    uso.setAttribute("href", "#i-" + nome);
    svg.append(uso);
    return svg;
  }

  window.ContractoUI = { icone, segmentar, alternarExpansao, toast, abrirModal, abrirProgresso, fecharModal, mostrarTela, irEtapa, sincronizarStepper, aplicarTema, aplicarTemaInicial, sincronizarTemaBackend, desenharFundoSenoidal, atualizacaoAoAbrir };
})();
