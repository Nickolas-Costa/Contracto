# ADR 0034 — Geração e conversão de vários arquivos: reaproveitar motores antes de paralelizar (plano para a 6.0)

- **Estado:** proposta. Nada implementado na 5.9.5; é o plano da 6.0.
- **Data:** 2026-12-04

## Pergunta

Rodar vários motores ao mesmo tempo (várias instâncias, vários workers) deixa mais rápido gerar ou
converter muitos arquivos?

## Como é hoje

- A fila (`services/queue_manager.py`) roda **um trabalho por vez** numa thread. Dentro do trabalho, os arquivos
  são feitos em série.
- **PDF simples (pypdf):** em processo, rápido; preso ao GIL.
- **RTF → PDF (Word COM):** `DispatchEx` abre **uma instância nova do Word por arquivo** (`rtf_converter.py`)
  e a fecha no fim.
- **PDF/A (Ghostscript):** um `gswin64c` por arquivo; o `.ps` de definição já é reaproveitado no lote
  (`converter_lote`).
- **HTML (Edge, DAMP v042):** um Edge sem janela por arquivo, com perfil temporário (`html_form_service.py`).

## O que foi medido (12 núcleos, SSD; DAMP v042, `preencher_html`)

| Edge | Tempo |
|---|---|
| 1 arquivo, primeiro do dia | 8,6 s |
| 4 em série | 18,9 s (~4,7 s cada) |
| 4 ao mesmo tempo (4 threads) | **28,9 s: pior que em série** |

Quase todo o tempo de cada arquivo é **abrir o motor** (Edge, Word), não o trabalho. Abrir vários ao mesmo
tempo disputa disco, memória e CPU e piora. Em PC de produção, mais fraco, a disputa é maior.

## Decisão

1. **Reaproveitar o motor dentro do lote** (maior ganho, menor risco):
   - **Word:** uma instância por trabalho, aberta no primeiro RTF e fechada no fim (ou após falha/cancelamento,
     com o encerramento seletivo por PID que já existe). Ganho esperado: de ~3–5 s para < 1 s por arquivo
     a partir do segundo.
   - **Edge:** um Edge sem janela por lote, imprimindo cada página pelo protocolo DevTools
     (`Page.printToPDF`) em vez de um processo por arquivo. Ganho esperado: ~4 s por arquivo a partir do
     segundo. Exige cliente WebSocket: preferir a biblioteca padrão; se precisar de dependência, passa pelo
     `DEPENDENCY_REVIEW.md`. Alternativa sem dependência: juntar várias páginas num HTML só e imprimir uma vez,
     se o modelo permitir separar o PDF depois.
2. **Paralelizar só o que é CPU e independente:** o **Ghostscript** (processos separados, sem estado
   compartilhado) pode rodar com `min(4, núcleos // 2)` processos ao mesmo tempo no lote. Medir antes:
   só entra se 4 PDFs/A em paralelo ficarem pelo menos 30% mais rápidos que em série.
3. **Não paralelizar o Word.** A automação COM do Word não é feita para várias instâncias simultâneas sem
   interface: travamentos, diálogos ocultos e Word órfão. A regra de não matar Word que não é nosso continua.
4. **Não paralelizar o Edge** (medido acima: piora).
5. **Fila continua com um trabalho por vez.** Dois trabalhos simultâneos disputariam os mesmos motores e a
   mesma pasta de saída; o ganho vem de dentro do lote.
6. **Progresso visível:** a tela mostra "arquivo 3 de 12" (o `on_file_progress` já existe no PDF/A) em todos
   os motores, para a espera não parecer travada.

## Como medir (passo zero da 6.0)

Script de bancada com dados sintéticos em pasta temporária: 1, 4 e 12 arquivos por motor, em série e com a
mudança, no PC lento de referência. Os números entram aqui antes de aceitar a ADR.

## Limitações

Medido só o Edge, numa máquina rápida. Word e Ghostscript em lote não foram cronometrados nesta versão.
