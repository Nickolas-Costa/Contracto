# ADR 0039 — Telas mais curtas: escolha de formulários, Configurações e Perfis

- **Estado:** aceita; implementada na `main`, ainda sem versão lançada.
- **Data:** 2026-12-07
- **Relaciona:** ADR 0036 (pendências de design), ADR 0037 (smoke instável), `docs/DESIGN.md` §7.

## Contexto

Com muitos modelos, a escolha de formulários do modo Simples ocupava a tela inteira. Configurações e Perfis
viraram páginas longas. E o Tab mostrava a caixa "Pular para o conteúdo" logo no primeiro toque.

## Decisão

1. **Escolha de formulários em popup.** O cartão mostra só os escolhidos (chips com "Remover <nome>") e o botão
   "Escolher formulários (N)". O botão abre a mesma lista (`#forms-origem`, com busca e grupos) num modal. Ao fechar,
   a lista volta para o cartão. Foram descartadas a lista com "mostrar mais", que segue longa ao expandir, e a
   página inicial própria, que acrescenta um passo a todo uso.
2. **Sem link de pular.** O `<nav>` e o `<main>` já servem de marcos para leitor de tela; o link só aparecia no Tab.
   Os rótulos pequenos acima dos títulos (`.eyebrow`) também saíram (pendência do ADR 0036).
3. **Configurações em abas:** Aparência, Documentos, Leitura e Sistema. A barra de salvar fica fixa no fim do cartão.
4. **Perfis compactos:** uma linha por perfil com "Editar" e um menu ⋯ (Ativar, Duplicar, Exportar, Excluir), o selo
   "Ativo" e grupos por modo que se recolhem.

## Exceção ao DESIGN.md §7

No modal de formulários o foco começa na busca, não no primeiro botão: quem abre o modal quer filtrar.

## Corrigido junto

- `carregarTelaPerfis` (`perfis.js`) podia desenhar a resposta de uma carga antiga por cima de uma nova. Agora
  usa um contador de carga.
- **Smoke instável** (ADR 0037): `tests/smoke_webview_ui.py` abre a janela oculta, e o Chromium estrangula os
  timers de janela oculta. O preview ("Conferindo os dados…") e o `wait()` do fluxo travavam ao acaso, em passos
  diferentes a cada execução. Correção: `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` desliga esse estrangulamento só
  no smoke. Antes falhava cerca de metade das vezes; depois passou 9 de 9. O app real não muda: a janela dele é
  visível.

## Não verificado

O visual no executável instalado, e o modal com centenas de modelos em telas pequenas.
