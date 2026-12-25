# ADR 0033 — Tempo de abertura: janela imediata, esqueleto e carga tardia (plano para a 6.0)

- **Estado:** proposta (6.0). Na 5.10.0: passo 4 feito em `api/jobs.py` (geração, leitura e Etapa 2 sob demanda;
  `import server` ~0,65 s → ~0,44 s) e splash com logo e barra no lugar do esqueleto do passo 3 (ADR 0036).
  Na 5.14.0: passo 2 feito sem dependência nova (mutex nomeado `Local\ContractoJanela` via `kernel32`; a janela aparece
  no `on_page_load` da página, já com o tema, em vez de `visible(true)`, que mostraria um quadro branco antes).
  Pendentes: medir nos PCs lentos (1), cache (5), sidecar menor (6) e `defer` (7).
- **Data:** 2026-12-04

## Problema

Em alguns PCs de produção o Contracto levou **mais de 10 s para mostrar a janela** e quase **15 s para
ficar usável**. Nesse intervalo não aparece nada: o usuário clica de novo ou acha que travou.

## O que foi medido (máquina de desenvolvimento, 12 núcleos, SSD; sidecar 5.8.0 com perfil temporário)

| Etapa | Tempo |
|---|---|
| Processo do sidecar até `starting` (mutex adquirido) | 0,2–0,4 s |
| `starting` até `ready` (importa FastAPI/pypdf e sobe o Uvicorn) | 1,2–1,9 s |
| `GET /health`, `/capabilities`, `/profiles` | < 0,1 s cada |
| `import server` (`-X importtime`) | 2,1 s: `api.http` 1,4 s (FastAPI 0,6 s, Uvicorn 0,66 s), `api.jobs` 0,77 s (`generator_service` 0,54 s, `pypdf` 0,31 s) |
| Sidecar empacotado | 129 MB em 142 arquivos (`numpy.libs` 21 MB, PIL 13 MB, pikepdf 7 MB, pypdfium2 7 MB, lxml 7 MB) |

Aqui o caminho todo leva cerca de 2 s. Os 10–15 s vêm do que esta máquina não reproduz: disco frio ou HDD, o
antivírus examinando cada DLL/`.pyd` do sidecar na primeira execução depois de instalar/atualizar, e a primeira
inicialização do WebView2.

**O que piora a espera percebida:** a janela nasce **oculta** e só aparece quando o sidecar avisa `starting`
(`src-tauri/src/main.rs`, `iniciar`). Isso evita piscar a janela numa segunda instância, mas faz todo atraso
do sidecar (antivírus, disco) virar tela nenhuma. O splash da página existe, mas só é visto depois disso.

## Decisão (ordem de execução na 6.0)

1. **Medir nos PCs lentos antes de mexer.** O sidecar grava no `app.log` uma linha com os tempos de cada fase
   (processo, `starting`, `ready`, primeira resposta). A página grava `performance.now()` no splash e quando fica
   pronta (`ContractoApp` → uma chamada `POST /api/v1/diagnostics/startup`, só tempos, sem dado do usuário).
   Meta de aceite medida no PC mais lento conhecido.
2. **Janela visível na hora.** A segunda instância passa a ser resolvida no Rust (mutex nomeado ou
   `tauri-plugin-single-instance`, que passa pelo `DEPENDENCY_REVIEW.md`), antes de criar a janela. Assim a janela
   abre `visible(true)` no `setup`, sem esperar o sidecar. Ganho esperado: a janela aparece em < 1 s,
   seja qual for o atraso do Python.
3. **Esqueleto em vez de roda girando.** O `index.html` já traz, em HTML/CSS estático (a CSP proíbe script
   inline), a moldura da Etapa 1: barra superior, abas de modo e blocos cinza no lugar da lista de formulários.
   Quando a API responde, os blocos viram o conteúdo. Respeita `prefers-reduced-motion` (sem brilho animado).
4. **Carga tardia no sidecar.** Responder `ready` com o mínimo: `api.http` passa a importar `generator_service`,
   `pdf_service`/`pypdf`, OCR, pikepdf e pypdfium2 **dentro** das rotas que os usam (o padrão que `word_status`
   já segue com `win32com`). Medir com `-X importtime`; meta: `starting`→`ready` < 0,8 s aqui.
5. **Cache do que não muda entre aberturas.** O catálogo de perfis e as capacidades (Word/Ghostscript) vão para
   o `localStorage` da página com a versão do app como chave; a lista aparece na hora com o cache e é
   conferida quando a API responde. As capacidades já são baratas (registro + arquivo), então o ganho é só
   desenhar antes; o cache nunca decide se pode gerar.
6. **Sidecar menor.** Auditar o que puxa `numpy` (21 MB + 6 MB) e `PIL`, e excluir do PyInstaller o que não
   for usado. Menos arquivos = menos exame do antivírus na primeira abertura. Não pedir exclusão no antivírus
   (seria afrouxar uma proteção do usuário).
7. **Página com scripts `defer`.** Os 18 `<script>` do `index.html` passam a `defer`; módulos que só servem a
   outras telas (`conversao.js`, `leitura.js`, `tour.js`, `ajuda.js`) carregam quando a tela abre.

## Descartado

- **Manter o sidecar aberto em segundo plano (pré-aquecido) no login do Windows.** Gasta memória o dia todo e
  muda o que o usuário espera de um app que fecha.
- **Onefile do PyInstaller.** Já foi trocado por onedir (extrair 60 MB a cada abertura era pior).

## Metas

- Janela visível ≤ 1 s em qualquer PC; usável ≤ 4 s no PC lento de referência (hoje ~15 s).
- Nenhuma falha silenciosa: se o sidecar não subir, a mensagem atual de erro continua.

## Limitações

As medidas acima são de uma máquina rápida e do sidecar 5.8.0; os PCs lentos não foram medidos (passo 1).
