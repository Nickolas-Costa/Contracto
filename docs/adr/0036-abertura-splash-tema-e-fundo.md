# ADR 0036 — Tela de abertura, tema no primeiro desenho e fundo escolhível

- **Estado:** aceita e implementada na 5.10.0. Pendências de design no fim.
- **Data:** 2026-12-06
- **Relaciona:** ADR 0033 (tempo de abertura), ADR 0018 (fundo decorativo), `docs/DESIGN_SYSTEM.md`.

## Contexto

A abertura mostrava uma roda girando sobre um painel liso, e o tema era aplicado só depois dos 17 scripts
do fim do `<body>`: no tema escuro a tela piscava clara. O OSSYNC (outro app do autor) abre com a logo
grande, o nome, uma barra fina e o fundo do próprio app, e esse é o padrão pedido.

## Decisão

1. **Splash** (`index.html`, `layout.css`): logo de 120 px, "Contracto", "Abrindo…" (`#splash-texto`, que o
   `app.js` troca se a conexão demorar) e barra indeterminada de 160×3 px na cor de destaque. Fundo
   transparente: o fundo do app aparece por trás. Com movimento reduzido a barra fica parada.
   Só HTML e CSS na página: a CSP proíbe script inline e o `index.html` já é local, então não há código no Rust.
2. **Tema no primeiro desenho:** `js/tema-inicial.js`, no `<head>`, aplica tema, cor e fundo salvos no
   `localStorage`. O `ui.js` continua com a lógica completa e reconcilia com o backend depois.
3. **Fundo escolhível** em Configurações: **Ondas** (o de antes), **Brilho suave** (só os dois brilhos) e
   **Liso** (só a cor do tema). Chave `fundo` (padrão `ondas`), espelhada em `contracto-fundo` no
   `localStorage`, aplicada por `<html data-fundo>` e CSS. Alto contraste continua sem decoração.

## Medido

`import server`: ~0,65 s → ~0,44 s com a carga tardia do ADR 0033 (máquina de desenvolvimento, cache quente).
O JavaScript (17 scripts, ~310 KB locais) leva menos de 50 ms: esqueleto, carga tardia de scripts e cache
de catálogo **não** trazem ganho perceptível nessa máquina; o ganho real está no passo 2 do ADR 0033
(janela visível na hora), ainda pendente.

## Pendências

- O `body:has(#splash:not([hidden])) #app{visibility:hidden}` esconde o app atrás da splash; confirmar no
  WebView2 e nos temas claro/escuro (`tests/smoke_webview_ui.py --visible`).
- O verificador de design aponta rótulos acima dos títulos (8 no `index.html`) e bordas grossas de um lado só
  (`layout.css`, 3). São anteriores a esta versão. O worktree `design-system-critique` tem o commit
  "remove rótulos acima dos títulos" e a barra lateral (ADR 0031), não mesclados: decidir numa rodada de design. Os rótulos saíram no ADR 0039; a barra lateral e as bordas seguem pendentes.
