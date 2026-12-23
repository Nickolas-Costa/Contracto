/* Bootstrap recuperável; ligação dos eventos é independente da conexão. */
(function () {
  "use strict";
  let ligado = false, conectando = null, timer = null, retryTimer = null, pronto = false;
  let tentativas = 0, erroDeConexaoExibido = false, atualizacaoAgendada = false;
  function conexao(ok, mensagem) {
    pronto = ok;
    if (ok) document.getElementById("splash")?.setAttribute("hidden", "");
    const el = document.getElementById("conexao");
    if (el) {
      el.textContent = mensagem;
      el.dataset.estado = ok ? "pronto" : "falha";
    }
    window.ContractoEtapa1?.atualizar();
    window.ContractoEtapa2?.atualizar();
  }

  function agendarReconexao() {
    clearTimeout(retryTimer);
    // O shell e a API são criados no mesmo processo. Uma espera progressiva
    // cobre a corrida de boot sem gerar loops síncronos ou dezenas de toasts.
    const espera = Math.min(1000 * (2 ** Math.min(tentativas, 4)), 10000);
    tentativas += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      iniciar();
    }, espera);
  }
  function falhaConexao() {
    conexao(false, "Indisponível");
    // O boot normal não é erro para o usuário. Só informe se a API continuar
    // indisponível após as tentativas iniciais, e uma única vez.
    const splash = document.getElementById("splash-texto");
    if (splash && tentativas >= 1) splash.textContent = "Ainda iniciando o serviço local…";
    if (tentativas >= 3 && !erroDeConexaoExibido) {
      erroDeConexaoExibido = true;
      window.ContractoUI?.toast("Não foi possível conectar ao serviço local. Feche e abra o Contracto novamente.", "error", 0);
    }
    agendarReconexao();
  }
  // Uma vez por sessão, com atraso para não pesar na abertura; falhas ficam em silêncio.
  function agendarVerificacaoAtualizacao() {
    if (atualizacaoAgendada) return;
    atualizacaoAgendada = true;
    setTimeout(async () => {
      try {
        const s = await window.ContractoAPI.request("GET", "/api/v1/settings");
        if (s.status === 200 && s.data && s.data.verificar_atualizacoes !== false) await window.ContractoUI.atualizacaoAoAbrir();
      } catch (_) { /* offline ou sem suporte: sem aviso */ }
    }, 8000);
  }
  async function finalizarArranque() {
    if (conectando) return conectando;
    clearTimeout(timer);
    conectando = (async () => {
      try {
        const r = await window.ContractoAPI.request("GET", "/api/v1/health");
        if (r.status !== 200) { falhaConexao(); return false; }
        try {
          const caps = await window.ContractoAPI.request("GET", "/api/v1/capabilities");
          if (caps.status === 200 && window.ContractoEtapa2) window.ContractoEtapa2.capacidades(caps.data);
        } catch (_) { /* sem capacidades: PDF/A segue desativado por segurança */ }
        // A conexão foi confirmada. A partir daqui, falhas da interface não
        // podem reiniciar a ponte HTTP nem se passar por erro de backend.
        conexao(true, "Pronto.");
        agendarVerificacaoAtualizacao();
        tentativas = 0;
        erroDeConexaoExibido = false;
        clearTimeout(retryTimer);
        retryTimer = null;
        try {
          if (window.ContractoUI && window.ContractoUI.sincronizarTemaBackend) {
            window.ContractoUI.sincronizarTemaBackend().catch(() => {});
          }
        } catch (_) {}
        try {
          if (!ligado) {
            ligado = true;
            window.ContractoEtapa2.ligar();
            window.ContractoEtapa1.ligar();
            if (window.ContractoConversao) window.ContractoConversao.ligar();
            if (window.ContractoLeitura) window.ContractoLeitura.ligar();
            if (window.ContractoRecentes) { window.ContractoRecentes.ligar(); window.ContractoRecentes.abrirPendentes(); }
          } else {
            // Fase 0: chamadas defensivas — se um módulo ainda não expuser
            // reconectar (cache antigo), atualiza em vez de quebrar o boot.
            if (window.ContractoEtapa1?.reconectar) await window.ContractoEtapa1.reconectar();
            else window.ContractoEtapa1?.atualizar?.();
            if (window.ContractoEtapa2?.reconectar) window.ContractoEtapa2.reconectar();
            else window.ContractoEtapa2?.atualizar?.();
          }
        } catch (_) {
          window.ContractoUI?.toast("A interface não pôde ser inicializada corretamente. Feche e abra o Contracto novamente.", "error", 0);
          return false;
        }
        return true;
      } catch (_) { falhaConexao(); return false; }
    })();
    try { return await conectando; } finally { conectando = null; }
  }
  function iniciar() {
    window.ContractoUI.aplicarTemaInicial();
    if (conectando) return conectando;
    clearTimeout(retryTimer);
    retryTimer = null;
    conexao(false, "Conectando…");
    clearTimeout(timer);
    if (window.ContractoAPI.disponivel()) return finalizarArranque();

    const interval = setInterval(() => {
      if (window.ContractoAPI.disponivel()) {
        clearInterval(interval);
        clearTimeout(timer);
        finalizarArranque();
      }
    }, 50);

    timer = setTimeout(() => {
      clearInterval(interval);
      falhaConexao();
    }, 15000);
  }
  window.ContractoApp = { iniciar, verificar: finalizarArranque, pronto: () => pronto, falha: falhaConexao };
  window.ContractoAPI.aoPronto(finalizarArranque);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
