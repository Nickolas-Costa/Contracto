## Contracto v5.9.5

**Novos modelos e o DAMP em HTML.**

### Novo
- 8 formulários novos no modo Simples (FGTS, pesquisa do vendedor, cancelamento de avaliação, PPE, parentesco, descontinuidade de renda, averbação, habite-se).
- **MO 29300 (DAMP) v042** preenchido na própria página da CAIXA e impresso em PDF pelo Microsoft Edge, em 2 páginas. A v039 (PDF) continua no menu ⋯ do formulário.
- DAMP: regime "Participação final nos aquestos", município/UF do usufruto e do imóvel financiado, aviso para emitir o saque do FGTS pelo CIWEB.
- Escolha de formulários com busca, grupos e menu ⋯ (versão, **Escolher arquivo…**, **Restaurar padrão**). O arquivo escolhido é copiado para a pasta de dados do app.

### Importante
- O DAMP v042 precisa do Microsoft Edge (já vem no Windows 10/11). Sem ele, o app avisa e a versão em PDF segue disponível.
- Quem já usava o DAMP continua com o modelo que tinha; troque pelo menu ⋯.

### Validação
- 441 testes unitários (inclui a geração real do DAMP pelo Edge) e `smoke_webview_ui.py`: OK.
- **Não verificado:** o executável instalado, PC sem Edge e o caminho de atualização pelo app.

### Artefatos
- `Contracto_Setup_v5.9.5.exe` (52.2 MiB), instalador. SHA-256: `047DD288949D48029B211B63B55BFC3C9E72130471C2FBCD925DD09BBEED7BFE`
- `Contracto_v5.9.5.zip` (67.6 MiB), portátil. SHA-256: `73CE82375941C322517557ACE8AF4BEDE7E11F77493DB545A1DCA8FB516DE34E`
- `latest.json`, lido pelo atualizador do aplicativo.
