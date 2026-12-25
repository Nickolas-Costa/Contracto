/* Modo Conversão: arquivos avulsos → PDF/PDF-A, sem perfis nem participantes. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const api = () => window.ContractoAPI, ui = () => window.ContractoUI;
  const online = () => window.ContractoApp?.pronto() || false;
  let arquivos = [], outputId = null, active = null, prog = null, timer = null,
      polling = false, failures = 0, sending = false, bound = false, caps = null,
      formatoPadrao = null, formatoEscolhido = false, sincronizarFormato = null;

  // Mesma regra do backend (nomes_saida); vazio mantém o nome original.
  const NOME_VALIDO = /^[\w\-. ]{1,100}$/;

  function status(state, message, detail) {
    // Sem pill na toolbar (foto 1): andamento em toast/modal + estado local.
    $("conversao-estado").dataset.state = state;
    $("conversao-status").textContent = message;
    $("conversao-detalhe").textContent = detail || "";
  }

  // Sem Word, RTF/DOC/DOCX falhariam só no fim (GAP-04).
  const precisaWord = a => caps && !caps.word && !/\.pdf$/i.test(a.name);
  function atualizar() {
    const formato = $("conversao-formato").value;
    const nomeOk = arquivos.every(a => !a.nome || NOME_VALIDO.test(a.nome));
    $("btn-converter").disabled = !online() || sending || !!active || !arquivos.length || !outputId || !nomeOk || arquivos.some(precisaWord);
    $("btn-conversao-pasta").disabled = !online() || !!active;
    $("btn-conversao-cancelar").hidden = !active;
    $("conversao-formato").disabled = !!active;
    $("drop-conversao").classList.toggle("ocupado", !!active);
    const optPDFA = $("conversao-formato").querySelector('[value="PDF/A-2b"]');
    if (optPDFA) optPDFA.disabled = !caps?.ghostscript;
    // Padrão = Configurações; só vale enquanto o usuário não escolheu aqui.
    if (!formatoEscolhido && formatoPadrao)
      $("conversao-formato").value = formatoPadrao === "PDF/A-2b" && caps?.ghostscript ? "PDF/A-2b" : "PDF";
    sincronizarFormato?.();
    $("conversao-formato-nota").textContent = caps?.ghostscript
      ? "PDF/A disponível para arquivamento."
      : "PDF comum disponível. PDF/A requer Ghostscript nesta instalação.";
  }

  function renderLista() {
    const box = $("lista-conversao");
    box.replaceChildren();
    if (!arquivos.length) {
      const vazio = document.createElement("p");
      vazio.className = "hint";
      vazio.textContent = "Nenhum arquivo ainda. Arraste PDF, RTF, DOC ou DOCX para cá, ou use o botão acima.";
      box.append(vazio);
    }
    arquivos.forEach((a, i) => {
      const row = document.createElement("div");
      row.className = "documento-linha";
      const info = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = a.name;
      const detail = document.createElement("p");
      detail.className = "hint";
      detail.textContent = precisaWord(a) ? "Precisa do Microsoft Word, que não foi encontrado. Remova este arquivo para converter os outros." : "Original preservado";
      const novo = document.createElement("input");
      novo.className = "documento-nome";
      novo.autocomplete = "off";
      novo.value = a.nome || "";
      novo.placeholder = "Novo nome (opcional)";
      novo.disabled = !!active;
      novo.setAttribute("aria-label", "Novo nome para " + a.name);
      novo.addEventListener("input", () => {
        a.nome = novo.value.trim();
        if (a.nome && !NOME_VALIDO.test(a.nome)) novo.setAttribute("aria-invalid", "true");
        else novo.removeAttribute("aria-invalid");
        atualizar();
      });
      info.append(name, detail, novo);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn btn-secondary btn-sm";
      remove.textContent = "Remover"; remove.prepend(window.ContractoUI.icone("trash"));
      remove.setAttribute("aria-label", "Remover " + a.name);
      remove.disabled = !!active;
      remove.addEventListener("click", () => {
        if (active) return;
        arquivos.splice(i, 1);
        renderLista();
        atualizar();
      });
      row.append(info, remove);
      box.append(row);
    });
  }

  function adicionar(r) {
    // Resposta do seletor nativo ou do arrasto: só IDs autorizados e nomes.
    const ids = r.selection_ids || (r.selection_id ? [r.selection_id] : []);
    const nomes = r.names || (r.name ? [r.name] : []);
    if (!ids.length) { ui().toast("Não foi possível anexar os arquivos.", "error"); return; }
    ids.forEach((id, i) => {
      if (!arquivos.some(a => a.selection_id === id) && arquivos.length < 20)
        arquivos.push({ selection_id: id, name: nomes[i] || "Documento" });
    });
    if (r.rejected) ui().toast(r.rejected === 1 ? "1 arquivo ignorado: use PDF, RTF, DOC ou DOCX." : r.rejected + " arquivos ignorados: use PDF, RTF, DOC ou DOCX.", "warning");
    renderLista();
    atualizar();
  }

  async function anexar() {
    if (active || !online()) return;
    try {
      const r = await api().selectDocuments();
      if (r.cancelled) return;
      adicionar(r);
    } catch (_) { ui().toast("Não foi possível abrir a janela de seleção. Tente de novo.", "error"); }
  }

  // Shell Tauri: o arrasto nativo não gera eventos HTML5, então ele informa a posição (x, y em px do
  // documento) para o destaque da zona; sem x (shell que já filtra pela zona) vale sempre.
  function dentro(x, y) {
    const r = $("drop-conversao").getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  function arrastar(x, y) {
    $("drop-conversao").classList.toggle("arrastando", x !== undefined && dentro(x, y));
  }

  function receberArrasto(r, x, y) {
    // Chamado pelo shell nativo depois do drop (o caminho nunca chega ao JS).
    arrastar();
    if (x !== undefined && !dentro(x, y)) return;
    if (active || !r) return;
    adicionar(r);
  }

  function novoRequestId() {
    const rid = new Uint8Array(16);
    try { crypto.getRandomValues(rid); }
    catch (_) { for (let i = 0; i < 16; i++) rid[i] = Math.floor(Math.random() * 256); }
    return [...rid].map(b => b.toString(16).padStart(2, "0")).join("");
  }

  async function converter() {
    if (sending || active || !online() || !arquivos.length || !outputId) return;
    const formato = $("conversao-formato").value;
    if (formato === "PDF/A-2b" && !caps?.ghostscript) { ui().toast("PDF/A requer Ghostscript.", "error"); return; }
    if (!arquivos.every(a => !a.nome || NOME_VALIDO.test(a.nome))) {
      ui().toast("Nome inválido: use letras, números, espaços, ponto ou hífen (máx. 100).", "warning");
      return;
    }
    const payload = { file_ids: arquivos.map(a => a.selection_id), output_id: outputId,
                      format: formato, request_id: novoRequestId() };
    if (arquivos.some(a => a.nome)) payload.nomes_saida = arquivos.map(a => a.nome || "");
    sending = true;
    prog = ui().abrirProgresso("Convertendo arquivos", { aoCancelar: cancelar });
    prog.atualizar("Enviando…", "Preparando a conversão.");
    atualizar();
    try {
      const r = await api().request("POST", "/api/v1/jobs/convert", payload);
      if (r.status === 202) {
        active = { job_id: r.data.job_id, inicio: Date.now() };
        failures = 0;
        prog.atualizar("Conversão agendada…", "Aguardando o serviço local.");
        poll();
      } else {
        fecharProgresso();
        ui().toast(r.data?.message || "Não foi possível iniciar a conversão.", "error");
      }
    } catch (_) {
      fecharProgresso();
      ui().toast("Serviço local indisponível. Feche e abra o Contracto.", "error");
    } finally { sending = false; atualizar(); }
  }

  function fecharProgresso() { prog?.fechar(); prog = null; }

  async function poll() {
    if (!active || polling) return;
    polling = true;
    try {
      const r = await api().getJob(active.job_id);
      failures = 0;
      if (!active) return;
      if (r.status === 200) {
        const job = r.data;
        if (["queued", "running", "sending"].includes(job.status)) {
          const seg = Math.round((Date.now() - active.inicio) / 1000);
          const feitos = job.completed || 0;
          prog?.atualizar(job.message || "Convertendo…",
                 (job.total ? "Arquivo " + Math.min(feitos + 1, job.total) + " de " + job.total : "") +
                 (seg >= 3 ? " · " + seg + " s" : "") +
                 (seg >= 20 ? ". Ainda trabalhando: PDF/A e arquivos grandes podem demorar um pouco." : ""),
                 feitos ? Math.round(100 * feitos / Math.max(1, job.total || 100)) : null);
        } else if (job.status === "completed") {
          fecharProgresso();
          const id = active.job_id;
          api().notificarSeAusente?.(id);
          active = null; // antes de desenhar: falha ao desenhar a lista não pode prender a tela em "Convertendo…"
          try { mostrarResultados(job); } catch (_) { ui().toast("Conversão concluída, mas a lista de arquivos não pôde ser exibida.", "warning"); }
          status("completed", "Conversão concluída.", "Arquivos salvos na pasta de destino.");
          ui().abrirModal("Conversão concluída", ((n) => n === 1 ? "1 arquivo convertido" : n + " arquivos convertidos")((job.file_ids || []).length) + " para " + $("conversao-formato").value + ".", [
            { texto: "Abrir pasta", primario: true, aoClicar: async () => {
              try { const o = await api().openResult(id); if (!o.ok) ui().toast("Não foi possível abrir a pasta. Confira se ela ainda existe.", "error"); }
              catch (_) { ui().toast("Não foi possível abrir a pasta. Confira se ela ainda existe.", "error"); }
            }},
            { texto: "Fechar" }
          ]);
        } else if (job.status === "failed") {
          api().notificarSeAusente?.(active.job_id);
          fecharProgresso();
          active = null;
          const msg = job.error?.message || "A conversão não terminou. Confira o arquivo e tente de novo.";
          status("failed", "Não foi possível concluir.", msg);
          ui().toast(msg, "error", 8000);
          if (/Word/i.test(msg)) ui().toast("A conversão precisa do Microsoft Word instalado.", "error", 0);
        } else if (job.status === "cancelled") {
          fecharProgresso();
          active = null;
          status("cancelled", "Conversão cancelada.", "Nenhum arquivo foi alterado.");
          ui().toast("Conversão cancelada.", "warning");
        }
      } else if (r.status === 404) {
        failures++;
        fecharProgresso();
        status("uncertain", "Estado incerto.", "O andamento se perdeu porque o serviço local reiniciou. Confira a pasta de saída e converta de novo se faltar algum arquivo.");
      } else { failures++; }
    } catch (_) { failures++; }
    finally {
      polling = false;
      atualizar();
      if (active && failures >= 5 && prog) {
        fecharProgresso(); // sem resposta do servidor local: não deixa a tela bloqueada
        ui().toast("Conexão com o serviço local interrompida. A conversão pode ter terminado: confira a pasta de destino.", "error", 0);
      }
      if (active) timer = setTimeout(poll, failures > 2 ? 3000 : 2000);
    }
  }

  function mostrarResultados(job) {
    const box = $("conversao-resultados");
    box.replaceChildren();
    (job.files || []).forEach((f) => {
      const row = document.createElement("div");
      row.className = "result-row";
      const info = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = f.name;
      const detail = document.createElement("p");
      detail.className = "hint";
      detail.textContent = Math.max(1, Math.ceil((f.size_bytes || 0) / 1024)) + " KB";
      info.append(name, detail);
      const btn = document.createElement("button");
      btn.className = "btn btn-secondary";
      btn.type = "button";
      btn.textContent = "Visualizar"; btn.prepend(window.ContractoUI.icone("eye"));
      btn.setAttribute("aria-label", "Visualizar " + f.name);
      btn.addEventListener("click", () => window.ContractoEtapa2 && visualizarViaEtapa2(f));
      row.append(info, btn);
      box.append(row);
    });
    const abrir = $("btn-conversao-abrir");
    abrir.hidden = false;
    abrir.onclick = async () => {
      try { const o = await api().openResult(job.job_id); if (!o.ok) ui().toast("Não foi possível abrir a pasta. Confira se ela ainda existe.", "error"); }
      catch (_) { ui().toast("Não foi possível abrir a pasta. Confira se ela ainda existe.", "error"); }
    };
  }

  async function visualizarViaEtapa2(f) {
    try {
      const r = await api().getFile(f.file_id);
      if (!r.ok) { ui().toast("Não foi possível mostrar a pré-visualização. Use Abrir no leitor padrão.", "error"); return; }
      const url = URL.createObjectURL(r.blob);
      const panel = document.createElement("div");
      panel.className = "viewer-panel";
      const frame = document.createElement("iframe");
      frame.className = "pdf-preview";
      frame.title = "Pré-visualização de " + f.name;
      frame.src = url;
      panel.append(frame);
      ui().abrirModal("Visualização — " + f.name, panel, [
        { texto: "Abrir no leitor padrão", manter: true, aoClicar: async () => {
          try { const o = await api().openFile(f.file_id); if (!o.ok) ui().toast("Não foi possível abrir no leitor padrão. Confira se há um leitor de PDF instalado.", "error"); }
          catch (_) { ui().toast("Não foi possível abrir no leitor padrão. Confira se há um leitor de PDF instalado.", "error"); }
        } },
        { texto: "Expandir", manter: true, aoClicar: ui().alternarExpansao },
        { texto: "Fechar", primario: true }
      ],
        () => URL.revokeObjectURL(url));
      document.querySelector(".modal")?.classList.add("modal-viewer");
    } catch (_) { ui().toast("Não foi possível mostrar a pré-visualização. Use Abrir no leitor padrão.", "error"); }
  }

  async function cancelar() {
    if (!active || !online()) return;
    try {
      const r = await api().request("POST", "/api/v1/jobs/" + active.job_id + "/cancel", {});
      if (r.status === 200) ui().toast("Cancelamento enviado.", "info");
      else ui().toast("Não foi possível cancelar.", "error");
    } catch (_) { ui().toast("Não foi possível cancelar. Tente de novo.", "error"); }
  }

  async function carregarCapacidades() {
    try {
      // Formato padrão das Configurações (pode ter mudado desde a última visita).
      const s = await api().getSettings?.();
      formatoPadrao = s?.data?.formato_saida || null;
    } catch (_) { /* sem Config, vale PDF */ }
    try {
      caps = await api().getCapabilities();
      // Só o que falta (ESC-06): com tudo instalado, a linha fica vazia.
      $("conversao-capacidades").textContent = [!caps.word && "RTF, DOC e DOCX precisam do Microsoft Word, que não foi encontrado.",
        !caps.ghostscript && "PDF/A precisa do Ghostscript, que não foi encontrado."].filter(Boolean).join(" ");
    } catch (_) {
      caps = { pdf: true, word: false, ghostscript: false };
      $("conversao-capacidades").textContent = "Conversão indisponível: o serviço local não respondeu. Feche e abra o Contracto.";
    }
    renderLista();
    atualizar();
  }

  function ligar() {
    if (bound) return;
    bound = true;
    const btnModo = $("modo-conversao");
    if (btnModo && !btnModo.dataset.ligado) {
      btnModo.dataset.ligado = "1";
      btnModo.addEventListener("click", () => {
        ["modo-simples", "modo-contrato"].forEach(id => $(id)?.removeAttribute("aria-current"));
        btnModo.setAttribute("aria-current", "page");
        try { localStorage.setItem("contracto-modo", "conversao"); } catch (_) {}
        ui().mostrarTela("conversao");
        carregarCapacidades();
      });
    }
    const drop = $("drop-conversao");
    drop.addEventListener("click", anexar);
    drop.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); anexar(); }
    });
    // O caminho do arquivo arrastado só existe no shell nativo, que o autoriza e
    // chama receberArrasto(); aqui só o efeito visual e o bloqueio da navegação.
    ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.add("arrastando");
    }));
    ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.remove("arrastando");
    }));
    // Soltar fora da zona não pode navegar a janela para o arquivo.
    ["dragover", "drop"].forEach(ev => document.addEventListener(ev, (e) => e.preventDefault()));
    $("btn-converter").addEventListener("click", converter);
    $("btn-conversao-cancelar").addEventListener("click", cancelar);
    $("btn-conversao-limpar").addEventListener("click", () => {
      if (active) return;
      arquivos = [];
      $("conversao-resultados").replaceChildren();
      $("btn-conversao-abrir").hidden = true;
      status("idle", "Nenhuma conversão", "Selecione ao menos um arquivo e a pasta de saída.");
      renderLista();
      atualizar();
    });
    $("btn-conversao-pasta").addEventListener("click", async () => {
      if (active) return;
      try {
        const r = await api().selectOutput();
        if (r.cancelled) return;
        if (r.selection_id) {
          outputId = r.selection_id;
          $("conversao-pasta").value = r.name || "Pasta selecionada";
          atualizar();
        } else ui().toast("Não foi possível selecionar a pasta.", "error");
      } catch (_) { ui().toast("Não foi possível abrir a janela de seleção. Tente de novo.", "error"); }
    });
    sincronizarFormato = ui().segmentar?.($("conversao-formato"), "Formato de saída");
    $("conversao-formato").addEventListener("change", () => { formatoEscolhido = true; atualizar(); });
    document.addEventListener("DOMContentLoaded", carregarCapacidades);
    if (document.readyState !== "loading") carregarCapacidades();
    try { if (localStorage.getItem("contracto-modo") === "conversao") btnModo?.click(); } catch (_) {}
  }

  window.ContractoConversao = { ligar, receberArrasto, arrastar, atualizar: () => { renderLista(); atualizar(); } };
})();
