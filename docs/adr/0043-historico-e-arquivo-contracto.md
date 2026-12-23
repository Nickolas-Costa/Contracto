# 0043 — Histórico de trabalhos e arquivo .contracto

Status: aceita (próxima versão)

## Contexto

Refazer um trabalho exigia digitar tudo de novo. A pasta dos documentos pode ser movida ou apagada, então uma cópia só ali se perde; uma cópia só no app some se o usuário trocar de computador.

## Decisão

1. Cada geração bem-sucedida guarda o mesmo JSON (perfis usados e os dados digitados de cada participante) em dois lugares, cada um com sua opção em Configurações › Sistema (ligadas por padrão):
   - `<Nome>.contracto` na pasta escolhida (a do cliente; no modo Contrato, nunca na "(gerados)", que é apagada). Um segundo trabalho com os mesmos primeiros nomes vira `<Nome> (2).contracto`.
   - `historico.json` na pasta de dados do app, com os 30 últimos (alguns KB cada, bem abaixo de 1 MB). Não depende da pasta dos documentos.
2. Falha ao gravar a cópia vai para o log só com o tipo da exceção e não derruba o trabalho: os documentos já foram publicados.
3. "Apagar histórico" remove a lista; os documentos e os `.contracto` nas pastas ficam.
4. O tour menciona o histórico e onde desligá-lo.

## Limitações

- Ainda não há tela para ver a lista ou reabrir um trabalho: vem com a tela de Recentes (em desenho). Reabrir vai preencher o formulário com os valores exatos, em vez de passar pelo leitor como sugestão.
- Os dados ficam em texto simples no computador, como os próprios PDFs gerados.
