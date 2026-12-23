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

  // Já há um trabalho sendo digitado: reabrir não pode apagá-lo sem perguntar.
  function confirmarTroca() {
    if (!window.ContractoEtapa1.participantesInfo().nomes.some(Boolean)) return Promise.resolve(true);
    return new Promise(ok => window.ContractoUI.abrirModal("Reabrir trabalho",
      el("p", "", "Reabrir substitui os dados que estão no formulário agora. Continuar?"),
      [{texto: "Cancelar", aoClicar: () => ok(false)}, {texto: "Reabrir", primario: true, aoClicar: () => ok(true)}]));
  }

  // Perfis pelo nome (o ID muda a cada sessão); o modo vem do primeiro perfil, como na escolha manual.
  async function reabrir(t) {
    const etapa1 = window.ContractoEtapa1, catalogo = await etapa1.catalogo();
    if (!await confirmarTroca()) return;
    const nomesPerfis = (t.perfis || []).map(p => p.nome);
    const achados = nomesPerfis.map(n => catalogo.find(p => p.name === n));
    if (!achados.length || achados.some(p => !p)) {
      window.ContractoUI.toast("Este trabalho usa perfis que não existem mais: " + nomesPerfis.filter((n, i) => !achados[i]).join(", ") + ".", "error");
      return;
    }
    if (!await etapa1.comecarCom(achados[0].mode === "contrato" ? "contrato" : "simples", achados.map(p => p.profile_id))) return;
    etapa1.restaurarRascunho(t.participantes || []);
    esconderFaixa();
    window.ContractoUI.toast("Trabalho reaberto. Confira os dados e escolha a pasta de saída.", "success");
  }

  function cartao(t) {
    const card = el("div", "profile-item-card");
    const texto = el("div", "profile-item-texto");
    texto.append(el("strong", "profile-item-title", nomes(t)),
      el("span", "hint profile-item-meta", [perfis(t), quando(t)].filter(Boolean).join(" · ")),
      el("span", "hint profile-item-meta recente-pasta", t.pasta || ""));
    const acoes = el("div", "profile-actions");
    const b = el("button", "btn btn-primary btn-sm", "Reabrir");
    b.type = "button";
    b.setAttribute("aria-label", "Reabrir o trabalho de " + nomes(t));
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
    vazio.textContent = itens.length ? "Nenhum trabalho corresponde à busca." : "Nenhum trabalho ainda. Cada geração aparece aqui (dá para desligar em Configurações › Sistema).";
  }

  async function carregar() {
    try {
      const r = await window.ContractoAPI.getHistory();
      itens = r.status === 200 ? (r.data.itens || []) : [];
    } catch (_) { itens = []; }
    desenhar();
    return itens;
  }

  function esconderFaixa() { const f = $("faixa-continuar"); if (f) f.hidden = true; }
  async function mostrarFaixa() {
    const f = $("faixa-continuar");
    const ultimo = (await carregar())[0];
    if (!f || !ultimo) return;
    $("faixa-continuar-texto").textContent = nomes(ultimo) + " · " + perfis(ultimo);
    $("btn-continuar-reabrir").onclick = () => reabrir(ultimo);
    f.hidden = false;
  }

  // Duplo clique num .contracto: o arquivo espera no servidor até a página pedir (ao abrir e ao ganhar foco).
  let buscando = false;
  async function abrirPendentes() {
    if (buscando || !window.ContractoAPI?.takeOpened) return;
    buscando = true;
    try {
      const r = await window.ContractoAPI.takeOpened();
      if (r.status !== 200) return;
      if (r.data.recusados) window.ContractoUI.toast("Arquivo .contracto ilegível ou de outro formato.", "error");
      const ultimo = (r.data.itens || []).at(-1);
      if (ultimo) await reabrir(ultimo);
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
