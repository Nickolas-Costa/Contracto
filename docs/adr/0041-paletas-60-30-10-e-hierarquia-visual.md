# ADR 0041 — Paletas 60/30/10, hierarquia visual e ícones

- **Estado:** aceita; implementada na 5.12.0.
- **Data:** 2026-12-07
- **Relaciona:** ADR 0039, ADR 0040, maquetes no quadro "Contracto — propostas de hierarquia, cor e ícones" (claude.ai).

## Contexto

O app usava duas cores: o fundo e a cor de destaque. Botão principal, aba ativa, selo, título e item escolhido
disputavam a mesma cor, e nada ganhava foco. No tema escuro, destaques escuros (Azul Royal, Ciano) usados como texto
ficavam ilegíveis. O seletor de formulários tinha quatro bordas por linha; o quadro Formulários era uma caixa vazia;
as abas das Configurações passavam despercebidas; a edição de perfil mostrava JSON cru. As propostas foram desenhadas
antes e escolhidas pelo autor.

## Decisão

1. **Paletas** (`frontend/js/paletas.js`): 18 paletas de três cores (clara, escura, impacto), escolhidas em
   Configurações › Aparência no lugar da cor de destaque. No tema claro a clara é o fundo (60%) e a escura a marca e o
   texto (30%); no escuro elas trocam. O impacto (10%) fica reservado para a próxima ação: botão principal, progresso,
   item escolhido, aba ativa. Superfícies, bordas e textos secundários são derivados, e o contraste é ajustado
   na hora (texto ≥ 4,5:1, bordas e marcas ≥ 3:1). Se o impacto não se destaca do fundo, a marca fina usa a cor escura.
   "Personalizada" (`paleta: ""`, o padrão) mantém o visual e a cor livre de antes: nada configurado se perde.
   Aplicada no primeiro desenho (`tema-inicial.js`), sem piscar.
2. **Cor como texto** (`--c-primary-text`): na Personalizada, o texto colorido usa a cor ajustada para 4,5:1 sobre a
   superfície; corrige os nomes e selos ilegíveis no escuro.
3. **Um botão de impacto por tela**: `.btn-primary` usa o impacto; "Ler documentos" passa à cor da marca.
4. **Quadro Formulários (opção A)**: no modo Simples o cartão vira um banner no estilo do "Ler documentos", com placa,
   título que muda com a escolha, contagem e etiquetas sem borda.
5. **Seletor e menus**: linha sem borda em repouso, o ⋯ dentro da linha, só o escolhido tingido. Menus ⋯ sem bordas
   nos itens, com título, divisória e ✓ na cor de impacto; o menu abre para cima quando não cabe no popup.
6. **Abas das Configurações (opção B)**: maiores, com ícone e sublinhado na cor de impacto. A opção A (cartões com
   descrição) fica de reserva se o autor não gostar da B.
7. **Editar perfil**: resumo (campos, seções, documentos e a lista de seções) no lugar do JSON; o JSON fica em
   "Avançado", com aviso de para que serve.
8. **Ícones**: novos `forms`, `palette`, `user-plus`, `calendar`, `pin`, `generate`, `download`, no traço dos atuais;
   aplicados nos modos, no banner, nas abas, em "Adicionar participante", na data e no local, e em "Gerar".

## Limitações

- O alto contraste do sistema continua com as cores próprias; as paletas valem para claro e escuro.
- Do plano de ícones ficaram de fora: Conferência, menus de Perfis e o popup de atualização (o ícone `download`
  já existe para ele).
- As maquetes e os testes usam dados sintéticos; o visual no executável instalado é conferido pelo autor.
