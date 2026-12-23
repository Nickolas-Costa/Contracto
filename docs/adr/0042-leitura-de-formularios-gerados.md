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

5. **DAMP 29300 em HTML** (`ler_damp`): o Edge imprime texto corrido, sem posição de campo; cada seção do 29300 tem
   frase fixa em volta do dado ("Sou, …, nascido(a) em …", "Resido em: … há … anos", "POSSUO IMÓVEL EM …"), e o
   leitor usa essas frases. Campo vazio imprime o exemplo do formulário ("00/00/0000", "MUNICIPIO/UF"), que é
   descartado; seção com mais de uma alternativa impressa (vazia) não escolhe nenhuma. Medido: 31/31 (casado) e
   25/25 (solteiro), antes 2/32.
6. **Rodapé do HTML impresso:** a página é impressa da pasta de destino, com o nome do PDF (sem HTML editável ela é
   apagada logo depois), para o rodapé mostrar o local real e não a pasta temporária com o nome do usuário. Se já
   houver um arquivo com esse nome, imprime da pasta temporária (nada é sobrescrito nem apagado).

## Limitações

- `ler_damp` vale para o texto da versão v042; outra versão do HTML precisa conferir as frases.
- Valor maior que a caixa do campo é cortado na leitura (a impressão já transborda o campo); marcas desenhadas como
  figura, não texto, não são lidas.
- Página lida por OCR não tem posição de letra: fica com a leitura do texto.
