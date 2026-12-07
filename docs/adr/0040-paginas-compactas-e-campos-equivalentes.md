# ADR 0040 — Páginas compactas, navegação no rodapé e campos equivalentes

- **Estado:** aceita; implementada na 5.11.0.
- **Data:** 2026-12-07
- **Relaciona:** ADR 0039, `app/services/profile_composer.py`, `frontend/js/paginacao.js`.

## Contexto

Na combinação de modelos, cada seção de cada modelo virava uma página. Seis modelos davam 10 páginas para 28
campos, algumas com 1 ou 2. Anterior/Próxima ficavam no topo, e o único botão principal no fim da tela era
"Gerar documentos": a pessoa tendia a clicar nele antes de terminar. Estado civil e telefone apareciam duas
vezes quando o DAMP (`estadoCivil`) ou o ITBI (`comprador_telefone`) entravam com modelos que usam `estado_civil`
e `telefone`.

## Decisão

1. **Páginas compactas** (`_juntar_paginas`): páginas seguidas dividem a tela até `CAMPOS_POR_PAGINA = 10`
   campos, sem partir seção. Nome, CPF, data e local não contam. Vale para modelo único paginado e para combinação.
   O nome da página junta os formulários ("Form Cliente · Seguro · Autorização FGTS").
   Nos modelos atuais: DAMP 4 → 3 páginas; 4 modelos pequenos, 4 → 1; 6 modelos, 10 → 3.
2. **Rodapé conduz:** "Anterior" e "Próxima: <página>" descem para o rodapé. Próxima é o botão principal até a
   última página. "Gerar documentos" fica secundário até lá, salvo quando nada obrigatório falta. Ao avançar,
   a tela volta ao topo do formulário com o foco no primeiro campo da página. No topo ficam as abas, "Página X de N"
   e uma barra com os obrigatórios preenchidos; o status do rodapé diz quantos faltam.
3. **Campos equivalentes** (`EQUIVALENCIAS`): quando os dois aparecem juntos, a tela pede só a forma mais detalhada
   e a outra é derivada na preparação (`preencher_equivalencias`, em `jobs._prepare_fields`).
   - `estado_civil` ← `estadoCivil` + `mantemUniaoEstavel` (DAMP). Solteiro/divorciado/viúvo/separado com união
     estável vira "União Estável"; "SEPARADO(A) JUDICIALMENTE" vira "Separado(a) judicialmente" (texto livre nos
     outros modelos, sem perda). Condições que olhavam `estado_civil` (ex.: nome do cônjuge) são reescritas.
   - `telefone` ← `comprador_telefone` (ITBI).
   Um valor já preenchido no campo derivado nunca é sobrescrito.

## Limitações

- O limite de 10 conta campos, não altura: um campo de texto longo pesa como um curto.
- `limite_participantes_para_pagina` ainda lê "Formulário • Página" e não é usado pelo app; ficou como estava.
- Novos pares equivalentes entram na tabela `EQUIVALENCIAS`; não há tela para isso.
