## Contracto v5.10.0

**Abertura mais leve e atualização automática.**

### Novo
- Tela de abertura com a logo, o nome e uma barra de progresso sobre o fundo do app. No tema escuro ela já abre escura, sem piscar.
- O app procura atualização sozinho alguns segundos depois de abrir, sem atrasar a abertura. Se houver versão nova, oferece **Atualizar agora** ou **Adiar** (adiar oferece de novo na próxima abertura). Dá para desligar em Configurações > "Verificar atualizações ao abrir".
- Configurações > **Fundo**: Ondas, Brilho suave ou Liso.
- O servidor local sobe mais rápido: os motores de PDF só carregam quando são usados.

### Corrigido
- Leitura de documentos com OCR (PDF escaneado) não aparece mais como falha depois de 10 segundos.
- O app não para mais de aceitar trabalhos depois de muitas operações seguidas sem fechar.
- A conferência de PDF/A ficou mais rígida.
- Um modelo que estava indisponível (pendrive, rede) volta a ser encontrado sem reiniciar o app.

### Importante
- **Privacidade:** a consulta de atualização ao abrir lê só a lista de versões no GitHub; nenhum dado seu é enviado. Detalhes em `docs/PRIVACIDADE.md`.

### Validação
- 446 testes unitários, `cargo check` e build assinado: OK.
- `smoke_webview_ui.py`: as 18 primeiras checagens passam (abertura, leitura de documentos, preenchimento, perfis); a checagem "new catalog reaches the profile manager" falha, **igual na 5.9.5** (não é regressão desta versão; ver ADR 0037).
- **Não verificado:** o visual da abertura e do popup no executável instalado, e a atualização real de uma versão publicada para outra.

### Artefatos
- `Contracto_Setup_v5.10.0.exe` (52.2 MiB), instalador. SHA-256: `34DD4BDEB08B9C93E8E5DAA542BCD434B05E20B346560B02052219438FC9F583`
- `Contracto_v5.10.0.zip` (67.6 MiB), portátil. SHA-256: `A3B15EFFB744EB7DA5E865CA4E52DB2030183FED96DFCCB60D9C7394C88A3E57`
- `latest.json`, lido pelo atualizador do aplicativo.
