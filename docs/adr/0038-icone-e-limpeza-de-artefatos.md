# ADR 0038 — Ícone novo (em decisão) e artefatos fora do repositório

- **Estado:** aceita. Ícone escolhido em 2026-12-22 (C3 da rodada 8, casa azul); limpeza de dezembro feita.
- **Data:** 2026-12-06

## 1. Ícone

**Decisão (2026-12-22):** C3 da rodada 8 com a casa azul no ícone, com luz e sombra. `docs/icone/gerar_logo.py` gera o
ícone, o cabeçalho e as variantes (`docs/icone/variantes/`: sem quadro claro e negativa, horizontal com o nome, preto e
branco, ícone com a casa branca e ícone chapado para 16–32 px); `python scripts/gerar_icone.py atual` aplica no app.
Estudos (`rodada*/`, `escolha/`, `propostas/`), capturas e vídeos ficam só no disco (`.gitignore`). O texto abaixo é o
registro de antes da escolha.

O ícone atual (S3, "C" redondo plano) **fica como está** até o autor escolher. As propostas estão em
`docs/icone/propostas/` e os estudos em `docs/icone/rodada*/`. `docs/icone/escolha/_comparativo_completo.png`
mostra cada proposta em 512 px, nos tamanhos da barra de tarefas (16–64 px) e sem o tile (cabeçalho e splash),
em fundo claro e escuro.

Aplicar a escolhida: `python scripts/gerar_icone.py <NOME>` (gera `app/assets/icons/*`, o `.ico`,
`frontend/assets/logo.png` e `assets/LOGO_OFICIAL_CONTRACTO.png`). A splash usa `frontend/assets/logo.png`,
então muda junto. Propostas sem `<rect id="tile">` (A, A2, B, B2, C) mantêm o tile também no cabeçalho.
Conferir o 16 px e a versão de uma cor antes de lançar.

## 2. Artefatos de build

A pasta do projeto fica no OneDrive, que sincroniza tudo. Em dezembro havia cerca de 22 GB gerados (todos
no `.gitignore`): worktrees em `.claude/worktrees` (14 GB), `src-tauri/target` (4,5 GB), `dist/` (2,1 GB),
`build/` e `app/build`/`app/dist` (sobras da v5.1).

**Feito na 5.10.0:** removidos os worktrees já mesclados e seus branches locais, `app/build`, `app/dist`,
`build/Contracto_v4.5.18` e, em `dist/_versoes_anteriores`, só os arquivos que existem com o mesmo nome numa
release do GitHub. Ficaram as versões sem release publicada (4.5.22, 4.5.25, 5.1.0, 5.2.0 e os `.exe` soltos da
4.5). `desktop.ini` saiu do Git e entrou no `.gitignore`.

**Mantido de propósito:** o worktree `design-system-critique` (trabalho não mesclado, ver ADR 0036).

**Feito na 5.14.0 (aprovado pelo autor):** `scripts/build_tauri.py` usa `CARGO_TARGET_DIR` (padrão
`%LOCALAPPDATA%\contracto-target`; um valor já definido no ambiente vale) e limpa o `bundle` antigo ali, no lugar
da linha do `build_exe.bat`. O `src-tauri/target` (5,5 GB) saiu do OneDrive. Um `cargo` rodado à mão em `src-tauri`
sem a variável ainda cria `src-tauri/target` (coberto pelo `.gitignore`).
