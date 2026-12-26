/* Tour guiado simples: balão ancorado em elementos reais da Etapa 1. */
(function () {
  "use strict";
  const PASSOS = [
    ["#modo-contrato", "Modo de geração", "Simples gera vários formulários; Contrato monta o processo completo; Conversão transforma arquivos avulsos em PDF."],
    ["#seletor-modelos", "Modelo", "Escolha o modelo do documento. No modo Contrato é apenas um contrato."],
    ["#btn-adicionar", "Participantes", "Adicione compradores ou signatários; cada um tem o seu cartão de dados."],
    ["#pasta-saida", "Pasta de saída", "Os documentos vão direto para esta pasta (no Contrato, para PDF-A dentro dela). Use uma pasta por cliente."],
    ["#btn-gerar", "Conferir dados", "Leva à conferência (etapa 2), onde os documentos são gerados. Libera quando nada obrigatório está faltando."],
    ["[data-tela='recentes']", "Recentes", "Cada trabalho guarda uma cópia dos dados digitados: a lista dos últimos fica aqui, para reabrir, e um arquivo .contracto vai para a pasta dos documentos (duplo clique nele abre o app já preenchido). As duas coisas podem ser desligadas em Configurações › Sistema."],
    ["#btn-ajuda-topo", "Ajuda", "O guia completo está sempre aqui — ou aperte F1."]
  ];
  let balao = null, indice = 0, alvoAtual = null, focoAntes = null;
  const visivel = ([seletor]) => { const a = document.querySelector(seletor); return a && !a.closest("[hidden]"); };

  function limpar() {
    alvoAtual?.classList.remove("tour-alvo");
    alvoAtual = null;
  }
  function posicionar() {
    if (!balao || !alvoAtual) return;
    const r = alvoAtual.getBoundingClientRect(), b = balao.getBoundingClientRect();
    const abaixo = r.bottom + 12 + b.height < window.innerHeight;
    const top = abaixo ? r.bottom + 12 : Math.max(8, r.top - b.height - 12);
    const left = Math.min(Math.max(8, r.left + r.width / 2 - b.width / 2), window.innerWidth - b.width - 8);
    balao.style.top = top + "px";
    balao.style.left = left + "px";
  }
  function mostrar() {
    limpar();
    const [seletor, titulo, texto] = PASSOS[indice];
    const alvo = document.querySelector(seletor);
    // Alvo ausente (ex.: seção oculta pelo modo): pula para o próximo passo.
    if (!alvo || alvo.closest("[hidden]")) {
      if (indice < PASSOS.length - 1) { indice++; mostrar(); } else fechar();
      return;
    }
    alvoAtual = alvo;
    alvo.classList.add("tour-alvo");
    alvo.scrollIntoView({ block: "center" });
    balao.replaceChildren();
    const cab = document.createElement("strong");
    cab.textContent = titulo; cab.id = "tour-titulo";
    const p = document.createElement("p");
    p.textContent = texto; p.id = "tour-texto";
    const rod = document.createElement("div");
    rod.className = "tour-rodape";
    const pos = document.createElement("span");
    pos.className = "hint";
    // Conta só os passos visíveis neste modo (GAP-11).
    const vis = PASSOS.filter(visivel);
    pos.textContent = (vis.indexOf(PASSOS[indice]) + 1) + " de " + vis.length;
    const pular = document.createElement("button");
    pular.type = "button"; pular.className = "btn btn-subtle"; pular.textContent = "Pular";
    pular.addEventListener("click", fechar);
    const ultimo = !PASSOS.slice(indice + 1).some(visivel);
    const avancar = document.createElement("button");
    avancar.type = "button"; avancar.className = "btn btn-primary btn-sm"; avancar.textContent = ultimo ? "Concluir" : "Próximo";
    avancar.addEventListener("click", () => { if (ultimo) fechar(); else { indice++; mostrar(); } });
    rod.append(pos, pular, avancar);
    balao.append(cab, p, rod);
    posicionar();
    avancar.focus({ preventScroll: true });
  }
  let depois = null; // primeira abertura: a cidade padrão é perguntada quando o tour termina
  function fechar() {
    limpar();
    balao?.remove();
    balao = null;
    window.removeEventListener("resize", posicionar);
    window.removeEventListener("scroll", posicionar, true);
    document.removeEventListener("keydown", teclas, true);
    if (focoAntes?.isConnected) focoAntes.focus();
    focoAntes = null;
    const f = depois; depois = null; f?.();
  }
  function teclas(ev) {
    if (ev.key === "Escape") { ev.preventDefault(); fechar(); }
  }
  function iniciar(fim) {
    fechar();
    depois = fim || null;
    focoAntes = document.activeElement;
    window.ContractoUI?.mostrarTela("inicio");
    balao = document.createElement("div");
    balao.className = "tour";
    balao.setAttribute("role", "dialog");
    balao.setAttribute("aria-labelledby", "tour-titulo");
    balao.setAttribute("aria-describedby", "tour-texto");
    document.body.append(balao);
    indice = 0;
    window.addEventListener("resize", posicionar);
    window.addEventListener("scroll", posicionar, true);
    document.addEventListener("keydown", teclas, true);
    mostrar();
  }
  window.ContractoTour = { iniciar, fechar };
})();
