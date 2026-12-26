/* Rascunho preservado por campo e participante; DOM apenas apresenta valores. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id), form = () => window.ContractoForm;
  const draft = {people: [{nome_completo:"",cpf:""}], globals:{data_assinatura:"",local_assinatura:""}};
  let catalog = [], selected = [], fields = [], maximum = 1, revision = 0, compositionRevision = 0;
  let ultimaComposicao = null;
  let carregamento = null, composing = false, composed = false, loaded = false, bound = false, issues = [], mode = "contrato";
  let paginas = [], paginaAtual = 0, usarPaginacao = false, agrupamento = {}, obrigatorios = {feitos: 0, total: 0};
  const controls = [];
  const touched = new WeakMap(), touchedGlobals = new Set();
  let reviewing = false;
  // Em perfis simples só identidade, data e local bloqueiam; o resto vira pendência que se pode ignorar.
  const ESSENCIAIS = ["nome_completo", "cpf", "data_assinatura", "local_assinatura"];
  let ignorarPendencias = false, opcionais = [], avisoFechar = null, timerRascunho = 0, ultimoRascunho = "", rascunhoPendente = null;
  function guardarRascunho(dados) { clearTimeout(timerRascunho); rascunhoPendente=null; const json=JSON.stringify(dados); if(json===ultimoRascunho)return; ultimoRascunho=json; return window.ContractoAPI?.salvarRascunho?.(dados)?.catch?.(()=>{ultimoRascunho="";}); }
  function touch(owner, id) { if(!touched.has(owner))touched.set(owner,new Set());touched.get(owner).add(id); }
  let previewTimer=null, previewPending=false;
  const busy = () => window.ContractoEtapa2?.ocupado() || false;
  const online = () => window.ContractoApp?.pronto() || false;
  function changed() {
    issues = []; revision++; ignorarPendencias = false;
    recalcularLocal();
    window.ContractoEtapa2?.invalidar();
    schedulePreview();
    atualizar();
  }
  function values(index) { return {...draft.people[index],...draft.globals,...(draft.computed?.[index] || {})}; }
  function schedulePreview() {
    clearTimeout(previewTimer);
    previewPending=composed && online() && draft.people.every(p=>p.nome_completo && form().cpfValid(p.cpf));
    if(!previewPending)return;
    previewTimer=setTimeout(async()=>{
      const expected=revision;
      const r=await window.ContractoAPI.request("POST","/api/v1/profiles/preview",{profile_ids:selected,participants:form().participants(draft,fields)});
      if(expected!==revision)return;
      previewPending=false;
      if(r.status===200){
        issues=r.data.issues || [];
        draft.computed=(r.data.values || []).map(row=>Object.fromEntries(fields.filter(f=>f.calculo).map(f=>[f.id,row[f.id]])));
        controls.filter(c=>c.field.calculo).forEach(c=>c.input.value=draft.computed[c.index]?.[c.id] ?? "");
      } else issues=r.data?.issues?.length ? r.data.issues : [{field:"Validação",message:"Não foi possível validar: serviço local indisponível. Feche e abra o Contracto."}];
      atualizar();
    },350);
  }
  function sincronizarSelecao() {
    // A lista é montada antes da composição inicial; sem este sync o perfil
    // composto não aparece marcado (smoke: "one initial profile").
    // Fase 0: sincroniza também os botões do seletor de modelos (>2
    // contratos), que usam aria-pressed em vez de input:checked.
    document.querySelectorAll("#lista-formularios .form-card input").forEach(el=>{ el.checked=selected.includes(el.value); });
    window.ContractoFormularios.sincronizar(selected);
    document.querySelectorAll("#seletor-modelos .seletor-item").forEach(btn=>{
      btn.setAttribute("aria-pressed", selected.includes(btn.value) ? "true" : "false");
    });
  }
  function fieldControl(field,index,host) {
    const id = form().canonical(field.id), global = field.escopo === "global";
    const owner = global ? draft.globals : draft.people[index];
    if (owner[id] === undefined) owner[id] = field.valor_padrao ?? "";
    if (field.tipo === "ENDERECO") {
      if (owner[id] === undefined) owner[id] = field.valor_padrao ?? "";
      const e = window.ContractoEndereco.criar({field, index, global, owner, id, form: form(), busy, touch: () => touch(owner, id), changed, atualizar});
      host.append(e.wrap);
      controls.push({field, index, id, owner, wrap: e.wrap, error: e.error, get input() { return e.ativo(); }});
      return;
    }
    if (field.tipo === "AVISO") { // só texto de orientação; não vai para o documento
      const wrap = document.createElement("div"); wrap.className = "field field-wide";
      const nota = document.createElement("p"); nota.className = "field-aviso"; nota.setAttribute("role", "note"); nota.textContent = field.rotulo || "";
      const error = document.createElement("div"); error.hidden = true;
      wrap.append(nota, error); host.append(wrap);
      controls.push({field, index, id, owner, wrap, error, input: nota});
      return;
    }
    const wrap = document.createElement("div"); wrap.className = "field";
    if(id === "endereco" || field.largura === "cheia" || field.tipo === "TEXTO_LONGO" || field.tipo === "MULTILINHA") wrap.classList.add("field-wide");
    else if(field.largura === "terco") wrap.classList.add("field-terco");
    const isTextarea = field.tipo === "TEXTO_LONGO" || field.tipo === "MULTILINHA";
    const label = document.createElement("label");
    const input = document.createElement(field.tipo === "SELECAO" ? "select" : (isTextarea ? "textarea" : "input"));
    if (isTextarea) {
      input.rows = 3;
      input.classList.add("field-textarea");
    }
    input.id = "campo-" + (global ? "global" : index) + "-" + id;
    label.htmlFor = input.id; label.textContent = (field.rotulo || id) + (field.obrigatorio && !field.calculo ? " *" : "");
    if (field.obrigatorio && !field.calculo) input.setAttribute("aria-required", "true");
    input.autocomplete = "off";
    if (field.tipo === "SELECAO") {
      const opcoes = field.opcoes || [];
      const humanizar = nome => form().rotuloOpcao(field, nome);
      // Valor salvo em outra caixa ("Sim" x "SIM") volta ao canônico da lista.
      owner[id] = opcoes.find(o => o.toLowerCase() === String(owner[id]).toLowerCase()) ?? owner[id];
      for (const value of ["", ...opcoes]) {
        const option = document.createElement("option"); option.value = value; option.textContent = humanizar(value); input.append(option);
      }
      if (owner[id] && opcoes.includes(owner[id])) input.value = owner[id];
    } else if (field.tipo === "CHECKBOX") {
      input.type="checkbox"; const options=field.opcoes?.length ? field.opcoes : ["SIM","NÃO"];
      // Padrão do perfil em outra caixa ("Sim" x "SIM") precisa casar com a lista, senão a caixa nasce desmarcada.
      owner[id]=options.find(o=>o.toLowerCase()===String(owner[id]).toLowerCase()) ?? (owner[id]==="" ? options[options.length-1] : owner[id]);
      input.checked = owner[id] === options[0] || owner[id] === true;
    } else {
      // <textarea> não expõe `type` gravável (HTMLTextAreaElement.type é somente leitura).
      if (!isTextarea) input.type = "text";
      if (["CPF","CNPJ","CPF_CNPJ","INTEIRO","ANO","DATA","MOEDA","AREA","PIS_PASEP"].includes(field.tipo)) input.inputMode = "decimal";
      if (field.tipo === "TELEFONE") input.placeholder="(00) 00000-0000";
      if (field.tipo === "AREA") input.placeholder="0,00";
      if (field.tipo === "EMAIL") input.inputMode = "email";
      if (field.tipo === "TELEFONE") input.inputMode = "tel";
      if (field.tipo === "DATA") input.placeholder="DD/MM/AAAA";
      if (field.tipo === "MOEDA") input.placeholder="0,00";
      input.maxLength = 4000;
    }
    if (field.tipo !== "CHECKBOX" && field.tipo !== "SELECAO") input.value=owner[id];
    if (field.calculo) {input.readOnly=true; input.placeholder="Calculado automaticamente";}
    const error=document.createElement("div"); error.id=input.id+"-erro"; error.className="erro"; error.hidden=true;
    input.setAttribute("aria-describedby",error.id);
    input.addEventListener("blur",()=>{touch(owner,id);atualizar();});
    input.addEventListener("focus",()=>{input.dataset.anterior=input.value;});
    input.addEventListener("input",e=>{
      if (busy()) return;
      const options=field.opcoes?.length ? field.opcoes : ["SIM","NÃO"];
      let val = field.tipo === "CHECKBOX" ? (input.checked ? options[0] : options[options.length-1]) : input.value;
      const mascara = !field.calculo && form().mascaras[field.tipo];
      if (mascara) val = form().mascarar(input, e, mascara);
      owner[id] = val.trim();
      changed();
    });
    if (["MOEDA","AREA"].includes(field.tipo) && !field.calculo) {
      // Ao sair do campo completa os centavos: "180000" → "180.000,00".
      input.addEventListener("blur", () => {
        const final = form().formatMoedaFinal(input.value);
        if (final === input.value) return;
        input.value = final; owner[id] = final; changed();
      });
    }
    wrap.append(label,field.tipo === "DATA" && !field.calculo ? window.ContractoCalendario.campo(input) : input,error); host.append(wrap);
    if (field.fonte_opcoes && field.sugestoes?.length) {
      // Sugestões das Configurações (ex.: municípios do ITBI): escolher uma preenche os campos ligados a ela.
      const lista = document.createElement("datalist"); lista.id = input.id + "-lista";
      field.sugestoes.forEach(sug => { const op = document.createElement("option"); op.value = sug.prefeitura; lista.append(op); });
      input.setAttribute("list", lista.id); wrap.append(lista);
      input.addEventListener("change", () => {
        const item = field.sugestoes.find(sug => sug.prefeitura.toLowerCase() === input.value.trim().toLowerCase());
        if (!item || busy()) return;
        Object.entries(field.preenche || {}).forEach(([alvo, chave]) => {
          const c = controls.find(x => x.id === alvo && x.owner === owner);
          if (!c) return;
          c.owner[alvo] = item[chave] || ""; c.input.value = c.owner[alvo]; c.input.dispatchEvent(new Event("input"));
        });
        changed();
      });
    }
    if(field.calculo){const note=document.createElement("p");note.className="field-note";note.id=input.id+"-nota";note.textContent="Calculado a partir dos dados informados.";wrap.append(note);input.setAttribute("aria-describedby",error.id+" "+note.id);}
    if(field.ajuda){const dica=document.createElement("p");dica.className="field-note";dica.id=input.id+"-ajuda";dica.textContent=field.ajuda;wrap.append(dica);input.setAttribute("aria-describedby",(input.getAttribute("aria-describedby")||"")+" "+dica.id);}
    controls.push({field,index,id,owner,wrap,input,error});
  }
  function recalcularLocal() {
    controls.forEach(c => {
      const expr = c.field.calculo || c.field.formula;
      if (!expr) return;
      const texto = form().calcular(expr, values(c.index));
      if (texto !== null) {
        c.input.value = texto;
        c.owner[c.id] = texto;
      }
    });
  }
  function resolverPaginas(lista, grupo) {
    const ordem = [];
    lista.forEach(f => {
      if (["nome_completo","cpf","data_assinatura","local_assinatura"].includes(form().canonical(f.id))) return;
      const p = form().paginaDe ? form().paginaDe(f, grupo) : (f.aba || "Geral");
      if (!ordem.includes(p)) ordem.push(p);
    });
    return ordem;
  }
  function renderPaginacao() {
    const host = $("paginacao-form");
    if (!host) return;
    host.hidden = !composed || !usarPaginacao || paginas.length < 2;
    if (!host.hidden) window.ContractoPaginacao.renderizar(host, {paginas, atual: paginaAtual, ir: irParaPagina});
    else host.replaceChildren();
  }
  // Ao trocar de página pelo rodapé, volta ao topo do formulário com o foco no primeiro campo da página.
  function mudarPagina(delta) {
    irParaPagina(paginaAtual + delta);
    $("paginacao-form").scrollIntoView({block: "start"});
    const alvo = controls.find(c => !c.wrap.hidden && !["nome_completo","cpf"].includes(c.id)) || controls.find(c => !c.wrap.hidden);
    alvo?.input.focus({preventScroll: true});
  }
  function irParaPagina(i, focar) {
    const novo = Math.max(0, Math.min(paginas.length - 1, i));
    if (novo === paginaAtual && !focar) return;
    paginaAtual = novo;
    renderPaginacao();
    atualizar();
    if (focar) $("pag-aba-" + novo)?.focus();
  }
  function atualizarAbas(errors) {
    window.ContractoPaginacao.selos(paginas.map(nome => errors.filter(e => paginaDoControle(e) === nome).length));
  }
  function paginaDoControle(e) {
    const c = controls.find(x => x.id === form().canonical(e.field) && (!e.participant || e.participant === x.index + 1));
    if (!c) return null;
    return form().paginaDe ? form().paginaDe(c.field, agrupamento) : (c.field.aba || "Geral");
  }
  function group(card, title) {
    const section=document.createElement("fieldset");section.className="field-section";
    const legend=document.createElement("legend");legend.textContent=title;
    const grid=document.createElement("div");grid.className="field-grid field-grid-6";
    section.append(legend,grid);card.append(section);return grid;
  }
  function render() {
    controls.length=0; $("participantes").replaceChildren(); $("campos-globais").replaceChildren();
    fields = (fields || []).filter(f => typeof f.id === "string" && f.id.length > 0);
    draft.people.forEach((person,index)=>{
      const card=document.createElement("div"); card.className="card";
      const header=document.createElement("div");header.className="card-header";
      const heading=document.createElement("div"),title=document.createElement("h2"); title.textContent=index ? "Participante "+(index+1) : "Participante principal";
      const hint=document.createElement("p");hint.className="hint";hint.textContent="Identificação e dados para os formulários selecionados.";heading.append(title,hint);header.append(heading);card.append(header);
      const identity=document.createElement("div");identity.className="field-grid identity-grid";card.append(identity);
      fieldControl({id:"nome_completo",rotulo:"Nome completo",tipo:"TEXTO",obrigatorio:true},index,identity);
      fieldControl({id:"cpf",rotulo:"CPF",tipo:"CPF",obrigatorio:true},index,identity);
      const personal=fields.filter(f=>f.escopo !== "global" && !["nome_completo","cpf","data_assinatura","local_assinatura"].includes(form().canonical(f.id)));
      const address=personal.filter(f=>f.id === "endereco"),details=personal.filter(f=>f.id !== "endereco");
      if(address.length){const grid=group(card,"Endereço");address.forEach(f=>fieldControl(f,index,grid));}
      if(details.length){
        const porAba = {};
        details.forEach(f=>{ const aba=(f.aba || "Geral").trim() || "Geral"; (porAba[aba]=porAba[aba]||[]).push(f); });
        const abas = Object.keys(porAba);
        if (abas.length <= 1) { const grid=group(card,"Dados do formulário"); details.forEach(f=>fieldControl(f,index,grid)); }
        else abas.forEach(aba=>{ const grid=group(card,aba); porAba[aba].forEach(f=>fieldControl(f,index,grid)); });
      }
      if (index) {
        // Fase 2 — paridade com o legado ("Copiar dados de [Participante X]"):
        // reaproveita os campos idênticos do participante principal, mantendo
        // nome e CPF próprios.
        const copiar = document.createElement("button"); copiar.type = "button"; copiar.className = "btn btn-subtle"; copiar.textContent = "Copiar dados do participante 1"; copiar.prepend(window.ContractoUI.icone("copy")); copiar.setAttribute("aria-label", "Copiar dados do participante 1 para o participante " + (index + 1)); copiar.dataset.editable = "true";
        copiar.addEventListener("click", () => {
          if (busy()) return;
          const origem = draft.people[0] || {}, destino = draft.people[index], {nome_completo, cpf, ...outros} = destino;
          confirmarSeHouver([outros], "Substituir os dados do participante " + (index + 1) + "?", "Os campos já preenchidos deste participante serão substituídos pelos do participante 1, menos nome e CPF.", "Substituir", () => {
            Object.keys(origem).forEach(k => { if (k !== "nome_completo" && k !== "cpf") destino[k] = origem[k]; });
            window.ContractoUI.toast("Dados copiados do participante 1.", "success");
            changed(); render();
          });
        });
        header.append(copiar);
        const remove=document.createElement("button"); remove.type="button"; remove.className="btn btn-subtle"; remove.textContent="Remover";remove.prepend(window.ContractoUI.icone("trash"));remove.setAttribute("aria-label","Remover participante "+(index+1)); remove.dataset.editable="true";
        remove.addEventListener("click",()=>{if(busy())return; confirmarSeHouver([draft.people[index]],"Remover o participante "+(index+1)+"?","Os dados digitados deste participante serão apagados.","Remover",()=>{window.ContractoUI.toast("Participante removido.","info");draft.people.splice(index,1);changed();render();$("btn-adicionar").focus();});}); header.append(remove);
      }
      $("participantes").append(card);
    });
    const globals=fields.filter(f=>f.escopo === "global" && !["nome_completo","cpf","data_assinatura","local_assinatura"].includes(form().canonical(f.id)));
    if(globals.length){
      const card=document.createElement("div");card.className="card";
      const header=document.createElement("div");header.className="card-header";
      const heading=document.createElement("div"),title=document.createElement("h2");title.textContent="Dados compartilhados";
      const hint=document.createElement("p");hint.className="hint";hint.textContent="Valem para todos os participantes.";
      heading.append(title,hint);header.append(heading);card.append(header);
      const porAba={}; globals.forEach(f=>{const aba=(f.aba||"Geral").trim()||"Geral";(porAba[aba]=porAba[aba]||[]).push(f);});
      Object.keys(porAba).forEach(aba=>{
        const grid=group(card,aba); porAba[aba].forEach(f=>fieldControl(f,0,grid));
      });
      $("campos-globais").append(card);
    }
    renderPaginacao(); sincronizarSelecao(); schedulePreview();atualizar();
  }
  function emPaginaAtual(c) {
    if (!usarPaginacao || paginas.length < 2) return true;
    if (["nome_completo","cpf"].includes(c.id)) return true;
    const p = form().paginaDe ? form().paginaDe(c.field, agrupamento) : (c.field.aba || "Geral");
    return p === paginas[paginaAtual];
  }
  function localIssues() {
    const result=[], prog={feitos:0,total:0};
    controls.forEach(c=>{
      const visivelCondicional = form().visible(c.field,values(c.index),c.index+1);
      const naPagina = emPaginaAtual(c);
      c.wrap.hidden = !visivelCondicional || !naPagina;
      if(!visivelCondicional || c.field.calculo || c.field.formula)return;
      const value=String(c.owner[c.id] ?? "").trim();
      let message="";
      if(c.field.obrigatorio && !value && c.field.tipo !== "CHECKBOX")message="Preencha este campo.";
      if(value && c.field.tipo === "CPF" && !form().cpfValid(value))message="CPF inválido.";
      if(value && c.field.tipo === "CNPJ" && form().cnpjValid && !form().cnpjValid(value))message="CNPJ inválido.";
      if(value && c.field.tipo === "CPF_CNPJ" && form().docValid && !form().docValid(value))message="Documento inválido: use CPF ou CNPJ válido.";
      if(value && c.field.tipo === "PIS_PASEP" && form().pisValid && !form().pisValid(value))message="PIS/PASEP inválido.";
      if(value && c.field.tipo === "EMAIL" && form().emailValid && !form().emailValid(value))message="E-mail inválido.";
      if(value && c.field.tipo === "ANO" && form().anoValid && !form().anoValid(value))message="Ano inválido.";
      if(value && c.field.tipo === "DATA" && !form().dateValid(value))message="Use uma data válida em DD/MM/AAAA.";
      else if(value && c.field.tipo === "DATA" && /nascimento/i.test(c.id) && form().dateFuture(value))message="A data de nascimento não pode ser futura.";
      if(value && ["MOEDA","AREA"].includes(c.field.tipo) && !form().valorNumericoValid(value))message="Use um valor numérico válido (ex. 1.234,56).";
      if(value && c.field.tipo === "INTEIRO" && !/^\d+$/.test(value.trim()))message="Use um número inteiro.";
      if(!message && value && ["INTEIRO","ANO"].includes(c.field.tipo) && /^\d+$/.test(value)){
        if(c.field.minimo != null && Number(value) < c.field.minimo)message="Use um valor a partir de "+c.field.minimo+".";
        if(c.field.maximo != null && Number(value) > c.field.maximo)message="Use um valor até "+c.field.maximo+".";
      }
      if(c.field.tipo === "SELECAO" && value && !c.field.opcoes.includes(value))message="Selecione uma opção válida.";
      if(!message && value && c.id === "cpf"){const j=draft.people.findIndex(p=>String(p.cpf||"").replace(/\D/g,"")===value.replace(/\D/g,""));if(j<c.index)message="CPF igual ao do participante "+(j+1)+".";}
      if(c.field.obrigatorio && c.field.tipo !== "CHECKBOX"){prog.total++; if(!message)prog.feitos++;}
      if(message)result.push({participant:c.index+1,field:c.id,message});
    });
    obrigatorios=prog;
    // Seção sem campo visível (outra página ou condição) some junto com o título.
    document.querySelectorAll("#participantes .field-section, #campos-globais .field-section").forEach(s=>{
      s.hidden=![...s.querySelectorAll(".field")].some(f=>!f.hidden);
    });
    // Cartão sem campo visível (todos em outra página) some junto com o título.
    document.querySelectorAll("#campos-globais .card").forEach(c=>{c.hidden=![...c.querySelectorAll(".field-section")].some(s=>!s.hidden);});
    if(!form().dateValid(draft.globals.data_assinatura)) result.push({field:"data_assinatura",message:"Informe uma data válida."});
    if(!draft.globals.local_assinatura)result.push({field:"local_assinatura",message:"Informe o local da assinatura."});
    return result;
  }
  function atualizar() {
    const errors=[...localIssues(),...issues].filter((e,index,all)=>all.findIndex(other=>other.field===e.field&&other.participant===e.participant)===index);
    controls.forEach(c=>{
      const error=(reviewing || touched.get(c.owner)?.has(c.id)) && !c.wrap.hidden && errors.find(e=>form().canonical(e.field)===c.id && (!e.participant || e.participant===c.index+1 || c.field.escopo === "global"));
      c.input.disabled=busy(); c.error.hidden=!error; c.error.textContent=error ? error.message || "Confira o valor e o formato deste campo." : "";
      if(error)c.input.setAttribute("aria-invalid","true");else c.input.removeAttribute("aria-invalid");
    });
    ["data_assinatura","local_assinatura"].forEach(id=>{
      const input=$(id.replaceAll("_","-")),error=$(input.id+"-erro");
      const issue=(reviewing||touchedGlobals.has(id))&&errors.find(e=>e.field===id);
      error.hidden=!issue;error.textContent=issue?.message || "";
      if(issue)input.setAttribute("aria-invalid","true");else input.removeAttribute("aria-invalid");
    });
    const pending=[], relaxavel=mode==="simples";
    if(!online())pending.push("Aguardando o serviço local.");
    if(composing)pending.push("Carregando campos…");
    else if(!composed)pending.push("Escolha formulários que possam ser combinados.");
    if(previewPending)pending.push("Validando campos…");
    if(draft.people.length>maximum)pending.push("Remova participantes: limite do modelo é "+maximum+".");
    const desde=Math.max(0,...fields.map(f=>f.desde_participante||0));
    if(composed&&draft.people.length<desde)pending.push("O participante principal é o proponente: adicione o parente que declara (dependente) como participante "+desde+".");
    const targetFor=e=>controls.find(c=>c.id===form().canonical(e.field)&&!c.wrap.hidden&&(!e.participant||e.participant===c.index+1||c.field.escopo==="global"))?.input || $(e.field.replaceAll("_","-"));
    opcionais=[];
    errors.forEach(e=>{
      const target=targetFor(e),label=target?.labels?.[0]?.textContent?.replace(" *","") || e.field;
      const texto=(e.participant ? "Participante "+e.participant+": " : "")+label+" — "+(e.message || "Confira o valor.");
      // FLX-09: campo vazio é pendência; valor preenchido fora do formato também, mas a lista pede para corrigir.
      if(relaxavel&&!ESSENCIAIS.includes(form().canonical(e.field)))opcionais.push({texto,erro:e,formato:!!String(target?.value||"").trim()});else pending.push(texto);
    });
    if(!draft.output_id)pending.push("Selecione a pasta de saída.");
    atualizarAbas(errors);
    // FLX-05/ESC-15: o número sai da mesma lista que "Revisar campos pendentes" mostra.
    const n=pending.length, m=opcionais.length, k=opcionais.filter(o=>o.formato).length;
    $("pendencias").textContent=busy() ? "Preparando seus documentos…" : composing ? "Carregando os campos…" : previewPending ? "Conferindo os dados…" : !online() ? "Aguardando o serviço local." : !composed ? "Escolha os formulários para começar." : n ? (n===1 ? "Falta 1 item para conferir." : "Faltam "+n+" itens para conferir.") : k ? (k===1 ? "1 valor fora do formato." : k+" valores fora do formato.") : m ? "Dá para conferir; "+(m===1 ? "1 campo pendente." : m+" campos pendentes.") : "Tudo pronto para conferir.";
    $("pendencias").classList.toggle("pronto",!pending.length&&!opcionais.length&&!busy());
    $("btn-gerar").disabled=!!pending.length||busy();
    window.ContractoPaginacao.rodape({paginado:!$("paginacao-form").hidden, atual:paginaAtual, paginas, falta:pending.length>0, ocupado:busy(), ...obrigatorios});
    $("btn-pasta").disabled=!online()||busy();
    $("btn-adicionar").disabled=busy()||!composed||draft.people.length>=maximum;
    $("limite-participantes").textContent=draft.people.length+" de "+maximum+" participante(s)";
    document.querySelectorAll('[data-editable], #lista-formularios .form-card input, #btn-escolher-formularios, #data-assinatura, #local-assinatura, #modo-simples, #modo-contrato, #modo-conversao').forEach(el=>el.disabled=busy());
    const btn=$("btn-ver-pendencias");btn.hidden=!pending.length&&!opcionais.length;
    btn.onclick=()=>{reviewing=true;atualizar();abrirListaPendencias();};
    const naoGerado=temDados()&&!window.ContractoEtapa2?.temBase?.();
    if(naoGerado!==avisoFechar){if(avisoFechar&&!naoGerado)guardarRascunho(null);avisoFechar=naoGerado;window.ContractoAPI?.avisarAoFechar?.(naoGerado)?.catch?.(()=>{});}
    // Rascunho em Recentes (sem pasta): grava o que ainda não virou documento, só quando muda.
    if(naoGerado&&composed){clearTimeout(timerRascunho);rascunhoPendente=()=>guardarRascunho({perfis:catalog.filter(p=>selected.includes(p.profile_id)).map(p=>({nome:p.name})),participantes:form().participants(draft,fields)});timerRascunho=setTimeout(rascunhoPendente,1500);}
    return pending;
  }
  // Lista de pendências; em perfis simples sem bloqueio oferece "Gerar mesmo assim" (segue para a Conferência).
  function abrirListaPendencias() {
    window.ContractoPaginacao.listaPendencias({
      bloqueios: atualizar(), opcionais,
      ir: (texto, erro) => irParaPendencia(erro || [...localIssues(), ...issues].find(e => texto.includes(e.field) || (e.message && texto.includes(e.message)))),
      gerarMesmoAssim: () => { ignorarPendencias = true; conferir(); }});
  }
  // Campo do erro, mesmo quando está em outra página (só a condição de visibilidade o esconde).
  function controleDe(e) {
    const id=form().canonical(e.field);
    return controls.find(c=>c.id===id&&(!e.participant||e.participant===c.index+1||c.field.escopo==="global")&&form().visible(c.field,values(c.index),c.index+1));
  }
  function irParaPendencia(erro, semFoco) {
    // Fase 2 (DESIGN.md §7): a pendência navega até a página dela e foca o campo.
    if(!erro)return;
    reviewing=true;
    const ctrl=controleDe(erro);
    if(ctrl && usarPaginacao && paginas.length>1){
      const idx=paginas.indexOf(form().paginaDe ? form().paginaDe(ctrl.field, agrupamento) : (ctrl.field.aba || "Geral"));
      if(idx>=0 && idx!==paginaAtual){paginaAtual=idx;renderPaginacao();}
    }
    atualizar();
    const destino=ctrl?.input || $(erro.field.replaceAll("_","-"));
    if(destino && destino.focus && !semFoco){destino.focus();}
    return destino;
  }
  // Atalho da Conferência: abre a Etapa 1 na página do campo, com foco e destaque; "Conferir dados" volta à Conferência.
  function irParaCampo(participante, id) {
    window.ContractoUI.mostrarTela("inicio");
    const alvo=irParaPendencia({field:id,participant:participante==null?undefined:participante+1});
    if(!alvo)return;
    alvo.scrollIntoView({block:"center"});
    alvo.classList.add("campo-destaque");
    setTimeout(()=>alvo.classList.remove("campo-destaque"),2200);
    window.ContractoUI.toast("Corrija o valor e clique em Conferir dados para voltar à conferência.","info");
  }
  async function selecionar(ids) {
    if(busy())return;
    const isSimple = mode === "simples";
    const finalIds = isSimple ? ids : (ids[0] ? [ids[0]] : []);
    // Foto 10: guarda a última composição válida; se a nova falhar (ex.
    // conflito 409), restaura em vez de zerar os campos.
    const anterior = {selected, fields, maximum, paginas, paginaAtual, usarPaginacao, agrupamento, composed};
    changed(); const request=++compositionRevision; selected=finalIds; composing=!!finalIds.length; composed=false;
    atualizar();
    if(!finalIds.length){fields=[];render();return;}
    const r=await window.ContractoAPI.request("POST","/api/v1/profiles/compose",{profile_ids:finalIds});
    if(request!==compositionRevision)return;
    composing=false;
    if(r.status!==200){
      selected=anterior.selected; fields=anterior.fields; maximum=anterior.maximum;
      paginas=anterior.paginas; paginaAtual=anterior.paginaAtual;
      usarPaginacao=anterior.usarPaginacao; agrupamento=anterior.agrupamento;
      composed=anterior.composed;
      issues=[{field:"Formulários",message:r.data?.message || "Não foi possível carregar os campos. A seleção anterior foi mantida."}];
      if (r.status === 409 && finalIds.length > 1) {
        // Bloco 4: conflito no modo simples — mesmo id com tipos/opções distintos.
        const nomes = finalIds.map(id => { const p = catalog.find(x => x.profile_id === id); return p ? (p.name || id) : id; });
        const detalhe = document.createElement("div");
        const intro = document.createElement("p");
        intro.textContent = "Os formulários " + nomes.join(" e ") + " usam o mesmo campo de formas diferentes e não podem ser preenchidos juntos. " + (r.data?.message || "");
        const dica = document.createElement("p");
        dica.className = "hint";
        dica.textContent = "Gere esses formulários em trabalhos separados. Quem configura os modelos pode unificar o campo em Modelos › Editar › Avançado.";
        detalhe.append(intro, dica);
        window.ContractoUI.abrirModal("Formulários incompatíveis", detalhe, [{texto: "Entendi", primario: true}]);
      } else if (!anterior.composed) {
        window.ContractoUI.toast(r.data?.message || "Não foi possível carregar os campos. Tente de novo.", "error");
      } else {
        window.ContractoUI.toast("Esses formulários não podem ser combinados. A seleção anterior foi mantida.", "warning");
      }
      render();
      return;
    }
    fields=r.data.fields || []; draft.computed=[]; maximum=r.data.max_participants || 1;
    usarPaginacao=!!r.data.usar_paginacao; agrupamento=r.data.agrupamento_paginas || {};
    paginas=r.data.paginas || resolverPaginas(fields, agrupamento); paginaAtual=0;
    ultimaComposicao=r.data || null;
    if(catalog.some(p=>finalIds.includes(p.profile_id)&&p.mode === "contrato") && !fields.some(f=>f.id === "endereco"))fields.push({id:"endereco",tipo:"TEXTO",rotulo:"Endereço",obrigatorio:true});
    const idsAntes=new Set(anterior.fields.map(f=>form().canonical(f.id)));draft.people.forEach(p=>form().completarEquivalencias(p,idsAntes));composed=true;render();window.ContractoLeitura?.retomar();
  }
  function mostrarCarregamentoModelos(texto) {
    const lista = $("lista-formularios"), seletor = $("seletor-modelos");
    ocultarResumoFormularios();
    if (seletor) { seletor.replaceChildren(); seletor.setAttribute("aria-busy", "true"); }
    if (!lista) return;
    lista.replaceChildren();
    lista.setAttribute("aria-busy", "true");
    const status = document.createElement("div");
    status.className = "loading-status";
    status.setAttribute("role", "status");
    const giro = document.createElement("span");
    giro.className = "spinner";
    giro.setAttribute("aria-hidden", "true");
    const msg = document.createElement("span");
    msg.textContent = texto || "Buscando modelos…";
    status.append(giro, msg);
    const skel = document.createElement("div");
    skel.className = "skeleton";
    skel.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 3; i++) skel.append(document.createElement("span"));
    lista.append(status, skel);
  }
  function ocultarResumoFormularios() {
    $("card-selecao").classList.remove("forms-simples");
    $("forms-resumo").hidden = true;
  }
  function mostrarErroModelos() {
    ocultarResumoFormularios();
    const lista = $("lista-formularios");
    if (!lista) return;
    lista.replaceChildren();
    lista.removeAttribute("aria-busy");
    const box = document.createElement("div");
    box.className = "modelos-erro";
    const msg = document.createElement("span");
    msg.setAttribute("role", "alert");
    msg.textContent = "Não foi possível carregar os modelos: serviço local indisponível. Feche e abra o Contracto.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.id = "btn-recarregar-modelos";
    retry.className = "btn btn-secondary btn-sm";
    retry.textContent = "↻ Tentar novamente";
    retry.addEventListener("click", carregar);
    box.append(msg, retry);
    lista.append(box);
  }
  function finalizarCarregamentoModelos() {
    ["lista-formularios", "seletor-modelos"].forEach(id => {
      const el = $(id);
      if (el) el.removeAttribute("aria-busy");
    });
  }
  async function carregar() {
    mostrarCarregamentoModelos();
    const r=await window.ContractoAPI.request("GET","/api/v1/profiles");
    if(r.status!==200){issues=[{field:"Formulários",message:"Não foi possível carregar o catálogo."}];mostrarErroModelos();atualizar();return;}
    catalog=r.data;loaded=true;
    renderProfilesList();
    const defaultProfile = catalog.find(p=>p.mode === "contrato") || catalog[0];
    await selecionar(mode === "simples" ? [] : (defaultProfile?.profile_id ? [defaultProfile.profile_id] : []));
  }
  async function recarregarCatalogo() {
    // Re-GET sem resetar a seleção (refresh_profiles preserva os IDs por
    // identificador/nome): novo perfil aparece sem perder o trabalho atual.
    const r = await window.ContractoAPI.request("GET", "/api/v1/profiles");
    if (r.status !== 200) return;
    catalog = r.data;
    renderProfilesList();
    atualizar();
  }
  const NOMES_EXIBICAO = { "Seguro": "Form Seguro" };
  const nomeExibicao = (p) => NOMES_EXIBICAO[p.name] || NOMES_EXIBICAO[p.nome] || p.name || p.nome || p.profile_id;
  function renderProfilesList() {
    $("lista-formularios").replaceChildren();
    finalizarCarregamentoModelos();
    const isSimple = mode === "simples";
    const todosWrap = $("wrapper-selecionar-todos");
    const explicacao = $("modo-explicacao");
    const titulo = $("titulo-selecao-secao");
    if(todosWrap) { todosWrap.hidden = !isSimple; todosWrap.style.textAlign = "right"; }
    if(titulo) titulo.textContent = isSimple ? "Formulários" : "Modelo de contrato";
    if(explicacao) explicacao.innerHTML = isSimple ? "No modo <strong>Simples</strong> selecione um ou mais formulários em lote." : "No modo <strong>Contrato</strong> escolha apenas 1 contrato.";
    const filtrados = catalog.filter(p => isSimple ? (p.mode === "formulario_simples" || catalog.every(item => item.mode !== "formulario_simples")) : (p.mode === "contrato" || catalog.every(item => item.mode !== "contrato")));
    // Sem modelos (ou carregando/erro) a lista aparece na página para mostrar o aviso.
    $("card-selecao").classList.toggle("forms-simples", isSimple && filtrados.length > 0);
    $("forms-resumo").hidden = !(isSimple && filtrados.length);
    if(!filtrados.length){
      const msg = document.createElement("p"); msg.className="hint"; msg.textContent="Nenhum modelo disponível para este modo."; $("lista-formularios").append(msg); return;
    }
    // Foto 2: no modo Contrato os modelos são botões lado a lado (sem radio
    // nativo, sem linha inteira); o Simples mantém checkboxes p/ multisseleção.
    const seletor = $("seletor-modelos");
    if (!isSimple) {
      if (seletor) seletor.hidden = false;
      $("lista-formularios").replaceChildren();
      renderSeletorLista(filtrados, isSimple);
      return;
    }
    if (seletor) { seletor.replaceChildren(); seletor.hidden = true; }
    window.ContractoFormularios.montar($("lista-formularios"), filtrados, {
      selecionados: () => selected, ocupado: busy, selecionar, nome: nomeExibicao, recarregar: recarregarCatalogo});
    // Fase 0: #buscar-perfis pertence à tela Perfis e já é gerenciado por
    // ligar()/carregarTelaPerfis() via renderProfilesManagement. Amarrá-lo
    // aqui a renderProfilesList() disparava dois renders conflitantes.
  }

  function renderSeletorLista(filtrados, isSimple) {
    const host = $("seletor-modelos");
    if (!host) return;
    host.replaceChildren();
    const count = document.createElement("span");
    count.className = "seletor-count";
    count.textContent = filtrados.length + " modelo" + (filtrados.length !== 1 ? "s" : "");
    host.append(count);
    filtrados.forEach(p => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "seletor-item";
      btn.value = p.profile_id;
      btn.setAttribute("aria-pressed", selected.includes(p.profile_id) ? "true" : "false");
      btn.textContent = (typeof nomeExibicao === "function" ? nomeExibicao(p) : (p.name || p.profile_id));
      btn.addEventListener("click", () => {
        if (busy()) return;
        if (isSimple) {
          const ja = selected.includes(p.profile_id);
          selecionar(ja ? selected.filter(id => id !== p.profile_id) : [...selected, p.profile_id]);
        } else {
          selecionar(btn.getAttribute("aria-pressed") === "true" ? [] : [p.profile_id]);
        }
      });
      host.append(btn);
    });
  }
  // Leitura de documentos: o modal só propõe; aqui os valores entram pelo mesmo caminho da digitação (máscara, rascunho, validação).
  const donoDe = idx => idx == null ? draft.globals : draft.people[idx];
  function participantesInfo() { return {nomes: draft.people.map(p => p.nome_completo || ""), maximo: maximum}; }
  function valorAtual(idx, id) { return donoDe(idx)?.[id] ?? ""; }
  let ultimaLeitura = null;
  function aplicarLeitura(lista) {
    // lista: [{participante: índice|null, campo_id, valor}]; índice igual ao total cria o participante (se couber no perfil).
    const desfazer = {novos: 0, valores: []};
    lista.forEach(({participante, campo_id, valor}) => {
      if (participante === draft.people.length && participante < maximum) { draft.people.push({nome_completo: "", cpf: ""}); desfazer.novos++; }
      const dono = donoDe(participante);
      if (!dono) return;
      const campo = fields.find(f => form().canonical(f.id) === campo_id), tipo = campo?.tipo || ({cpf: "CPF", data_assinatura: "DATA"}[campo_id] || "TEXTO");
      const final = form().mascaras[tipo] ? form().mascaras[tipo].formatar(valor, true) : valor;
      desfazer.valores.push({dono, id: campo_id, antes: dono[campo_id]});
      dono[campo_id] = final;
      if (tipo === "ENDERECO") dono[campo_id + "_modo"] = "completo";
      touch(dono, campo_id);
    });
    ultimaLeitura = desfazer;
    changed(); render(); sincronizarAssinatura();
    return desfazer.valores.length;
  }
  function desfazerLeitura() {
    if (!ultimaLeitura) return;
    ultimaLeitura.valores.reverse().forEach(({dono, id, antes}) => { if (antes === undefined) delete dono[id]; else dono[id] = antes; });
    draft.people.splice(draft.people.length - ultimaLeitura.novos, ultimaLeitura.novos);
    ultimaLeitura = null;
    changed(); render(); sincronizarAssinatura();
  }
  // Data e local da assinatura são inputs fixos (fora de render()): refletem o rascunho depois da leitura.
  function sincronizarAssinatura() {
    $("data-assinatura").value = draft.globals.data_assinatura || "";
    $("local-assinatura").value = draft.globals.local_assinatura || "";
  }
  function pacoteProcesso() {
    // Pacote atual para o processamento (contrato ProcessInput da API local).
    if(!composed || !draft.output_id) return null;
    return {participants:form().participants(draft,fields),output_id:draft.output_id};
  }
  async function gerar() {
    if(atualizar().length||busy())return;
    const snapshot={profile_ids:[...selected],participants:form().participants(draft,fields),output_id:draft.output_id,revision};
    if(ignorarPendencias&&opcionais.length)snapshot.ignorar_pendencias=true;
    try {
      const forms = window.ContractoEtapa2?.formsSelecionados?.();
      if (Array.isArray(forms) && forms.length) snapshot.forms_selecionados = forms;
    } catch (_) {}
    const r=await window.ContractoEtapa2.gerar(snapshot);
    // Não prender na Conferência — com o trabalho aceito, avança
    // para Concluir onde o andamento é visível.
    if(r && r.status===202){window.ContractoUI.mostrarTela("etapa2");return;}
    if(r && r.status!==202){issues=r.data?.issues?.length ? r.data.issues : [{field:"Geração",message:r.data?.message || "Não foi possível gerar."}];atualizar();window.ContractoUI.toast(r.data?.message || "Confira os campos indicados.","error");controls.find(c=>c.input.hasAttribute("aria-invalid")&&!c.wrap.hidden)?.input.focus();}
  }
  async function conferir() {
    reviewing = true;
    const pendentes = atualizar();
    if (!selected.length) {
      window.ContractoUI.toast("Selecione ao menos um modelo para conferir.", "warning");
      window.ContractoUI.mostrarTela("inicio");
      return;
    }
    if (pendentes.length > 0) {
      window.ContractoUI.toast("Existem pendências no formulário. Revise os campos antes de avançar.", "warning");
      window.ContractoUI.mostrarTela("inicio");
      abrirListaPendencias();
      return;
    }
    if (opcionais.length && !ignorarPendencias) { window.ContractoUI.mostrarTela("inicio"); abrirListaPendencias(); return; }
    // Revalidação servidor antes de confirmar a conferência.
    try {
      const r = await window.ContractoAPI.request("POST", "/api/v1/profiles/preview", {profile_ids: selected, participants: form().participants(draft, fields)});
      // Em perfis simples só identidade, data e local travam; o resto é o que o usuário aceitou ignorar.
      const duros = (r.data.issues || []).filter(i => mode !== "simples" || ESSENCIAIS.includes(form().canonical(i.field)));
      if (r.status === 200 && duros.length) {
        issues = r.data.issues;
        atualizar();
        window.ContractoUI.toast("Há campos a corrigir. Revise os campos destacados.", "warning");
        return;
      }
      if (r.status !== 200) {
        window.ContractoUI.toast("Não foi possível conferir os dados. Tente de novo; se continuar, feche e abra o Contracto.", "warning");
        return;
      }
    } catch (_) {
      window.ContractoUI.toast("Serviço local indisponível. Feche e abra o Contracto.", "error");
      return;
    }

    window.ContractoConferencia.renderizar({ selected, catalog, fields, draft, maximum, agrupamento, nomeExibicao, form, values, irParaCampo, pendencias: opcionais.length });

    const btnVoltar = $("btn-conferir-voltar");
    const btnConfirmar = $("btn-conferir-confirmar");
    if (btnVoltar && !btnVoltar.dataset.ligado) {
      btnVoltar.dataset.ligado = "1";
      btnVoltar.addEventListener("click", () => window.ContractoUI.mostrarTela("inicio"));
    }
    if (btnConfirmar && !btnConfirmar.dataset.ligado) {
      btnConfirmar.dataset.ligado = "1";
      btnConfirmar.addEventListener("click", () => {
        // Contrato: a pergunta sobre extras vem antes, pois gerar e organizar são uma etapa só.
        if (mode === "simples") gerar();
        else window.ContractoEtapa2.confirmarExtras(gerar);
      });
    }

    // Reflete a composição atual nos formulários/extras da Etapa 2 antes de abrir.
    try { await window.ContractoEtapa2?.sincronizarContexto?.(); } catch (_) {}
    window.ContractoUI.mostrarTela("conferir");
  }

  // Recentes e .contracto (recentes.js): trabalho novo já com estes perfis; depois, os dados salvos no rascunho.
  async function comecarCom(nomeModo, ids) {
    if(busy())return false;
    marcarModo(nomeModo);window.ContractoEtapa2?.recomecar?.();window.ContractoUI.mostrarTela("inicio");zerarRascunho();renderProfilesList();
    await selecionar(ids);return composed;
  }
  function restaurarRascunho(participantes) { Object.assign(draft,form().restaurar(participantes,fields));draft.people.forEach(p=>form().completarEquivalencias(p));changed();render();sincronizarAssinatura(); }

  function preservarAtivo() {
    // Fase 0: espelha o legado (chk_preservar_dados): quando marcado, o reset
    // mantém pessoas + assinatura/destino; caso contrário, limpa tudo.
    try { return localStorage.getItem("contracto-preservar") === "1"; }
    catch (_) { return !!$("chk-preservar-dados")?.checked; }
  }

  function lembrarModo(nome) { try { localStorage.setItem("contracto-modo", nome); } catch (_) {} }
  function marcarModo(nome) { mode=nome;lembrarModo(nome);["simples","contrato","conversao"].forEach(n=>n===nome?$("modo-"+n)?.setAttribute("aria-current","page"):$("modo-"+n)?.removeAttribute("aria-current")); }
  // Limpa tudo que o formulário guarda (inclusive campos compartilhados de perfis como o ITBI) e os inputs fixos.
  function zerarRascunho(globaisMantidos = {}) {
    draft.people = [{ nome_completo: "", cpf: "" }];
    draft.globals = { data_assinatura: "", local_assinatura: "", ...globaisMantidos };
    draft.computed = []; draft.output_id = null;
    issues = []; reviewing = false; paginaAtual = 0; touchedGlobals.clear();
    window.ContractoLeitura?.limpar();
    $("pasta-saida").value = "";
    $("data-assinatura").value = draft.globals.data_assinatura;
    $("local-assinatura").value = draft.globals.local_assinatura;
  }

  function limparCampos() {
    if (preservarAtivo()) {
      // Preservar ligado (paridade com o legado): mantém o preenchimento; só invalida o trabalho gerado.
      window.ContractoEtapa2?.invalidar?.();
      window.ContractoEtapa2.atualizar();
      window.ContractoUI.toast("Nada foi apagado porque Manter dados para nova edição está marcado. Desmarque a opção para limpar os campos.", "info");
      return;
    }
    confirmarSeHouver(undefined, "Limpar campos?", "Os dados digitados de todos os participantes e da assinatura serão apagados. Os documentos já salvos na pasta não são afetados.", "Limpar campos", () => {
      zerarRascunho();
      fields = []; composed = false; maximum = 1; selected = [];
      renderProfilesList();
      if (mode === "contrato") {
        const contratoDefault = catalog.find(p => p.mode === "contrato") || catalog[0];
        if (contratoDefault) selecionar([contratoDefault.profile_id]);
      }
      window.ContractoEtapa2.invalidar();
      changed(); render(); preencherLocalPadrao();
      window.ContractoEtapa2.atualizar();
      window.ContractoUI.toast("Campos limpos.", "success");
    });
  }
  // Algo digitado fora do padrão do perfil? Calculados e o modo do endereço não contam; o Local vem das Configurações.
  function temDados(grupos = [...draft.people, {...draft.globals, local_assinatura: ""}]) {
    const digitado = (id, v) => { const f = fields.find(x => x.id === id), padrao = f?.valor_padrao || (f?.tipo === "CHECKBOX" ? (f.opcoes?.length ? f.opcoes : ["SIM", "NÃO"]).at(-1) : "");
      return !f?.calculo && !f?.formula && !id.endsWith("_modo") && String(v ?? "").trim() !== "" && String(v).toLowerCase() !== String(padrao).toLowerCase(); };
    return grupos.some(g => Object.entries(g).some(([id, v]) => digitado(id, v)));
  }
  // DESIGN.md §7: confirmação destrutiva com Cancelar primeiro (e focado); sem nada digitado, segue direto.
  function confirmarSeHouver(grupos, titulo, texto, botao, acao) {
    if (!temDados(grupos)) return acao();
    window.ContractoUI.abrirModal(titulo, texto, [{texto: "Cancelar"}, {texto: botao, perigo: true, aoClicar: acao}]);
  }

  // Último local digitado; na falta dele, o local padrão das Configurações (paridade com o legado).
  function preencherLocalPadrao() {
    try {
      const salvoLocal = localStorage.getItem("contracto-local-assinatura");
      if(salvoLocal && !draft.globals.local_assinatura) {
        draft.globals.local_assinatura = salvoLocal;
        const inputLocal = $("local-assinatura");
        if(inputLocal) inputLocal.value = salvoLocal;
      }
    } catch(e) {}
    // Paridade Tk (mw_etapa1: entry_local pré-preenchido com local_padrao):
    // o padrão do backend vale quando o usuário ainda não digitou nada.
    if (window.ContractoAPI && window.ContractoAPI.getSettings) {
      window.ContractoAPI.getSettings().then(r => {
        const padrao = r.status === 200 && r.data && typeof r.data.local_padrao === "string" ? r.data.local_padrao.trim() : "";
        if (padrao && !draft.globals.local_assinatura) {
          draft.globals.local_assinatura = padrao;
          const inputLocal = $("local-assinatura");
          if (inputLocal && !inputLocal.value) inputLocal.value = padrao;
          changed();
        }
      }).catch(() => {});
    }
  }

  function ligar() {
    // Pinta o skeleton imediatamente: a ponte pode levar segundos no boot.
    mostrarCarregamentoModelos();
    const btnLimparCampos = $("btn-limpar-campos");
    if (btnLimparCampos) btnLimparCampos.addEventListener("click", limparCampos);
    const chkPreservar = $("chk-preservar-dados");
    if (chkPreservar) {
      try { chkPreservar.checked = localStorage.getItem("contracto-preservar") === "1"; } catch (_) {}
      chkPreservar.addEventListener("change", () => {
        try { localStorage.setItem("contracto-preservar", chkPreservar.checked ? "1" : "0"); } catch (_) {}
      });
    }
    $("btn-gerar").addEventListener("click", conferir);
    $("btn-pagina-anterior").addEventListener("click", () => mudarPagina(-1));
    $("btn-pagina-proxima").addEventListener("click", () => mudarPagina(1));
    const todos=$("btn-selecionar-todos");
    if(todos)todos.addEventListener("click",()=>{
      if(busy()||!catalog.length||mode!=="simples")return;
      const simplesIds = catalog.filter(p=>p.mode === "formulario_simples" || catalog.every(item=>item.mode!=="formulario_simples")).map(p=>p.profile_id);
      selecionar(simplesIds);
    });
    document.querySelectorAll("[data-ir]").forEach(btn=>{
      btn.addEventListener("click",()=>{
        window.ContractoUI.mostrarTela("inicio");
        const alvo=document.getElementById(btn.dataset.ir);
        if(alvo){alvo.scrollIntoView({block:"center"});const foco=alvo.matches("button,input")?alvo:alvo.querySelector("button,input");if(foco)foco.focus();}
      });
    });
    $("btn-adicionar").addEventListener("click",()=>{if(busy()||draft.people.length>=maximum)return;draft.people.push({nome_completo:"",cpf:""});changed();render();});
    preencherLocalPadrao();
    ["data_assinatura","local_assinatura"].forEach(id=>{const input=$(id.replaceAll("_","-"));input.addEventListener("input",e=>{let val=e.target.value;if(id==="data_assinatura")val=form().mascarar(input,e,form().mascaras.DATA);draft.globals[id]=val.trim();if(id==="local_assinatura"){try{localStorage.setItem("contracto-local-assinatura",val.trim());}catch(e){}}changed();});input.addEventListener("focus",()=>{input.dataset.anterior=input.value;});input.addEventListener("blur",()=>{touchedGlobals.add(id);atualizar();});});
    const calBtn=$("btn-calendario-data");
    const dateInput=$("data-assinatura");
    if(calBtn && dateInput) calBtn.addEventListener("click",()=>window.ContractoCalendario.abrir(dateInput,val=>{draft.globals.data_assinatura=val;changed();},calBtn));
    $("btn-pasta").addEventListener("click",async()=>{if(busy())return;try{const r=await window.ContractoAPI.selectOutput();if(r.cancelled)return;if(r.selection_id){draft.output_id=r.selection_id;$("pasta-saida").value=r.name || "Pasta selecionada";changed();}else window.ContractoUI.toast("Não foi possível selecionar a pasta.","error");}catch(_){window.ContractoUI.toast("Não foi possível abrir a janela de seleção. Tente de novo.","error");}});
    ["simples","contrato"].forEach(name=>$("modo-"+name).addEventListener("click",()=>{
      if(busy())return;marcarModo(name);
      window.ContractoUI.mostrarTela("inicio");
      selected=[];fields=[];composed=false;maximum=1;
      renderProfilesList();
      if(mode === "contrato") {
        const contratoDefault = catalog.find(p=>p.mode === "contrato") || catalog[0];
        if(contratoDefault) selecionar([contratoDefault.profile_id]);
      } else {
        selecionar([]);
      }
      window.ContractoEtapa2.atualizar();
    }));
    window.ContractoPerfis.ligar();

    // Reabre no último modo usado (Conversão é restaurada por conversao.js).
    let salvo = null;
    try { salvo = localStorage.getItem("contracto-modo"); } catch (_) {}
    if (salvo === "simples") marcarModo("simples");
    carregamento=carregar();
  }

  // Skeleton visível antes mesmo da ponte: evita o texto morto no arranque.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      if (!catalog.length && $("lista-formularios") && !$("lista-formularios").children.length) mostrarCarregamentoModelos();
    });
  }
  window.ContractoPerfis.iniciar({
    catalogo: () => catalog,
    definirCatalogo: (novo) => { catalog = novo; },
    // CRUD na aba Perfis também atualiza a Etapa 1 sem perder a seleção.
    aoAtualizarCatalogo: () => { if (loaded) { renderProfilesList(); atualizar(); } },
    recarregarCatalogo,
    recarregar: carregar,
    nomeExibicao
  });
  window.ContractoEtapa1={
    ligar,
    atualizar,
    conferir,
    naoGerado:()=>!!avisoFechar,
    gravarRascunho:()=>rascunhoPendente?.(), // Recentes grava antes de listar, sem esperar o atraso
    temDados,
    carregarTelaPerfis:()=>window.ContractoPerfis.carregarTela(),
    pacoteProcesso,
    irParaCampo, participantesInfo, valorAtual, aplicarLeitura, desfazerLeitura,
    comecarCom, restaurarRascunho, catalogo:async()=>{await carregamento;return catalog;},
    composto:()=>composed,
    modo:()=>mode,
    perfilIds:()=>[...selected],
    composicao:()=>ultimaComposicao,
    reconectar:()=>!loaded ? carregar() : (!composed && selected.length ? selecionar(selected) : (schedulePreview(),atualizar()))
  };
})();
