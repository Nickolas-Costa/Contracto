/* Recentes (ADR 0043): aba com o histórico, faixa "Continuar o último" e .contracto aberto com duplo clique. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  let itens = [];

  function el(tag, classe, texto) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto != null) e.textContent = texto;
    return e;
  }
  const nomes = (t) => (t.participantes || []).map(p => p.nome_completo).filter(Boolean).join(", ") || "Sem nome";
  const perfis = (t) => (t.perfis || []).map(p => p.nome).join(" + ");
  function quando(t) {
    const d = new Date(t.criado_em);
    if (isNaN(d)) return "";
    const hoje = new Date(), ontem = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1);
    const hora = d.toLocaleTimeString("pt-BR", {hour: "2-digit", minute: "2-digit"});
    if (d.toDateString() === hoje.toDateString()) return "Hoje, " + hora;
    if (d.toDateString() === ontem.toDateString()) return "Ontem, " + hora;
    return d.toLocaleDateString("pt-BR") + ", " + hora;
  }
  function periodo(t) {
    const dias = (Date.now() - new Date(t.criado_em)) / 864e5;
    return dias < 1 && new Date(t.criado_em).toDateString() === new Date().toDateString() ? "Hoje" : dias < 7 ? "Esta semana" : "Mais antigos";
  }

  // Já há algo digitado (qualquer campo, não só o nome): reabrir não pode apagá-lo sem perguntar.
  function confirmarTroca() {
    if (!window.ContractoEtapa1.temDados()) return Promise.resolve(true);
    return new Promise(ok => window.ContractoUI.abrirModal("Reabrir trabalho?",
      el("p", "", "Os dados que estão no formulário agora serão substituídos pelos do trabalho reaberto."),
      [{texto: "Cancelar", aoClicar: () => ok(false)}, {texto: "Reabrir", perigo: true, aoClicar: () => ok(true)}],
      () => setTimeout(() => ok(false)))); // X, Esc ou fundo também respondem; adiado, para o botão clicado resolver antes
  }

  // Perfis pelo nome (o ID muda a cada sessão); o modo vem do primeiro perfil, como na escolha manual.
  async function reabrir(t) {
    const etapa1 = window.ContractoEtapa1, catalogo = await etapa1.catalogo();
    if (window.ContractoEtapa2?.ocupado?.()) { window.ContractoUI.toast("Conclua o trabalho em andamento antes de reabrir.", "warning"); return; }
    if (!await confirmarTroca()) return;
    const nomesPerfis = (t.perfis || []).map(p => p.nome);
    const achados = nomesPerfis.map(n => catalogo.find(p => p.name === n)), validos = achados.filter(Boolean);
    const faltam = nomesPerfis.filter((n, i) => !achados[i]);
    // Perfil renomeado ou excluído não impede reabrir: segue com os que existem; sem nenhum, só os dados, no Simples.
    if (!await etapa1.comecarCom(validos[0]?.mode === "contrato" ? "contrato" : "simples", validos.map(p => p.profile_id)) && validos.length) return;
    etapa1.restaurarRascunho(t.participantes || []);
    esconderFaixa();
    window.ContractoUI.toast(faltam.length
      ? "Trabalho reaberto, mas " + (faltam.length === 1 ? "o modelo " + faltam[0] + " não existe mais" : "os modelos " + faltam.join(", ") + " não existem mais") + ". Confira os formulários e escolha a pasta de saída."
      : "Trabalho reaberto. Confira os dados e escolha a pasta de saída.", faltam.length ? "warning" : "success");
  }

  function cartao(t) {
    const card = el("div", "profile-item-card");
    const texto = el("div", "profile-item-texto");
    texto.append(el("strong", "profile-item-title", nomes(t)),
      el("span", "hint profile-item-meta", [t.rascunho ? "Rascunho, ainda não gerado" : "", perfis(t), quando(t)].filter(Boolean).join(" · ")),
      el("span", "hint profile-item-meta recente-pasta", (t.pasta || "").split(/[\\/]/).filter(Boolean).at(-1) || ""));
    texto.lastChild.title = t.pasta || ""; // só a pasta final na linha; o caminho completo ao passar o ponteiro
    const acoes = el("div", "profile-actions");
    if (t.pasta && !t.rascunho) {
      const pasta = el("button", "btn btn-secondary btn-sm", "Abrir pasta");
      pasta.type = "button"; pasta.prepend(window.ContractoUI.icone("folder"));
      pasta.setAttribute("aria-label", "Abrir a pasta do trabalho de " + nomes(t));
      pasta.addEventListener("click", async () => {
        const r = await window.ContractoAPI.abrirPastaRecente(t.criado_em).catch(() => ({}));
        if (!r.ok) window.ContractoUI.toast(r.code === "folder_missing" ? "A pasta deste trabalho não existe mais ou foi movida." : "Não foi possível abrir a pasta. Tente de novo.", "error");
      });
      acoes.append(pasta);
    }
    const b = el("button", "btn btn-secondary btn-sm", "Reabrir");
    b.type = "button";
    b.setAttribute("aria-label", (t.rascunho ? "Continuar o rascunho de " : "Reabrir o trabalho de ") + nomes(t));
    b.addEventListener("click", () => reabrir(t));
    acoes.append(b);
    card.append(texto, acoes);
    return card;
  }

  function desenhar() {
    const lista = $("lista-recentes"), vazio = $("recentes-vazio");
    if (!lista) return;
    const busca = ($("buscar-recentes")?.value || "").trim().toLowerCase();
    const digitos = busca.replace(/\D/g, "");
    const filtrados = itens.filter(t => !busca || nomes(t).toLowerCase().includes(busca) || perfis(t).toLowerCase().includes(busca)
      || (digitos.length >= 3 && (t.participantes || []).some(p => String(p.cpf || "").replace(/\D/g, "").includes(digitos))));
    lista.replaceChildren();
    ["Hoje", "Esta semana", "Mais antigos"].forEach(nome => {
      const grupo = filtrados.filter(t => periodo(t) === nome);
      if (!grupo.length) return;
      const sec = el("section", "perfis-grupo");
      sec.append(el("h3", "perfis-grupo-titulo", nome), ...grupo.map(cartao));
      lista.append(sec);
    });
    vazio.hidden = filtrados.length > 0;
    vazio.textContent = falhou ? "Não foi possível carregar o histórico. Abra esta aba de novo para tentar outra vez."
      : itens.length ? "Nenhum trabalho corresponde à busca." : "Nenhum trabalho ainda. Cada geração aparece aqui (dá para desligar em Configurações › Sistema).";
  }

  let falhou = false; // erro ao carregar não se passa por "nenhum trabalho ainda"
  async function carregar() {
    try {
      await window.ContractoEtapa1?.gravarRascunho?.();
      const r = await window.ContractoAPI.getHistory();
      falhou = r.status !== 200;
      itens = falhou ? [] : (r.data.itens || []);
    } catch (_) { falhou = true; itens = []; }
    desenhar();
    return itens;
  }

  function esconderFaixa() { const f = $("faixa-continuar"); if (f) f.hidden = true; }
  async function mostrarFaixa() {
    const f = $("faixa-continuar");
    const ultimo = (await carregar())[0];
    if (!f || !ultimo) return;
    $("faixa-continuar-texto").textContent = (ultimo.rascunho ? "Rascunho não gerado: " : "") + nomes(ultimo) + " · " + perfis(ultimo);
    $("btn-continuar-reabrir").onclick = () => reabrir(ultimo);
    f.hidden = false;
  }

  // Duplo clique num .contracto: o arquivo espera no servidor até a página pedir (ao abrir e ao ganhar foco).
  let buscando = false;
  async function abrirPendentes() {
    if (buscando || !window.ContractoAPI?.takeOpened) return;
    // Com um diálogo aberto (até o de progresso), reabrir o fecharia: o arquivo espera e vem quando ele fechar.
    const overlay = $("overlay");
    if (!overlay.hidden) { new MutationObserver((_, obs) => { if (overlay.hidden) { obs.disconnect(); abrirPendentes(); } }).observe(overlay, {attributes: true, attributeFilter: ["hidden"]}); return; }
    buscando = true;
    try {
      const r = await window.ContractoAPI.takeOpened();
      if (r.status !== 200) return;
      if (r.data.recusados) window.ContractoUI.toast("Arquivo .contracto ilegível ou de outro formato.", "error");
      const lista = r.data.itens || [];
      if (lista.length > 1) window.ContractoUI.toast("Abrindo o último dos " + lista.length + " arquivos .contracto.", "info");
      if (lista.length) await reabrir(lista.at(-1));
    } catch (_) { /* servidor ainda subindo: tenta no próximo foco */ }
    finally { buscando = false; }
  }

  function ligar() {
    $("buscar-recentes")?.addEventListener("input", desenhar);
    $("btn-continuar-fechar")?.addEventListener("click", esconderFaixa);
    window.addEventListener("focus", abrirPendentes);
    $("tela-inicio")?.addEventListener("input", esconderFaixa, {once: true}); // começou outro trabalho
    mostrarFaixa();
  }

  window.ContractoRecentes = {ligar, carregar, abrirPendentes, esconderFaixa};
})();
