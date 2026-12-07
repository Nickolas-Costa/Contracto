# ADR 0037 — Auditoria de dezembro de 2026: corrigido e pendente

- **Estado:** aceita. Itens 1–7 corrigidos na 5.10.0; pendências abaixo.
- **Data:** 2026-12-06
- **Carga assumida:** um usuário por PC, app aberto o dia todo (às vezes dias), dezenas de clientes por dia.

## Corrigido na 5.10.0

1. `/api/v1/extract` (síncrono, com OCR) estourava os 10 s da ponte nos dois shells e a tela dava falha com
   o servidor ainda trabalhando. Agora essa rota espera até 300 s; as demais seguem com 10 s.
2. Depois de 200 trabalhos a sessão recusava tudo até reiniciar. Trabalhos concluídos antigos são descartados.
3. `validar_pdfa` aceitava o texto solto `PDF/A` como marcador. Só `pdfaid:part`/`pdfa:part` contam.
4. Variável `participante.N.x` sem participante saía escrita no PDF (resolvido de forma mais ampla na 5.9.5).
5. O cache de caminho de modelo guardava "ausente" até reiniciar. Removido.
6. `except OSError` inalcançável na Etapa 2 (a função lança `ProcessFolderError`). Corrigido.
7. `frontend/frontend-contracto.zip`, protótipo antigo, ia no pacote do Tauri. Removido.

## Pendente (achados menores, sem caso grave conhecido)

- **`tests/smoke_webview_ui.py`** falha em "new catalog reaches the profile manager" (`tests/webview_flow.js`,
  `ContractoPerfis.carregarTela` com `getProfiles` trocado no teste). Já falhava na 5.9.5. Descobrir se o teste
  ficou desatualizado com `formularios.js` ou se a tela Perfis não recarrega o catálogo novo.

- **Restauração de backup** grava a configuração sem `normalizar_padroes_leitura`/`normalizar_municipios`
  (`app/utils/backup.py`). Um backup editado à mão traria valores fora do formato. Correção: normalizar como
  em `POST /api/v1/settings` antes de `salvar_json`.
- **Perfis e configuração** são lidos, alterados e gravados sem trava; as rotas síncronas do FastAPI rodam em
  threads. Dois salvamentos ao mesmo tempo podem perder um. Correção: um `threading.Lock` em
  `salvar_config`/`salvar_perfis` com a leitura dentro.
- **`resolver_variavel`** remonta o dicionário de variáveis para cada campo do formulário. Custa milissegundos
  por documento; só vale mexer se a geração em lote (ADR 0034) mostrar isso no perfil.
- Não auditados a fundo: `pdf_extraction.py`, `pdf_service.py`, `rtf_converter.py`, `system_repair_service.py`,
  `geometria_formulario.py` e a maior parte do JavaScript.
