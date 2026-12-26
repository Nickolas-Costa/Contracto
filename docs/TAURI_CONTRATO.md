# Contrato nativo UI ↔ shell (pywebview hoje, Tauri v2 depois)

Fonte única: `frontend/js/api.js`. O resto do front só chama `ContractoAPI.*`; trocar o
shell é implementar estes comandos no novo shell. A API HTTP (`/api/v1/*`) não muda.

## Comandos nativos

Nome fixo, argumentos **nomeados** (Tauri `invoke(nome, args)`); sob pywebview viram
métodos de `pywebview.api` com os mesmos argumentos na ordem abaixo.

| Comando | Argumentos | Retorno | Regra de segurança |
|---|---|---|---|
| `request` | `method`, `path`, `payload?` | `{status, data}` | Só `GET/POST/PUT/DELETE`; `path` casa `^/api/v1/[A-Za-z0-9/%._-]+$`; corpo ≤ 1 MiB; token e `Origin` anexados **pelo shell**, nunca pela página; página não autorizada → `403 unauthorized_page` |
| `select_file` | — | `{selection_id, name}` \| `{cancelled}` \| `{code}` | Diálogo nativo; PDF/RTF; registra seleção `file` |
| `select_template` | — | idem | PDF/HTML/HTM; seleção `template` (arquivo do modelo de um perfil) |
| `select_output` | — | idem | Diálogo de pasta; seleção `directory` |
| `select_backup` | — | idem | `.zip`; seleção `backup` |
| `select_documents` | — | `{selection_ids, names, rejected?}` | Multi-seleção PDF/RTF/DOC/DOCX; seleção `convert` |
| `import_profile` | — | `{ok, nome}` \| `{ok:false, code}` | `.json` ≤ 1 MiB, validado como perfil |
| `export_profile` | `nome` | `{ok, nome}` | Diálogo de salvar `.json` |
| `open_result` | `job_id` | `{ok, code}` | Só resultado concluído, por ID; abre a pasta |
| `open_recent` | `criado_em` | `{ok, code}` | Pasta de um trabalho de Recentes, achada pela data no histórico (`recent_dir` no sidecar); só pasta existente (`folder_missing`); sob pywebview: `unsupported` |
| `open_file` | `file_id` | `{ok, code}` | Só PDF de seleção válida; leitor padrão |
| `get_file` | `file_id` | `{ok, base64}` \| `{ok:false, code}` | ≤ 20 MiB; só seleção `file` |
| `check_update` | — | `{ok, available, version, notes, portable}` \| `{ok:false, code}` | única chamada de rede; a pedido do usuário e, se não desligada em Configurações, uma vez ~8 s após abrir; sob pywebview: `unsupported` |
| `install_update` | — | `{ok, code}` | recusa com `job_active`; na cópia portátil só abre a página de versões; em caso de sucesso o app fecha |
| `set_unsaved` | `ativo` | `{ok}` | só um booleano, sem dado de cliente: com ele ligado, fechar a janela pergunta antes (dados digitados que ainda não viraram documento); sob pywebview: `unsupported` |

A página **nunca** recebe caminho, token nem porta. `selection_id`/`file_id` são
capacidades opacas (`app/api/selections.py`, TTL 12 h, revogadas ao encerrar).

## Eventos shell → página

| Evento | Como | Payload |
|---|---|---|
| Ponte pronta | pywebview: `pywebviewready`; Tauri: `window.__TAURI__` presente no carregamento | — |
| Arquivos soltos na janela | o shell chama `ContractoArrasto.receberArrasto(r, x, y)` (pywebview, só na dropzone da Conversão: `ContractoConversao.receberArrasto(r)`; Tauri: `webview.eval` após `onDragDropEvent`); o roteador entrega à Conversão (tela Conversão) ou à Leitura de documentos (Simples/Contrato) | `{selection_ids, names, rejected?}` ou `{code}` |

O shell registra cada caminho solto como seleção `convert` (mesma validação do
`select_documents`) e entrega só IDs.

## Sidecar Python (`app/sidecar.py`)

Para o Tauri, o backend roda sem janela:

```
python app/sidecar.py        # em produção: sidecar/Contracto_sidecar.exe (PyInstaller onedir, em `resources`)
```

- **stdout**, 1ª linha `{"event":"starting"}` (mutex adquirido, servidor carregando) ou `{"event":"already_running"}`; a seguinte: `{"event":"ready","origin":"http://127.0.0.1:<porta>","token":"…","version":"…"}`.
  O token só trafega por este pipe e fica na memória do processo Rust.
