/* Tela Perfis: lista por modo, CRUD, importação/exportação e backup (ADR 0020).
 * O estado do catálogo continua na Etapa 1; aqui só chega pelo contexto de `iniciar`. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  let ctx = null;
  let carga = 0, ativo = "";
  const nomeExibicao = (p) => ctx.nomeExibicao(p);

  function carregarTelaPerfis() {
    // Ligue a busca antes da atualização assíncrona. O catálogo já pode estar
    // em memória quando a tela abre; nesse caso o usuário consegue digitar
    // antes da resposta HTTP terminar.
    const search = $("buscar-perfis");
    if (search) search.oninput = renderProfilesManagement;
    if (ctx.catalogo() && ctx.catalogo().length) {
      renderProfilesManagement();
    }
    const minha = ++carga;
    const config = Promise.resolve(window.ContractoAPI.getSettings?.()).catch(() => null);
    return Promise.all([window.ContractoAPI.getProfiles(), config]).then(([r, cfg]) => {
      // Resposta de uma carga antiga não pode sobrescrever o catálogo mais novo.
      if (minha === carga && r.status === 200 && Array.isArray(r.data)) {
        ativo = cfg?.data?.perfil_ativo || "";
        ctx.definirCatalogo(r.data);
        renderProfilesManagement();
        // CRUD na aba Perfis também atualiza a Etapa 1 sem perder a seleção.
        ctx.aoAtualizarCatalogo();
      }
    });
  }

  function renderProfilesManagement() {
    const container = $("lista-perfis");
    if (!container) return;
    container.replaceChildren();

    const search = $("buscar-perfis");
    const termo = (search?.value || "").trim().toLowerCase();

    // Qualquer modo que não seja simples conta como contrato (mesmo critério do badge e do backend).
    const modoDe = p => ((p.modo_fluxo || p.mode) === "formulario_simples" ? "formulario_simples" : "contrato");
    const rotuloModo = { formulario_simples: "Modo Simples", contrato: "Modo Contrato" };
    const filtrados = ctx.catalogo().filter(p => {
      if (!termo) return true;
      const nome = (p.nome || p.name || "").toLowerCase();
      const modo = ((p.modo_fluxo || p.mode || "") + " " + rotuloModo[modoDe(p)] + " " + (modoDe(p) === "contrato" ? "completo" : "formulário")).toLowerCase();
      const desc = (p.descricao || "").toLowerCase();
      return nome.includes(termo) || modo.includes(termo) || desc.includes(termo);
    });

    const vazio = $("perfis-vazio");
    if (vazio) vazio.hidden = filtrados.length > 0;

    const grupos = {};
    Object.keys(rotuloModo).forEach(chave => {
      const itens = filtrados.filter(p => modoDe(p) === chave);
      if (!itens.length) return;
      const sec = document.createElement("details");
      sec.open = true;
      sec.className = "perfis-grupo";
      sec.setAttribute("aria-labelledby", "perfis-grupo-" + chave);
      const sum = document.createElement("summary");
      const h = document.createElement("h3");
      h.id = "perfis-grupo-" + chave;
      h.className = "perfis-grupo-titulo";
      h.textContent = rotuloModo[chave];
      const n = document.createElement("span");
      n.className = "seletor-count";
      n.textContent = " (" + itens.length + ")";
      h.append(n);
      sum.append(h);
      sec.append(sum);
      container.append(sec);
      grupos[chave] = sec;
    });

    filtrados.forEach(p => {
      const nome = p.nome || p.name;
      const card = document.createElement("div");
      card.className = "profile-item-card";

      const texto = document.createElement("div");
      texto.className = "profile-item-texto";
      const titleGroup = document.createElement("div");
      titleGroup.className = "profile-item-title";
      const title = document.createElement("h4");
      title.textContent = nomeExibicao({ name: nome, nome }) || p.profile_id;
      const badge = document.createElement("span");
      badge.className = "profile-badge";
      badge.textContent = modoDe(p) === "formulario_simples" ? "Simples" : "Contrato";
      titleGroup.append(title, badge);
      if (ativo && nome === ativo) {
        const on = document.createElement("span");
        on.className = "profile-badge profile-badge-ativo";
        on.textContent = "Ativo";
        titleGroup.append(on);
      }
      const details = document.createElement("p");
      details.className = "hint profile-item-meta";
      // Mesma contagem do Editar: data e local de assinatura não contam (VIS-16).
      const campos = (p.campos_entrada || p.fields || []).filter(c => !["data_assinatura", "local_assinatura"].includes(c.id));
      const maxPart = p.max_participantes || 4;
      details.textContent = `${campos.length === 1 ? "1 campo" : campos.length + " campos"} · ${p.formato_saida || "PDF/A-2b"} · ${maxPart === 1 ? "1 participante" : "até " + maxPart + " participantes"}`;
      texto.append(titleGroup, details);

      const actionsGroup = document.createElement("div");
      actionsGroup.className = "profile-actions";
      const btnEdt = document.createElement("button");
      btnEdt.type = "button";
      btnEdt.className = "btn btn-secondary btn-sm";
      btnEdt.textContent = "Editar"; btnEdt.prepend(window.ContractoUI.icone("edit"));
      btnEdt.addEventListener("click", () => editarPerfilModal(p));
      // Mesmo menu ⋯ dos modelos (formularios.js): fecha ao clicar fora e com Esc.
      const menu = document.createElement("details");
      menu.className = "profile-menu form-menu";
      const sum = document.createElement("summary");
      sum.className = "btn btn-secondary btn-sm";
      sum.append(window.ContractoUI.icone("more"));
      sum.setAttribute("aria-label", "Mais ações de " + nome);
      sum.setAttribute("aria-haspopup", "true");
      sum.setAttribute("aria-expanded", "false");
      menu.addEventListener("toggle", () => sum.setAttribute("aria-expanded", String(menu.open)));
      menu.append(sum);
      const menuBox = document.createElement("div");
      menuBox.className = "profile-menu-box";
      const acoes = [["Duplicar", () => duplicarPerfilModal(p), "copy"], ["Exportar", () => exportarPerfilModal(p), "download"], ["Excluir", () => excluirPerfilModal(p), "trash"]];
      if (nome !== ativo) acoes.unshift(["Ativar", () => ativarPerfil(nome), "check"]);
      acoes.forEach(([rot, fn, ico]) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "btn btn-secondary btn-sm";
        b.textContent = rot; b.prepend(window.ContractoUI.icone(ico));
        if (rot === "Excluir") { b.classList.add("btn-danger"); menuBox.append(Object.assign(document.createElement("hr"), {className: "menu-divisoria"})); }
        b.addEventListener("click", () => { menu.open = false; fn(); });
        menuBox.append(b);
      });
      menu.append(menuBox);
      actionsGroup.append(btnEdt, menu);

      card.append(texto, actionsGroup);
      // Dentro do modo, as mesmas categorias do popup de formulários.
      const categoria = p.categoria || p.category || "Meus modelos";
      let sub = [...grupos[modoDe(p)].querySelectorAll(".perfis-subgrupo")].find(s => s.dataset.categoria === categoria);
      if (!sub) {
        sub = document.createElement("section");
        sub.className = "perfis-subgrupo"; sub.dataset.categoria = categoria;
        const t = document.createElement("h4"); t.className = "perfis-subgrupo-titulo"; t.textContent = categoria;
        sub.append(t);
        grupos[modoDe(p)].append(sub);
      }
      sub.append(card);
    });
    // Uma categoria só no modo: o título repetiria o do grupo.
    container.querySelectorAll(".perfis-grupo").forEach(g => {
      const subs = g.querySelectorAll(".perfis-subgrupo");
      if (subs.length === 1) subs[0].querySelector(".perfis-subgrupo-titulo").hidden = true;
    });
  }

  function duplicarPerfilModal(p) {
    const nomeAtual = p.nome || p.name;
    const wrap = document.createElement("div");
    const dica = document.createElement("p");
    dica.className = "hint";
    dica.textContent = `Digite o nome para a cópia do modelo "${nomeAtual}":`;
    const campo = document.createElement("div");
    campo.className = "field";
    campo.style.marginTop = "10px";
    const rotulo = document.createElement("label");
    rotulo.htmlFor = "dup-nome-input";
    rotulo.textContent = "Novo nome";
    const entrada = document.createElement("input");
    entrada.id = "dup-nome-input";
    entrada.autocomplete = "off";
    entrada.value = nomeAtual + " (cópia)";
    campo.append(rotulo, entrada);
    wrap.append(dica, campo);
    window.ContractoUI.abrirModal("Duplicar modelo", wrap, [
      { texto: "Cancelar", primario: false },
      {
        texto: "Duplicar",
        primario: true,
        aoClicar: async () => {
          const novoNome = wrap.querySelector("#dup-nome-input").value.trim();
          if (!novoNome) return;
          const r = await window.ContractoAPI.duplicateProfile(nomeAtual, novoNome);
          if (r.status === 200 || r.status === 201) {
            window.ContractoUI.toast(`Modelo "${novoNome}" criado.`, "success");
            await carregarTelaPerfis();
          } else {
            window.ContractoUI.toast(r.data?.message || "Erro ao duplicar modelo.", "error");
          }
        }
      }
    ]);
  }

  function excluirPerfilModal(p) {
    const nome = p.nome || p.name;
    window.ContractoUI.abrirModal("Excluir modelo", `Deseja realmente excluir o modelo "${nome}"? Esta ação não pode ser desfeita.`, [
      { texto: "Cancelar", primario: false },
      {
        texto: "Excluir definitivamente",
        perigo: true,
        aoClicar: async () => {
          const r = await window.ContractoAPI.deleteProfile(nome);
          if (r.status === 200) {
            window.ContractoUI.toast(`Modelo "${nome}" excluído.`, "success");
            await carregarTelaPerfis();
          } else {
            window.ContractoUI.toast(r.data?.message || "Não foi possível excluir o modelo.", "error");
          }
        }
      }
    ]);
  }

  function exportarPerfilModal(p) {
    const jsonStr = JSON.stringify(p, null, 2);
    const wrap = document.createElement("div");
    const dica = document.createElement("p");
    dica.className = "hint";
    dica.textContent = `Copie o JSON do modelo "${p.nome || p.name}":`;
    const campo = document.createElement("div");
    campo.className = "field";
    campo.style.marginTop = "10px";
    const area = document.createElement("textarea");
    area.id = "json-export-area";
    area.rows = 12;
    area.readOnly = true;
    area.style.fontFamily = "monospace";
    area.style.fontSize = "0.85rem";
    area.value = jsonStr;
    campo.append(area);
    wrap.append(dica, campo);
    window.ContractoUI.abrirModal("Exportar modelo", wrap, [
      {
        texto: "Salvar .json",
        primario: true,
        aoClicar: async () => {
          const nome = p.nome || p.name;
          try {
            const r = await window.ContractoAPI.exportProfile(nome);
            if (r.cancelled) return;
            if (r.ok) window.ContractoUI.toast(`Modelo "${nome}" salvo em .json.`, "success");
            else window.ContractoUI.toast("Não foi possível salvar o arquivo.", "error");
          } catch (_) { window.ContractoUI.toast("Não foi possível salvar o arquivo. Tente de novo.", "error"); }
        }
      },
      {
        texto: "Copiar JSON",
        primario: false,
        aoClicar: () => {
          const area = wrap.querySelector("#json-export-area");
          area.select();
          navigator.clipboard.writeText(jsonStr);
          window.ContractoUI.toast("JSON copiado para a área de transferência.", "success");
        }
      },
      { texto: "Fechar", primario: false }
    ]);
  }

  function novoPerfilModal() {
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="field-grid">
        <div class="field">
          <label for="novo-nome">Nome do modelo</label>
          <input id="novo-nome" placeholder="Ex.: Novo formulário" autocomplete="off">
        </div>
        <div class="field">
          <label for="novo-modo">Modo de fluxo</label>
          <select id="novo-modo">
            <option value="contrato">Contrato Completo</option>
            <option value="formulario_simples">Formulário Simples</option>
          </select>
        </div>
        <div class="field">
          <label for="novo-formato">Formato de saída</label>
          <select id="novo-formato">
            <option value="PDF/A-2b">PDF/A-2b</option>
            <option value="PDF">PDF Simples</option>
          </select>
        </div>
        <div class="field">
          <label for="novo-max">Máx. participantes</label>
          <input id="novo-max" type="number" min="1" max="4" value="4">
        </div>
      </div>
    `;
    window.ContractoUI.abrirModal("Criar novo modelo", wrap, [
      { texto: "Cancelar", primario: false },
      {
        texto: "Salvar modelo",
        primario: true,
        aoClicar: async () => {
          const nome = wrap.querySelector("#novo-nome").value.trim();
          const modo = wrap.querySelector("#novo-modo").value;
          const formato = wrap.querySelector("#novo-formato").value;
          const maxPart = parseInt(wrap.querySelector("#novo-max").value || "4", 10);
          if (!nome) {
            window.ContractoUI.toast("Informe o nome do modelo.", "warning");
            return;
          }
          const dados = { nome, modo_fluxo: modo, formato_saida: formato, max_participantes: maxPart, campos_entrada: [] };
          const r = await window.ContractoAPI.createProfile(dados);
          if (r.status === 200 || r.status === 201) {
            window.ContractoUI.toast(`Modelo "${nome}" criado.`, "success");
            await carregarTelaPerfis();
          } else {
            window.ContractoUI.toast(r.data?.message || "Erro ao criar modelo.", "error");
          }
        }
      }
    ]);
  }

  function importarPerfilModal() {
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div class="field">
        <label for="import-json-area">Ou cole o conteúdo do arquivo .json do modelo</label>
        <textarea id="import-json-area" rows="10" placeholder='{ "nome": "Novo modelo", "modo_fluxo": "contrato", ... }'></textarea>
      </div>
    `;
    window.ContractoUI.abrirModal("Importar modelo JSON", wrap, [
      {
        texto: "Escolher arquivo .json",
        primario: true,
        aoClicar: async () => {
          try {
            const r = await window.ContractoAPI.importProfile();
            if (r.cancelled) return;
            if (r.ok) {
              window.ContractoUI.toast(`Modelo "${r.nome}" importado.`, "success");
              await ctx.recarregarCatalogo();
              await carregarTelaPerfis();
            } else {
              window.ContractoUI.toast("Arquivo inválido: selecione um .json de modelo.", "error");
            }
          } catch (_) { window.ContractoUI.toast("Não foi possível importar o arquivo. Tente de novo.", "error"); }
        }
      },
      { texto: "Cancelar", primario: false },
      {
        texto: "Importar texto colado",
        primario: true,
        aoClicar: async () => {
          const text = wrap.querySelector("#import-json-area").value.trim();
          if (!text) return;
          try {
            const parsed = JSON.parse(text);
            const r = await window.ContractoAPI.createProfile(parsed);
            if (r.status === 200 || r.status === 201) {
              window.ContractoUI.toast(`Modelo "${parsed.nome || 'Importado'}" importado.`, "success");
              await carregarTelaPerfis();
            } else {
              window.ContractoUI.toast(r.data?.message || "Não foi possível importar: o arquivo não é um modelo do Contracto (.json).", "error");
            }
          } catch (e) {
            window.ContractoUI.toast("JSON inválido: " + e.message, "error");
          }
        }
      }
    ]);
  }

  function editarPerfilModal(p) {
    const jsonStr = JSON.stringify(p, null, 2);
    const wrap = document.createElement("div");
    const dica = document.createElement("p");
    dica.className = "hint";
    dica.textContent = `O que o modelo "${p.nome || p.name}" pede e gera. Ajuste nome, formato e participantes aqui.`;
    // Fase 3: cabeçalho estruturado (identificação/modo/formato/participantes)
    // para não exigir JSON em ajustes simples; mesclado ao salvar.
    const grade = document.createElement("div");
    grade.className = "field-grid";
    grade.style.marginTop = "10px";
    const modos = [["contrato", "Contrato Completo"], ["formulario_simples", "Formulário Simples"]];
    const modoAtual = p.modo_fluxo || p.mode || "contrato";
    if (!modos.some(([v]) => v === modoAtual)) modos.push([modoAtual, modoAtual]);
    const formatos = ["PDF/A-2b", "PDF"];
    const formatoAtual = p.formato_saida || "PDF/A-2b";
    if (!formatos.includes(formatoAtual)) formatos.push(formatoAtual);
    // Valores vindos do perfil nunca vão crus ao innerHTML (DESIGN.md §9).
    const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    grade.innerHTML = `
      <div class="field"><label for="edit-nome">Nome do modelo</label><input id="edit-nome" autocomplete="off"></div>
      <div class="field"><label for="edit-modo">Modo de fluxo</label><select id="edit-modo">${modos.map(([v, r]) => `<option value="${esc(v)}">${esc(r)}</option>`).join("")}</select></div>
      <div class="field"><label for="edit-formato">Formato de saída</label><select id="edit-formato">${formatos.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join("")}</select></div>
      <div class="field"><label for="edit-max">Máx. participantes</label><input id="edit-max" type="number" min="1" max="4"></div>
    `;
    grade.querySelector("#edit-nome").value = p.nome || p.name || "";
    grade.querySelector("#edit-modo").value = modoAtual;
    grade.querySelector("#edit-formato").value = formatoAtual;
    grade.querySelector("#edit-max").value = p.max_participantes || p.max_participants || 4;
    // Resumo legível no lugar do JSON (ADR 0041); o JSON fica recolhido em "Avançado".
    const campos = (p.fields || p.campos_entrada || []).filter(c => !["data_assinatura", "local_assinatura"].includes(c.id));
    const secoes = {};
    campos.forEach(c => { const s = (c.aba || "Geral").trim() || "Geral"; secoes[s] = (secoes[s] || 0) + 1; });
    const docs = (p.formularios || []).length;
    const resumo = document.createElement("div");
    resumo.className = "perfil-resumo";
    [[campos.length, "campos a preencher"], [Object.keys(secoes).length, "seções"], [docs, docs === 1 ? "documento gerado" : "documentos gerados"]].forEach(([n, rot]) => {
      const b = document.createElement("div"); b.className = "perfil-resumo-num";
      const strong = document.createElement("strong"); strong.textContent = n;
      const span = document.createElement("span"); span.textContent = rot;
      b.append(strong, span); resumo.append(b);
    });
    const lista = document.createElement("ul");
    lista.className = "perfil-resumo-secoes";
    Object.entries(secoes).forEach(([s, n]) => { const li = document.createElement("li"); li.textContent = s + ": " + n + (n === 1 ? " campo" : " campos"); lista.append(li); });
    const campo = document.createElement("details");
    campo.className = "field perfil-avancado";
    const sumario = document.createElement("summary");
    sumario.textContent = "Avançado: editar a definição (JSON)";
    const aviso = document.createElement("p");
    aviso.className = "hint";
    aviso.textContent = "Para quem monta modelos: campos, regras e onde cada dado entra no documento. Um erro aqui pode impedir a geração; exporte uma cópia antes (menu ⋯ › Exportar).";
    campo.append(sumario, aviso);
    const area = document.createElement("textarea");
    area.id = "edit-json-area";
    area.rows = 12;
    area.value = jsonStr;
    area.setAttribute("aria-label", "JSON completo do modelo");
    campo.append(area);
    wrap.append(dica, grade, resumo, lista, campo);
    // Fechar com alterações pede confirmação (GAP-02); "Salvar" fecha só depois de dar certo.
    const estado = () => [...wrap.querySelectorAll("input, select, textarea")].map(e => e.value).join("\u0000");
    const inicial = estado();
    let salvo = false;
    const abrir = () => window.ContractoUI.abrirModal("Editar modelo", wrap, [
      { texto: "Cancelar", primario: false },
      {
        texto: "Salvar alterações",
        primario: true,
        manter: true,
        aoClicar: async () => {
          const text = wrap.querySelector("#edit-json-area").value.trim();
          try {
            const parsed = JSON.parse(text);
            const nomeCabecalho = wrap.querySelector("#edit-nome").value.trim();
            if (nomeCabecalho) { parsed.nome = nomeCabecalho; parsed.name = nomeCabecalho; }
            parsed.modo_fluxo = wrap.querySelector("#edit-modo").value;
            parsed.mode = wrap.querySelector("#edit-modo").value;
            parsed.formato_saida = wrap.querySelector("#edit-formato").value;
            const max = parseInt(wrap.querySelector("#edit-max").value || "4", 10);
            parsed.max_participantes = Math.min(4, Math.max(1, max || 4));
            parsed.max_participants = parsed.max_participantes;
            const nomeOriginal = p.nome || p.name;
            const r = await window.ContractoAPI.updateProfile(nomeOriginal, parsed);
            if (r.status === 200) {
              salvo = true; window.ContractoUI.fecharModal();
              window.ContractoUI.toast(`Modelo "${parsed.nome || nomeOriginal}" atualizado.`, "success");
              await carregarTelaPerfis();
            } else {
              window.ContractoUI.toast(r.data?.message || "Erro ao salvar alterações no modelo.", "error");
            }
          } catch (e) {
            window.ContractoUI.toast("JSON inválido: " + e.message, "error");
          }
        }
      }
    ], () => {
      // Adiado: o fecharModal em curso ainda limpa o estado do diálogo que está saindo.
      if (!salvo && estado() !== inicial) setTimeout(() => window.ContractoUI.abrirModal("Descartar alterações?", "As alterações neste modelo ainda não foram salvas.", [
        { texto: "Continuar editando", aoClicar: () => setTimeout(abrir) },
        { texto: "Descartar", perigo: true }
      ]));
    });
    abrir();
  }

  async function ativarPerfil(nome) {
    const r = await window.ContractoAPI.activateProfile(nome);
    if (r.status === 200) {
      window.ContractoUI.toast(`Modelo "${nome}" ativado.`, "success");
      await carregarTelaPerfis();
    } else {
      window.ContractoUI.toast(r.data?.message || "Não foi possível ativar o modelo.", "error");
    }
  }
  async function backupPerfis() {
    const r = await window.ContractoAPI.backupSystem();
    if (r.status === 200) window.ContractoUI.toast(`Backup criado (${r.data.name}).`, "success");
    else window.ContractoUI.toast(r.data?.message || "Não foi possível criar o backup.", "error");
  }
  async function restaurarPerfis() {
    const sel = await window.ContractoAPI.selectBackup();
    if (!sel || sel.cancelled) return;
    if (!sel.selection_id) { window.ContractoUI.toast("Não foi possível selecionar o backup.", "error"); return; }
    const r = await window.ContractoAPI.restoreSystem(sel.selection_id);
    if (r.status === 200) {
      window.ContractoUI.toast("Backup restaurado. Recarregando modelos.", "success");
      await ctx.recarregar();
      await carregarTelaPerfis();
    } else {
      window.ContractoUI.toast(r.data?.message || "Backup inválido.", "error");
    }
  }

  function ligar() {
    const btnNovoPerfil = $("btn-novo-perfil");
    if (btnNovoPerfil && !btnNovoPerfil.dataset.ligado) { btnNovoPerfil.dataset.ligado = "1"; btnNovoPerfil.addEventListener("click", novoPerfilModal); }
    const btnImpPerfil = $("btn-importar-perfil");
    if (btnImpPerfil && !btnImpPerfil.dataset.ligado) { btnImpPerfil.dataset.ligado = "1"; btnImpPerfil.addEventListener("click", importarPerfilModal); }
    const btnBackup = $("btn-backup-perfis");
    if (btnBackup && !btnBackup.dataset.ligado) { btnBackup.dataset.ligado = "1"; btnBackup.addEventListener("click", backupPerfis); }
    const btnRestore = $("btn-restaurar-perfis");
    if (btnRestore && !btnRestore.dataset.ligado) { btnRestore.dataset.ligado = "1"; btnRestore.addEventListener("click", restaurarPerfis); }
    const busqPerfil = $("buscar-perfis");
    // Propriedade e não listener: religar não duplica a renderização (TEC-19).
    if (busqPerfil) busqPerfil.oninput = renderProfilesManagement;
  }

  window.ContractoPerfis = { iniciar: (contexto) => { ctx = contexto; }, ligar, carregarTela: carregarTelaPerfis };
})();
