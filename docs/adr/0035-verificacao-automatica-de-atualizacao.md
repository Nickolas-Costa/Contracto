# ADR 0035 — Verificação automática de atualização ao abrir

- **Estado:** aceita e implementada na 5.10.0.
- **Data:** 2026-12-06
- **Relaciona:** ADR 0032 (atualização dentro do app), `docs/PRIVACIDADE.md`.

## Contexto

Até a 5.9.5 a única consulta de rede era o botão "Verificar atualizações", e a privacidade prometia que
nada era consultado ao abrir. Quem não abria as Configurações ficava em versões antigas.

## Decisão

- Uns **8 s depois** que a página confirma a conexão com o servidor local (`app.js`, `finalizarArranque`),
  uma vez por sessão e em segundo plano, a página chama o `check_update` que já existia no Rust.
  O atraso deixa a abertura livre: nada disso entra no caminho até o app ficar usável.
- Havendo versão nova, abre o mesmo popup do botão manual (`ui.js`, `ofertarAtualizacao`) com
  **Atualizar agora** e **Adiar**. **Adiar** só fecha: a oferta volta na próxima abertura (nenhum estado salvo).
- Não abre por cima de outro modal. Trabalho em andamento continua barrado pelo `job_active` do `install_update`.
- Falha de rede fica em silêncio (sem aviso). No shell pywebview, sem atualizador, não faz nada.
- **Ligada por padrão**, desligável em Configurações ("Verificar atualizações ao abrir", chave
  `verificar_atualizacoes`). Privacidade, termos, README e `TAURI_CONTRATO.md` foram atualizados.

## Descartado

- Adiar por N dias ou pular a versão: o usuário preferiu o comportamento sem estado.
- Consultar no Rust antes da janela: competiria com a abertura, que é o gargalo (ADR 0033).

## Limitações

O caminho real entre duas versões publicadas (baixar, conferir a assinatura, reinstalar) segue sem teste
automatizado, como no ADR 0032. O teste cobre o agendamento e a leitura da configuração.