- **stdin** (canal de controle, só o processo pai): um JSON por linha.

| Comando | Efeito | Resposta |
|---|---|---|
| `{"id","cmd":"register","kind":"file|directory|convert|backup","path"}` | autoriza o caminho escolhido no diálogo nativo | `{"id","ok":true,"selection_id","name"}` |
| `{"id","cmd":"result_dir","job_id"}` | caminho da pasta de um job concluído (para abrir) | `{"id","ok":true,"path"}` |
| `{"id","cmd":"file_path","file_id"}` | caminho de um PDF autorizado (leitor padrão) | `{"id","ok":true,"path"}` |
| `{"id","cmd":"import_profile","path"}` | importa o `.json` escolhido no diálogo | `{"id","ok":true,"result":{"ok","nome"\|"code"}}` |
| `{"id","cmd":"export_profile","nome","path"}` | grava o perfil no destino escolhido | idem |
| `{"cmd":"shutdown"}` ou EOF | encerra servidor e jobs | — |

Erros: `{"id","ok":false,"code":"invalid_request|unknown_command|failed"}` (sem caminho
nem dado do usuário). Cobertura: `tests/test_sidecar.py` (inclui processo real).

## Mapeamento Tauri previsto

| Comando | Implementação no Rust |
|---|---|
| `request` | `reqwest`/`hyper` para `origin` com `Authorization: Bearer` + `Origin`; mesma allowlist e limite do `ShellBridge.request` |
| `select_*`, `export_profile` | `tauri-plugin-dialog` → caminho → `register` no sidecar |
| `import_profile` | diálogo → caminho → `import_profile` no sidecar (limite de 1 MiB lá) |
| `open_result`, `open_recent`, `open_file` | `result_dir`/`recent_dir`/`file_path` no sidecar → `explorer.exe` com o caminho devolvido |
| `get_file` | `GET /api/v1/files/{id}` com limite de 20 MiB → base64 |
| `check_update`, `install_update` | `tauri-plugin-updater` chamado pelo Rust (`latest.json` da release, assinatura minisign) |
| arrasto | `onDragDropEvent` → `register(convert)` → `eval` de `ContractoArrasto.receberArrasto` |

Sem `capabilities` para a página (os diálogos são chamados pelo Rust, não pelo JS), sidecar iniciado só pelo caminho fixo `sidecar/Contracto_sidecar.exe` (**um** executável). CSP idêntica à do `index.html` atual.

## Implementação (`src-tauri/`)

- `src-tauri/src/main.rs` implementa todos os comandos acima; a página roda em `http://tauri.localhost`
  (`frontendDist = ../frontend`), sem capabilities (a página só alcança os comandos do app).
- Os comandos com argumento composto usam `rename_all = "snake_case"` (`job_id`, `file_id`): o padrão do Tauri
  esperaria camelCase e quebraria o contrato.
- O sidecar é uma pasta (`resources` → `sidecar/` ao lado do executável, PyInstaller onedir: não extrai 60 MB a
  cada abertura); o Rust o inicia numa thread com `CREATE_NO_WINDOW`. A janela nasce oculta e aparece quando o
  sidecar responde `starting`; os comandos esperam o `ready` (até 60 s). Segunda instância: `already_running`,
  a janela nunca aparece.
- Fechar a janela com trabalho na fila ou em execução (`GET /api/v1/jobs`) pede confirmação antes de encerrar o sidecar.
- Arrasto: o Rust chama `ContractoArrasto.arrastar(x, y)` (destaque) e `receberArrasto(r, x, y)`; o roteador
  (`frontend/js/leitura.js`) decide pela tela aberta: na Conversão só vale o que cair na zona; em Simples/Contrato
  qualquer ponto da janela abre a Leitura de documentos.
  Se o pai morrer, o EOF do stdin encerra o sidecar.
- Build: `.venv/Scripts/python.exe scripts/build_sidecar.py` e depois `npm install` + `npx tauri build`
  (instalador NSIS em `src-tauri/target/release/bundle/nsis/`).

## Testes que travam o contrato

- `tests/api_adapter.cjs` (via `test_form_state_js.py`): cada função de `ContractoAPI`
  chama o comando certo com os argumentos certos sob pywebview, Tauri e sem shell.
- `tests/test_webview_bridge.py`: allowlist pública da ponte atual.
- `tests/test_frontend_base.py::test_shell_isolado_no_adaptador`: nada fora do `api.js`
  conhece `pywebview`/`__TAURI__`.
