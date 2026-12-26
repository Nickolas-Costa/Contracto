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

5. Aba **Recentes** (no padrão da aba Perfis): busca por nome, CPF ou perfil, grupos Hoje / Esta semana / Mais antigos e "Reabrir". Na tela de Documentos, uma faixa oferece continuar o último trabalho; some ao fechar ou ao começar a digitar outro.
6. Reabrir acha os perfis pelo **nome** (o ID da API muda a cada sessão), troca para o modo deles, monta o formulário e devolve cada valor ao dono certo (pessoa ou campo compartilhado; `restaurar()` é o inverso de `participants()`). Pergunta antes se já há um trabalho digitado. A pasta de saída é escolhida de novo: a autorização da pasta vale só para a sessão.
7. **Duplo clique no `.contracto`**: o instalador associa a extensão ao app; o Rust repassa os argumentos ao sidecar, que guarda o caminho numa caixa de entrada na pasta de dados **antes** de conferir a instância única. A página consome a caixa ao abrir e sempre que a janela ganha foco, então funciona com o app fechado ou já aberto. O arquivo vem de fora: só passa com extensão `.contracto`, até 1 MB, `formato: "contracto"`, 1 a 4 participantes e perfis com nome.

## Limitações

- Sem "remover um item" por cartão; para limpar, "Apagar histórico".
- Perfil renomeado ou excluído depois do trabalho: reabrir segue com os que existem e avisa quais faltam (5.14.0).

## Atualização 5.14.1

- **Abrir pasta** por cartão: a página manda só `criado_em`; o sidecar acha a pasta no próprio histórico (`recent_dir`) e só a devolve se for uma pasta existente. Nenhum caminho sai da página para o shell.
- **Rascunho:** o que foi digitado e ainda não virou documento fica em `rascunho.json` (sem exigir pasta) e aparece no topo de Recentes e em "Continuar o último". Some ao gerar, ao limpar os campos ou ao apagar o histórico; com o histórico desligado, não é gravado.
- **Dados entre perfis:** `estadoCivil`/`estado_civil` e `comprador_telefone`/`telefone` (EQUIVALENCIAS) são completados nos dois sentidos ao reabrir e ao trocar de modelos.
- Os dados ficam em texto simples no computador, como os próprios PDFs gerados.
