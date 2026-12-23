# ADR 0042 — Leitura de formulários gerados pelo Contracto

- **Estado:** aceita; implementada na branch `feat/leitor-backup-calendario` (próxima versão).
- **Data:** 2026-12-22
- **Relaciona:** ADR 0027 (extração de dados de PDF), ADR 0040.

## Contexto

O leitor de documentos acerta quase tudo num contrato (cláusulas com rótulos), mas num formulário que o próprio app
gerou ele só achava o CPF. A geração achata os campos: o valor vira texto solto na posição do campo, sem rótulo ao lado.
Medido com dados sintéticos (gerar e ler de volta): Form Cliente 1/9, ITBI 3/26, Autorização FGTS 1/8, Isenção 1/8,
Parentesco 0/8, DAMP em HTML 2/32.

## Decisão

`services/leitura_formulario.py` faz o caminho de volta da geração, só para PDFs com camada de texto:

1. **Modelo reconhecido pelo texto fixo:** entre os modelos em PDF de todos os perfis, vale o de mesmo número de páginas
   com mais de 75% das palavras fixas presentes no documento.
2. **Campo lido na posição dele:** o texto cujo centro da letra cai no retângulo do campo no modelo, sem as palavras
   que o modelo em branco já tem ali (rótulos, linhas).
3. **Regra desfeita:** origem simples, participante numerado, `global.*`, `_formatado`, partes de data (`dia/mes/ano` e
   data por extenso voltam a DD/MM/AAAA), `mapa` invertido, marca "X" com uma única condição (revela o valor) e o
   `modelo` de texto corrido vira uma expressão com um grupo por campo.
4. **Sugestões:** o id do campo vale em qualquer perfil (confiança 0,97, "formulário gerado pelo Contracto"); a
   semântica do id cobre perfis com outro id (0,96). Participantes numerados vêm na ordem deles e o dono do documento
   depois (no documento por dependente, o participante 1 é o proponente).

Nada é gravado; o nome do arquivo não vai para o log; se o reconhecimento falhar, sobra a leitura do texto.
Medido depois: Form Cliente 6/9, ITBI 19/26, FGTS 6/8, Isenção 8/8, Parentesco 7/8.

## Limitações

- **DAMP em HTML (o padrão do MO 29300) continua de fora:** o Edge imprime texto corrido sem posições de campo.
  Próximo passo planejado: imprimir o modelo HTML uma vez com marcadores no lugar dos valores e usar o texto resultante
  como molde (o mesmo do item 3), guardado em cache.
- Valor maior que a caixa do campo é cortado na leitura (a impressão já transborda o campo); marcas desenhadas como
  figura, não texto, não são lidas.
- Página lida por OCR não tem posição de letra: fica com a leitura do texto.
