/* Paginação do formulário (abas livres com selo de pendências) e lista de pendências com "Conferir mesmo assim".
 * Só desenha; o estado (página atual, erros) fica na Etapa 1. */
(function () {
  "use strict";
  const ui = () => window.ContractoUI;

  // Abas livres: dá para ir a qualquer página sem preencher a anterior.
  function renderizar(host, {paginas, atual, ir}) {
    host.replaceChildren();
    const abas = document.createElement("div");
    abas.className = "pag-abas"; abas.setAttribute("role", "tablist"); abas.setAttribute("aria-label", "Páginas do formulário");
    paginas.forEach((nome, i) => {
      const aba = document.createElement("button");
      aba.type = "button"; aba.className = "pag-aba"; aba.id = "pag-aba-" + i; aba.setAttribute("role", "tab");
      aba.setAttribute("aria-selected", String(i === atual)); aba.tabIndex = i === atual ? 0 : -1;
      const num = document.createElement("span"); num.className = "pag-num"; num.textContent = i + 1;
      const texto = document.createElement("span"); texto.className = "pag-nome"; texto.textContent = nome;
      const estado = document.createElement("span"); estado.className = "pag-estado"; estado.hidden = true;
      aba.append(num, texto, estado);
      aba.addEventListener("click", () => ir(i));
      aba.addEventListener("keydown", e => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); ir(i + (e.key === "ArrowRight" ? 1 : -1), true); }
      });
      abas.append(aba);
    });
    // Anterior/Próxima ficam no rodapé (Etapa 1); aqui só a posição e o progresso.
    const nav = document.createElement("div");
    nav.className = "pag-nav";
    const info = document.createElement("span");
    info.className = "paginacao-indicador"; info.textContent = "Página " + (atual + 1) + " de " + paginas.length;
    const barra = document.createElement("progress");
    barra.id = "pag-progresso"; barra.max = 1; barra.value = 0; barra.setAttribute("aria-label", "Campos obrigatórios preenchidos");
    const texto = document.createElement("span");
    texto.id = "pag-progresso-texto"; texto.className = "hint";
    nav.append(info, barra, texto);
    host.append(abas, nav);
  }

  function progresso(feitos, total) {
    const barra = document.getElementById("pag-progresso"), texto = document.getElementById("pag-progresso-texto");
    if (!barra || !texto) return;
    barra.max = Math.max(total, 1); barra.value = feitos;
    texto.textContent = feitos + " de " + total + " obrigatórios preenchidos";
  }

  // Selo de cada aba: quantas pendências a página tem (marca de conferido quando nenhuma).
  function selos(contagens) {
    contagens.forEach((n, i) => {
      const estado = document.getElementById("pag-aba-" + i)?.querySelector(".pag-estado");
      if (!estado) return;
      estado.hidden = false; estado.classList.toggle("pendente", n > 0);
      estado.replaceChildren(n ? String(n) : ui().icone("check"));
      estado.title = n === 1 ? "1 pendência nesta página" : n ? n + " pendências nesta página" : "Sem pendências";
    });
  }

  // `bloqueios`: textos que impedem gerar; `opcionais`: [{texto, erro}] que o usuário pode ignorar.
  function listaPendencias({bloqueios, opcionais, ir, gerarMesmoAssim}) {
    const wrap = document.createElement("div");
    const intro = document.createElement("p");
    intro.className = "hint";
    const formato = opcionais.find(o => o.formato);
    intro.textContent = bloqueios.length ? "Clique em um item para ir até o campo e corrigir."
      : formato ? "Há valores fora do formato. Corrija antes de conferir ou siga assim mesmo."
      : "Estes campos estão vazios. Você pode preenchê-los agora ou conferir mesmo assim.";
    const lista = document.createElement("div");
    lista.className = "pendencias-lista";
    [...bloqueios.map(texto => ({texto, erro: null})), ...opcionais].forEach(({texto, erro}) => {
      const item = document.createElement("button");
      item.type = "button"; item.className = "pendencia-item"; item.textContent = texto;
      const seta = ui().icone("chevron"); seta.classList.add("ico-espelho"); item.append(seta);
      item.addEventListener("click", () => { ui().fecharModal(); ir(texto, erro); });
      lista.append(item);
    });
    wrap.append(intro, lista);
    const podeIgnorar = !bloqueios.length && opcionais.length > 0;
    // Erro de formato: corrigir é o principal; seguir fica possível, mas secundário (FLX-09).
    const botoes = !podeIgnorar ? [{texto: "Fechar"}]
      : formato ? [{texto: "Seguir assim mesmo", aoClicar: gerarMesmoAssim}, {texto: "Corrigir", primario: true, aoClicar: () => ir(formato.texto, formato.erro)}]
      : [{texto: "Voltar e preencher"}, {texto: "Conferir mesmo assim", primario: true, aoClicar: gerarMesmoAssim}];
    ui().abrirModal(bloqueios.length ? "Revise os campos pendentes" : formato ? "Valores fora do formato" : "Campos pendentes", wrap, botoes);
  }

  // Rodapé da Etapa 1: "Próxima" é o botão principal até a última página; "Conferir dados" só vira principal ali ou quando nada falta.
  function rodape({paginado, atual, paginas, falta, ocupado, feitos, total}) {
    const $ = id => document.getElementById(id), ultima = atual >= paginas.length - 1;
    const anterior = $("btn-pagina-anterior"), proxima = $("btn-pagina-proxima"), gerar = $("btn-gerar");
    anterior.hidden = !paginado || atual === 0; anterior.disabled = ocupado;
    proxima.hidden = !paginado || ultima; proxima.disabled = ocupado;
    if (!proxima.hidden) { proxima.querySelector(".pag-proxima-texto").textContent = "Próxima: " + paginas[atual + 1]; proxima.title = paginas[atual + 1]; }
    const gerarPrincipal = !paginado || ultima || !falta;
    gerar.classList.toggle("btn-primary", gerarPrincipal); gerar.classList.toggle("btn-secondary", !gerarPrincipal);
    progresso(feitos, total);
  }

  window.ContractoPaginacao = {renderizar, selos, progresso, rodape, listaPendencias};
})();
