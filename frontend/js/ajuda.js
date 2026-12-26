/* Guia de ajuda (F1 e botão Ajuda): abas com passo a passo, documentos do cliente, dicas e problemas comuns.
 * Só texto e montagem do diálogo; para mudar o conteúdo basta editar GUIA. */
(function () {
  "use strict";
  const GUIA = {
    "Passo a passo": [
      ["Escolha o modo", "Simples gera vários formulários de uma vez; Contrato monta o processo completo (1 contrato + formulários); Conversão transforma arquivos avulsos em PDF."],
      ["Selecione o modelo e preencha", "Informe os dados de cada participante. No Simples, só nome, CPF, data e local impedem a conferência; os demais campos podem ficar pendentes. No Contrato todos são necessários."],
      ["Defina assinatura e pasta", "Data, local e a pasta de saída. Os documentos vão direto para esta pasta (no Contrato, para PDF-A dentro dela). Use uma pasta por cliente."],
      ["Confira o resumo (Etapa 2)", "Revise participantes, campos e modelos; clique em um valor para corrigi-lo. Anexe documentos extras (PDF ou RTF) se o processo pedir."],
      ["Gere os documentos", "No Contrato, escolha PDF ou PDF/A-2b na Conferência: ao clicar em Gerar documentos, eles são gerados, convertidos e organizados de uma vez. A Etapa 3 mostra o resultado. Os originais nunca são alterados."]
    ],
    "Documentos do cliente": [
      ["Abra a leitura", "Escolha o modelo e clique em Ler documentos (faixa no topo), ou simplesmente arraste os arquivos para a janela."],
      ["Formatos aceitos", "PDF, RTF, DOC e DOCX, até 20 arquivos. RTF, DOC e DOCX viram PDF na hora (precisa do Microsoft Word); PDF segue como está."],
      ["O que é lido", "Nome, CPF, CNPJ, PIS/PASEP, data de nascimento, e-mail, telefone, CEP, endereço, matrícula e formulários gerados pelo próprio Contracto. Imagens escaneadas não têm texto para ler."],
      ["Confira ao lado do documento", "Cada valor vem com a página e o grau de confiança; ao clicar no valor, o documento mostra a página. Edite o que precisar e desmarque o que não quiser."],
      ["Escolha de quem são os dados", "Para cada arquivo, escolha o participante (ou dados compartilhados, como vendedor e imóvel). Valores que trocam algo já preenchido avisam \"será substituído\"."],
      ["Ensine seus padrões", "Se o seu contrato escreve o nome ou o endereço de um jeito próprio, cadastre em Configurações > Padrões de leitura: a frase que vem antes e onde o dado termina."],
      ["Aplique e, se quiser, desfaça", "Só o que estiver marcado entra no formulário, com as mesmas máscaras da digitação. O botão Desfazer última leitura volta ao que havia antes. Seus originais nunca são alterados."]
    ],
    "Dicas e atalhos": [
      ["F1", "Abre este guia em qualquer tela."],
      ["Esc", "Fecha diálogos e avisos."],
      ["Tab / Shift+Tab", "Percorre campos e botões; Enter ou Espaço aciona."],
      ["Ctrl+Enter", "Na etapa 1, leva à conferência; na conferência, gera os documentos."],
      ["Alt+← / Alt+→", "Volta ou avança uma página do formulário."],
      ["Calendário", "Setas mudam o dia, PageUp/PageDown o mês (com Shift, o ano), Home/End vão ao início ou fim da semana e T volta para hoje."],
      ["Lista de formulários", "/ vai à busca; ↑ e ↓ percorrem os formulários e Espaço marca."],
      ["Páginas do formulário", "Clique em qualquer aba para ir direto à página; o número ao lado do nome mostra quantos campos faltam nela (✓ quando nada falta)."],
      ["Modelos", "Guarde modelos prontos (campos e formatos) e reutilize em novos trabalhos; faça backup em Configurações."],
      ["Configurações", "Tema claro/escuro, cor de destaque, densidade da tela inicial, formato de saída padrão e municípios do ITBI."]
    ],
    "Problemas comuns": [
      ["Campos pendentes", "No modo Simples, campo vazio não impede: a lista de pendências oferece Conferir mesmo assim. Valor fora do formato pede correção, com a opção Seguir assim mesmo. No modo Contrato todos os campos são necessários."],
      ["Botão Conferir dados desativado", "Falta nome, CPF, data, local, pasta de saída ou modelo; o rodapé diz quantos itens faltam. Use Revisar campos pendentes para ir direto a cada um."],
      ["PDF/A indisponível", "O Ghostscript vem com o Contracto; se faltar, a conclusão em PDF/A fica travada. Escolha PDF comum ou reinstale o Contracto."],
      ["RTF/DOC/DOCX não converte", "A conversão depende do Microsoft Word instalado."],
      ["Serviço local indisponível", "Feche e abra o Contracto. Se persistir, rode Diagnóstico e reparo em Configurações."]
    ]
  };
  const NUMERADAS = ["Passo a passo", "Documentos do cliente"];

  function abrir(depois) {
    const wrap = document.createElement("div");
    wrap.className = "guia";
    const abas = document.createElement("div");
    abas.className = "guia-abas";
    abas.setAttribute("role", "tablist");
    const painel = document.createElement("div");
    painel.className = "guia-painel";
    painel.setAttribute("role", "tabpanel");
    const botoes = [];
    function mostrar(nome) {
      botoes.forEach(b => b.setAttribute("aria-selected", String(b.dataset.aba === nome)));
      const atalhos = nome === "Dicas e atalhos";
      const novo = document.createElement(atalhos ? "dl" : "div");
      if (atalhos) novo.className = "guia-lista";
      GUIA[nome].forEach(([t, d], i) => {
        if (atalhos) {
          const dt = document.createElement("dt"), dd = document.createElement("dd");
          const k = document.createElement(i < 3 ? "kbd" : "strong"); k.textContent = t; dt.append(k); dd.textContent = d;
          novo.append(dt, dd);
          return;
        }
        const passo = document.createElement("div"); passo.className = "guia-passo";
        const n = document.createElement("span"); n.className = "guia-num"; n.setAttribute("aria-hidden", "true");
        // Seções sem ordem levam um ícone de verdade; um "?" em texto parecia ícone que não carregou.
        if (NUMERADAS.includes(nome)) n.textContent = String(i + 1); else n.append(window.ContractoUI.icone("warning"));
        const corpo = document.createElement("div"), st = document.createElement("strong"), p = document.createElement("p");
        st.textContent = t; p.textContent = d; corpo.append(st, p); passo.append(n, corpo); novo.append(passo);
      });
      painel.replaceChildren(novo);
    }
    Object.keys(GUIA).forEach(nome => {
      const b = document.createElement("button");
      b.type = "button"; b.dataset.aba = nome; b.textContent = nome; b.setAttribute("role", "tab");
      b.addEventListener("click", () => mostrar(nome));
      botoes.push(b); abas.append(b);
    });
    wrap.append(abas, painel);
    mostrar("Passo a passo");
    // A versão vive aqui (a seção Sobre saiu da Config).
    const versao = document.createElement("p");
    versao.className = "hint";
    versao.id = "versao-app";
    versao.textContent = "Consultando versão…";
    wrap.append(versao);
    // `depois` roda quando o guia acaba: pelo fim do tour ou ao fechar (inclusive X/Esc).
    let tour = false;
    window.ContractoUI.abrirModal("Ajuda — Guia do Contracto", wrap, [{ texto: "Fazer tour guiado", aoClicar: () => { tour = true; window.ContractoTour?.iniciar(depois); } }, { texto: "Fechar", primario: true }],
      depois && (() => setTimeout(() => { if (!tour) depois(); })));
    window.ContractoAPI?.request("GET", "/api/v1/health").then(r => {
      const el = document.getElementById("versao-app");
      if (!el) return;
      const sufixo = "100% local, sem telemetria. Termos de Uso, Privacidade e Avisos de Terceiros acompanham o aplicativo em docs/.";
      el.textContent = r.status === 200 && r.data?.version ? "Contracto v" + r.data.version + " — " + sufixo : sufixo;
    }).catch(() => {});
  }

  window.ContractoAjuda = {abrir};
})();
