const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path'), assert=require('node:assert/strict');
const source=name=>fs.readFileSync(path.join(__dirname,'../frontend/js',name),'utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function atualizacaoAoAbrir(){
 for(const [ativo,esperado] of [[true,1],[false,0]]){
  let ofertas=0,agendados=[];
  const el={dataset:{},setAttribute(){},addEventListener(){}};
  const window={ContractoAPI:{disponivel:()=>true,aoPronto(){},request:async(m,p)=>({status:200,data:p.endsWith('/settings')?{verificar_atualizacoes:ativo}:{}})},
   ContractoUI:{aplicarTemaInicial(){},toast(){},atualizacaoAoAbrir:async()=>{ofertas++}},ContractoEtapa1:{ligar(){},atualizar(){}},ContractoEtapa2:{ligar(){},atualizar(){}}};
  vm.runInNewContext(source('app.js'),{window,document:{readyState:'complete',getElementById:()=>el},setTimeout:(fn,ms)=>{agendados.push([fn,ms]);return 0},clearTimeout(){}});
  await flush();await window.ContractoApp.verificar();await window.ContractoApp.verificar();
  const auto=agendados.filter(([,ms])=>ms>=5000);
  assert.equal(auto.length,1,'agenda uma única vez por sessão');
  await auto[0][0]();assert.equal(ofertas,esperado);
 }
 console.log('PASS verificação de atualização ao abrir: atrasada, uma vez, respeita a configuração');
}
async function bootstrap(){
 const elements=new Map();
 const make=()=>({dataset:{},children:[],addEventListener(k,fn){this[k]=fn},append(n){this.children.push(n)},set textContent(v){this.text=v;this.children=[]}});
 for(const id of ['btn-gerar','btn-finalizar','btn-pasta'])elements.set(id,make());
 let calls=0,one=0,two=0,prontoCb=null;
  const events={};
  const document={readyState:'complete',getElementById:id=>elements.get(id),createElement:make};
  const window={ContractoAPI:{disponivel:()=>true,aoPronto:fn=>{prontoCb=fn},request:async()=>({status:++calls===1?503:200})},
   ContractoUI:{aplicarTemaInicial(){},toast(){}},ContractoEtapa1:{ligar(){one++},atualizar(){},reconectar(){}},
   ContractoEtapa2:{ligar(){two++},atualizar(){},reconectar(){}},addEventListener(k,fn){events[k]=fn}};
  // 3 chamadas: health (503), health (200), capabilities
  vm.runInNewContext(source('app.js'),{window,document,setTimeout,clearTimeout});
await flush();assert.equal(window.ContractoApp.pronto(),false);
  await window.ContractoApp.iniciar();await flush();
  assert.equal(window.ContractoApp.pronto(),true);assert.equal(calls,3);assert.equal(one,1);assert.equal(two,1);
 prontoCb();prontoCb();await flush();
 assert.equal(one,1);assert.equal(two,1);
 console.log('PASS bootstrap 503 -> retry 200; duplicate ready events');
}
function fields(){
 const window={};vm.runInNewContext(source('form-state.js'),{window});const f=window.ContractoForm;
 const definitions=[{id:'endereco',escopo:'participante'},{id:'regime',escopo:'global'},{id:'segredo',visivel_quando:[{regime:['B']}],limpar_quando_oculto:true}];
 const draft={people:[{nome_completo:'A',cpf:'52998224725',endereco:'Rua A',segredo:'oculto'},{nome_completo:'B',cpf:'11144477735',endereco:'Rua B'}],globals:{regime:'A',data_assinatura:'14/09/2026',local_assinatura:'QA'}};
 const result=f.participants(draft,definitions);
 assert.equal(result[0].campos_dinamicos.endereco,'Rua A');assert.equal(result[1].campos_dinamicos.endereco,'Rua B');
 assert.equal(result[0].endereco,undefined);assert.equal(result[0].campos_dinamicos.segredo,'');
 assert.equal(result[1].campos_dinamicos.regime,'A');assert.equal(draft.people[0].segredo,'oculto');
 // Reabrir (Recentes/.contracto): o inverso devolve cada valor ao dono certo, pessoa ou campo compartilhado.
 // Equivalências: reabrir completa o nome que falta; trocar de modelos atualiza pelo nome que estava na tela.
 assert.deepEqual(f.completarEquivalencias({estadoCivil:'DIVORCIADO(A)',mantemUniaoEstavel:'NÃO',comprador_telefone:'(88) 9'}),{estadoCivil:'DIVORCIADO(A)',mantemUniaoEstavel:'NÃO',comprador_telefone:'(88) 9',telefone:'(88) 9',estado_civil:'Divorciado(a)'});
 assert.equal(f.completarEquivalencias({estado_civil:'União Estável'}).mantemUniaoEstavel,'SIM');
 assert.equal(f.completarEquivalencias({estado_civil:'Casado(a)'}).estadoCivil,'CASADO(A)');
 const troca=f.completarEquivalencias({estadoCivil:'CASADO(A)',estado_civil:'Solteiro(a)'},new Set(['estadoCivil']));
 assert.equal(troca.estado_civil,'Casado(a)');
 assert.equal(f.completarEquivalencias({estadoCivil:'CASADO(A)',estado_civil:'Solteiro(a)'},new Set(['estado_civil'])).estadoCivil,'SOLTEIRO(A)');
 assert.equal(f.completarEquivalencias({estadoCivil:'CASADO(A)',estado_civil:'Solteiro(a)'}).estado_civil,'Solteiro(a)','reabrir não sobrescreve');
 const volta=f.restaurar(result,definitions);
 assert.deepEqual(volta.people.map(p=>[p.nome_completo,p.endereco]),[['A','Rua A'],['B','Rua B']]);
 assert.equal(volta.globals.regime,'A');assert.equal(volta.people[1].regime,undefined);assert.equal(volta.globals.local_assinatura,'QA');
 const imovel=f.restaurar([{nome_completo:'A',campos_dinamicos:{imovel_cidade:'Granja',imovel:'Rua C'}}],[{id:'imovel',escopo:'global',tipo:'ENDERECO'}]);
 assert.deepEqual(JSON.parse(JSON.stringify(imovel.globals)),{data_assinatura:'',local_assinatura:'',imovel_cidade:'Granja',imovel:'Rua C'},'partes do endereço compartilhado');
  assert.equal(f.cpfValid('529.982.247-25'),true);assert.equal(f.cpfValid('11111111111'),false);
  assert.equal(f.dateValid('31/02/2026'),false);assert.equal(f.dateValid('29/02/2024'),true);
  // Aliases legados if_field/formula + paginação por aba/agrupamento.
  assert.equal(f.visible({id:'x',if_field:[{regime:['B']}]},{regime:'B'},1),true);
  assert.equal(f.visible({id:'x',if_field:[{regime:['B']}]},{regime:'A'},1),false);
  assert.equal(f.paginaDe({id:'x',aba:'Residência'},{'Residência':'Residência, renda e imóvel'}),'Residência, renda e imóvel');
  assert.equal(f.paginaDe({id:'x',aba:'Geral'},{}),'Geral');
  console.log('PASS canonical serialization, globals, hidden fields, CPF and dates');
}
function modal() {
  const registry = new Map();
  function el(tag, id) {
    const e = {tag, id: id || null, children: [], attrs: {}, dataset: {}, handlers: {},
      textContent: "", innerHTML: "", hidden: false, style: {}, parentElement: null,
      _classes: new Set(),
      get className() { return [...e._classes].join(" "); },
      set className(v) { e._classes = new Set(String(v || "").split(/\s+/).filter(Boolean)); },
      get classList() {
        return {
          add: (c) => e._classes.add(c),
          remove: (c) => e._classes.delete(c),
          contains: (c) => e._classes.has(c),
        };
      },
      setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; },
      removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(k, fn) { this.handlers[k] = fn; },
      append(...nodes) { for (const n of nodes) { n.parentElement = this; this.children.push(n); } },
      replaceWith(other) {
        const pai = this.parentElement;
        if (pai) {
          const i = pai.children.indexOf(this);
          if (i >= 0) pai.children[i] = other;
          other.parentElement = pai;
        }
        if (this.id) registry.set(this.id, other);
      },
      replaceChildren() { this.children = []; },
      querySelector(sel) {
        const all = this.querySelectorAll(sel);
        return all[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (["button", "input", "select", "iframe"].includes(c.tag)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      focus() { e.focused = true; },
      click() { if (this.handlers.click) this.handlers.click(); },
      contains(n) { return n === this || this.children.some((c) => c === n || (c.contains && c.contains(n))); },
      winfo_exists: undefined,
    };
    if (id) registry.set(id, e);
    return e;
  }
  const overlay = el("div", "overlay"); overlay.hidden = true;
  const titulo = el("h2", "modal-titulo");
  const corpo = el("div", "modal-corpo");
  const acoes = el("div", "modal-acoes");
  const app = el("div", "app");
  overlay.append(titulo, corpo, acoes);
  const keyHandlers = [];
  const document = {
    readyState: "complete",
    activeElement: null,
    contains: () => true,
    getElementById: (id) => registry.get(id) || null,
    createElement: (tag) => el(tag),
    querySelectorAll: () => [],
    querySelector: (sel) => {
      if (sel === ".modal") {
        const m = el("div");
        return m;
      }
      const alvos = [];
      for (const [, node] of registry) {
        const achados = node.querySelectorAll(sel);
        for (const a of achados) alvos.push(a);
      }
      return alvos[0] || null;
    },
    addEventListener: (k, fn) => keyHandlers.push([k, fn]),
  };
  const window = { addEventListener: () => {} }; // ui.js liga o aviso de beforeunload
  vm.runInNewContext(source("ui.js"), { window, document, setTimeout, clearTimeout });
  const ui = window.ContractoUI;
  ui.abrirModal("Título", "corpo", [{ texto: "Ok", primario: true }]);
  assert.equal(overlay.hidden, false);
  // Faixa com X: o título deve estar dentro de um contêiner com botão fechar.
  const faixa = titulo.parentElement;
  assert.ok(faixa && faixa !== overlay, "título dentro da faixa do modal");
  assert.ok(faixa.classList.contains("modal-titulo-faixa"), "faixa com classe");
  const botoes = acoes.querySelectorAll("button");
  assert.equal(botoes.length, 1);
  const x = faixa.children.find((c) => c.tag === "button" && c.attrs["aria-label"] === "Fechar diálogo");
  assert.ok(x, "botão X presente");
  assert.equal(x.attrs["aria-label"], "Fechar diálogo");
  // Escape fecha e Escape com overlay oculto não quebra.
  const esc = keyHandlers.find(([k]) => k === "keydown");
  assert.ok(esc, "handler de teclado registrado");
  esc[1]({ key: "Escape", preventDefault() {} });
  assert.equal(overlay.hidden, true);
  console.log("PASS modal com faixa, X e Escape");
}
async function extrasLifecycle(){
  const registry=new Map();
  function el(tag,id){
    const e={tag,id:id||null,children:[],attrs:{},dataset:{},handlers:{},textContent:"",hidden:false,disabled:false,value:"",style:{},parentElement:null,_classes:new Set(),
      get className(){return [...e._classes].join(" ");},
      set className(v){e._classes=new Set(String(v||"").split(/\s+/).filter(Boolean));},
      get classList(){return{add:c=>e._classes.add(c),remove:c=>e._classes.delete(c),contains:c=>e._classes.has(c),toggle:(c,on)=>{on?e._classes.add(c):e._classes.delete(c);}};},
      setAttribute(k,v){this.attrs[k]=v;},getAttribute(k){return this.attrs[k];},
      addEventListener(k,fn){this.handlers[k]=fn;},
      prepend(){},append(...ns){for(const n of ns){n.parentElement=this;this.children.push(n);}},
      replaceChildren(){this.children=[];},
      querySelector(){return el("input");},closest(){return el("div");},
      querySelectorAll(){const out=[];const walk=n=>{for(const c of n.children||[]){if(["button","input","select","iframe"].includes(c.tag))out.push(c);walk(c);}};walk(this);return out;},
      click(){if(this.handlers.click)this.handlers.click();},
      focus(){}};
    if(id)registry.set(id,e);
    return e;
  }
  for(const id of ['opcoes-processamento','secao-forms-dinamicos','secao-docs-extras','btn-finalizar','formato-opcoes','formato-saida','capacidade-formato','btn-anexo','anexo-tipo','organizacao-pasta','organizacao-formato','pasta-saida','btn-cancelar','btn-retomar','btn-voltar','fila-barra','btn-fila','lista-anexos','lista-forms-etapa2','lista-docs-extras','estado-trabalho','fila-status','fila-detalhe','manifesto-status','manifesto-resumo','lista-resultados','btn-abrir-pasta'])registry.set(id,el("div",id));
  registry.get("fila-barra").parentElement=el("div");
  const document={readyState:"complete",hidden:false,getElementById:id=>registry.get(id)||null,createElement:t=>el(t),addEventListener(){},querySelectorAll:()=>[],querySelector:()=>el("div")};
  const window={
    ContractoAPI:{selectAttachment:async()=>({selection_id:"s1",name:"extra-qa.pdf"}),request:async()=>({status:200,data:{}}),openResult:async()=>({ok:true})},
    ContractoUI:{icone(){return {}},toast(){},mostrarTela(){},sincronizarStepper(){}},
    ContractoEtapa1:{modo:()=>"contrato",atualizar(){},composicao:()=>({formularios:[{nome:"DOC A",geracao:"por_participante"}],documentos_extras:[{rotulo:"Contrato",nome_padrao:"CONTRATO"}]})},
    ContractoApp:{pronto:()=>true}};
  vm.runInNewContext(source("etapa2.js"),{window,document,setTimeout,clearTimeout,console});
  const etapa2=window.ContractoEtapa2;
  await etapa2.sincronizarContexto();
  const btn=registry.get("lista-docs-extras").querySelectorAll().find(n=>n.tag==="button");
  assert.ok(btn,"botão Selecionar do documento extra na Conferência");
  btn.click();await flush();
  const sel=()=>Array.from(etapa2.extrasSelecionados());
  assert.deepEqual(sel(),["CONTRATO"],"extra escolhido na Conferência");
  // Regressão: gerar (receberBase) não pode descartar os extras antes do FINALIZAR.
  etapa2.receberBase({job_id:"j",file_ids:["f1"],files:[]});await flush();
  assert.deepEqual(sel(),["CONTRATO"],"extra preservado após gerar");
  etapa2.recomecar();
  assert.deepEqual(sel(),[],"novo trabalho limpa extras");
  console.log("PASS extras da Conferência sobrevivem à geração");
  // Decisão 9: PDF/A sem Ghostscript não vira PDF comum em silêncio; trava a conclusão e explica.
  etapa2.capacidades({pdf:true,word:false,ghostscript:false});registry.get("formato-saida").value="PDF/A-2b";etapa2.atualizar();
  assert.equal(registry.get("btn-finalizar").disabled,true,"PDF/A sem Ghostscript trava a conclusão");
  assert.equal(registry.get("formato-saida").value,"PDF/A-2b","formato não troca sozinho");
  assert.match(registry.get("capacidade-formato").textContent,/Ghostscript/);
  registry.get("formato-saida").value="PDF";etapa2.atualizar();
  assert.ok(!registry.get("capacidade-formato").classList.contains("erro"),"PDF comum tira o aviso de erro");
  console.log("PASS PDF/A sem Ghostscript bloqueia com aviso");
  // Regressão: job.error é {code,message}; usado como texto, o poll lançava e a tela ficava ocupada para sempre.
  const enviados=[];let cancelarProgresso=null;
  let estado={job_id:"j2",status:"running",completed:0,total:2};
  Object.assign(window.ContractoAPI,{getCapabilities:async()=>({}),getJob:async()=>({status:200,data:estado}),
    request:async(m,p,corpo)=>{enviados.push([p,corpo]);return {status:p.endsWith("/generate")?202:200,data:{job_id:"j2"}};}});
  window.ContractoUI.abrirProgresso=(t,o)=>{cancelarProgresso=o.aoCancelar;return {atualizar(){},fechar(){}};};
  try {
    await etapa2.gerar({profile_ids:["p"],participants:[],output_id:"o"});await flush();
    assert.equal(etapa2.ocupado(),true,"trabalho em andamento");
    await cancelarProgresso();
    assert.equal(JSON.stringify(enviados.at(-1)),'["/api/v1/jobs/j2/cancel",{}]',"cancelar envia corpo {} (null é recusado pela API)");
    estado={job_id:"j2",status:"failed",error:{code:"generation_failed",message:"Não foi possível gerar todos os formulários"}};
    etapa2.reconectar();await flush();await flush();
    assert.equal(etapa2.ocupado(),false,"falha libera a tela");
    assert.equal(registry.get("fila-detalhe").textContent,"Não foi possível gerar todos os formulários");
    // Contrato em uma etapa só: concluída a geração, a organização é enviada sem outro clique.
    window.ContractoEtapa1.pacoteProcesso=()=>({participants:[],output_id:"o"});
    estado={job_id:"j2",status:"completed",file_ids:["f1"],files:[{file_id:"f1",name:"DOC A - X.pdf"}]};
    await etapa2.gerar({profile_ids:["p"],participants:[],output_id:"o"});await flush();await flush();await flush();
    const processo=enviados.find(([p])=>p==="/api/v1/jobs/process");
    assert.ok(processo,"geração concluída dispara a organização");
    assert.equal(JSON.stringify(processo[1].file_ids),'["f1"]');
  } finally { etapa2.recomecar(); } // para o polling: sem isto uma falha aqui deixava o Node preso
  console.log("PASS falha do trabalho mostra o motivo e libera a tela; cancelar com corpo");
}
// Regressão: a tela de Conversão ficava em "Convertendo…" para sempre quando o trabalho concluía
// (o render do resultado lançava ReferenceError e o poll engolia o erro).
async function conversaoConclui(){
 const make=()=>{const e={dataset:{},children:[],style:{},value:'',hidden:false,classList:{toggle(){},add(){},remove(){}},
  addEventListener(k,fn){e[k]=fn},append(...n){e.children.push(...n)},prepend(){},replaceChildren(){e.children=[]},
  setAttribute(){},removeAttribute(){},querySelector:()=>make(),closest:()=>make(),getBoundingClientRect:()=>({left:0,right:0,top:0,bottom:0})};return e};
 const ids=new Map(),$=id=>{if(!ids.has(id))ids.set(id,make());return ids.get(id)};
 const modais=[],progresso={abertos:0,fechados:0};
 const job={job_id:'j1',status:'completed',completed:1,total:1,file_ids:['f1'],files:[{name:'a.pdf',size_bytes:2048,file_id:'f1'}]};
 const api={selectDocuments:async()=>({}),selectOutput:async()=>({selection_id:'o1',name:'Docs'}),
  getCapabilities:async()=>({ghostscript:true}),getJob:async()=>({status:200,data:job}),
  request:async(m,p)=>p==='/api/v1/jobs/convert'?{status:202,data:{job_id:'j1'}}:{status:404,data:{}}};
 const window={ContractoAPI:api,ContractoApp:{pronto:()=>true},
  ContractoUI:{toast(){},abrirModal:(...a)=>modais.push(a),icone:make,mostrarTela(){},
  abrirProgresso:()=>{progresso.abertos++;return{atualizar(){},fechar(){progresso.fechados++}}}}};
 const document={readyState:'complete',getElementById:$,createElement:make,querySelector:()=>make(),addEventListener(){}};
 vm.runInNewContext(source('conversao.js'),{window,document,setTimeout:fn=>0,clearTimeout(){},crypto:{getRandomValues:a=>a},Uint8Array,Date,Math});
 window.ContractoConversao.ligar();await flush();
 window.ContractoConversao.receberArrasto({selection_ids:['a1'],names:['x.pdf']});
 await $('btn-conversao-pasta').click();await flush();
 $('conversao-formato').value='PDF/A-2b';
 await $('btn-converter').click();await flush();await flush();
 assert.equal(modais.length,1,'conclusão deve abrir o aviso de conversão concluída');
 assert.deepEqual(progresso,{abertos:1,fechados:1},'modal de progresso aberto e fechado ao concluir');
 console.log('PASS conversão conclui e libera a tela');
}
function paletas(){
 const window={},estilo={},raiz={dataset:{},style:{setProperty(k,v){estilo[k]=v},removeProperty(k){delete estilo[k]}}};
 vm.runInNewContext(source('paletas.js'),{window,document:{documentElement:raiz}});
 const P=window.ContractoPaletas,hex=v=>/^#[0-9A-F]{6}$/i.test(v);
 assert.ok(P.lista.length>=18,'todas as paletas disponíveis');
 for(const {id} of P.lista)for(const escuro of [false,true]){
  const t=P.tokens(id,escuro),onde=id+(escuro?' escuro':' claro');
  assert.ok(P.contraste(t['--c-text'],t['--c-surface'])>=4.5,'texto legível: '+onde);
  assert.ok(P.contraste(t['--c-text-secondary'],t['--c-surface'])>=4.5,'texto secundário legível: '+onde);
  assert.ok(P.contraste(t['--c-on-impacto'],t['--c-impacto'])>=4.5,'texto do botão principal legível: '+onde);
  assert.ok(P.contraste(t['--c-control-border'],t['--c-surface'])>=3,'borda de campo visível: '+onde);
  assert.ok(P.contraste(t['--c-impacto-marca'],t['--c-surface'])>=3,'marca de progresso visível: '+onde);
  assert.ok([t['--c-text'],t['--c-impacto'],t['--c-control-border']].every(hex),'cores em hex: '+onde);
 }
 assert.equal(P.aplicar('marinho',true),true);assert.equal(raiz.dataset.paleta,'marinho');assert.equal(estilo['--c-bg'],'#172D4D');
 assert.equal(P.aplicar('',true),false);assert.equal(raiz.dataset.paleta,undefined);assert.equal(estilo['--c-bg'],undefined,'Personalizada remove as cores da paleta');
 assert.ok(P.contraste(P.legivel('#00234E','#182537',4.5),'#182537')>=4.5,'cor livre escura vira texto legível no escuro');
 console.log('PASS paletas: contraste nos dois temas e volta para Personalizada');
}
function pendenciasFormato(){
 const make=()=>({classList:{add(){}},append(){},addEventListener(){}});let aberto=null,foi=null;
 const window={ContractoUI:{abrirModal:(t,c,b)=>{aberto={t,b}},fecharModal(){},icone:make}};
 vm.runInNewContext(source('paginacao.js'),{window,document:{createElement:make}});
 const L=window.ContractoPaginacao.listaPendencias, vazio={texto:'Endereço — Preencha',erro:{field:'endereco'}}, ruim={texto:'CPF do cônjuge — inválido',erro:{field:'conjuge_cpf'},formato:true};
 L({bloqueios:[],opcionais:[vazio],ir(){},gerarMesmoAssim(){}});
 assert.equal(aberto.b.find(b=>b.primario).texto,'Conferir mesmo assim','campo vazio segue relaxado');
 L({bloqueios:[],opcionais:[vazio,ruim],ir:(t,e)=>{foi=e.field},gerarMesmoAssim(){}});
 assert.equal(aberto.t,'Valores fora do formato');assert.equal(aberto.b.find(b=>b.primario).texto,'Corrigir');
 assert.ok(aberto.b.some(b=>b.texto==='Seguir assim mesmo'&&!b.primario),'seguir fica secundário');
 aberto.b.find(b=>b.primario).aoClicar();assert.equal(foi,'conjuge_cpf','Corrigir leva ao campo fora do formato');
 console.log('PASS pendências: erro de formato pede correção, vazio segue relaxado');
}
(async()=>{fields();paletas();pendenciasFormato();await atualizacaoAoAbrir();await bootstrap();modal();await extrasLifecycle();await conversaoConclui();})().catch(error=>{console.error(error);process.exitCode=1});
