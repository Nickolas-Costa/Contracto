# Privacidade — Contracto

> Resumo: o Contracto roda **inteiro na sua máquina**, não envia nenhum dado seu
> para a internet e não tem telemetria. A única conexão é a consulta de
> atualização: ao clicar em "Verificar atualizações" e alguns segundos depois de
> abrir o aplicativo (desligável em Configurações).

## 1. Arquitetura local

- Todo processamento (preenchimento, pastas, conversão PDF/A via Ghostscript
  `-dSAFER`) ocorre em memória/disco local.
- Preferências em **`%APPDATA%/Contracto/`** (`contracto_config.json`,
  perfis, `logs/app.log`) — sobrevivem a atualizações.
- Zero telemetria e zero analytics.
- **Única chamada externa:** o botão "Verificar atualizações" (Configurações) e, alguns segundos
  depois de abrir o aplicativo, uma verificação automática (desligue em Configurações, "Verificar
  atualizações ao abrir") leem a lista de versões no GitHub. O instalador só é baixado se você
  confirmar. Nenhum dado seu é enviado; o GitHub vê apenas o seu endereço IP, como em
  qualquer download. O instalador só roda se a assinatura dele conferir com a chave do app.

## 2. O que fica gravado

- PDFs gerados na pasta que o usuário escolher a cada trabalho. O caminho da última pasta
  escolhida fica em `ultima_pasta.txt`, na pasta de configuração do app, para o seletor abrir nela.
- Rascunho: enquanto houver dados digitados que ainda não viraram documento, eles ficam em
  `rascunho.json` na pasta de dados do app (para continuar depois, em Recentes). Some ao gerar,
  ao limpar os campos ou ao apagar o histórico, e não é gravado com o histórico desligado.
- Configurações de tema, diretórios e `formularios_basicos_selecionados`.
- Logs operacionais locais (sem PII além do necessário ao diagnóstico).

## 2.1 Leitura de documentos do cliente

- Os PDFs/RTF/DOC/DOCX anexados são lidos **localmente** (texto do PDF; sem OCR, sem IA em nuvem, sem envio).
- RTF, DOC e DOCX viram PDF numa pasta temporária privada da sessão, **apagada ao fechar o aplicativo**; os originais não são alterados.
- Os valores lidos ficam só em memória, não vão para log nem para mensagens de erro, e só entram no formulário depois da confirmação do usuário.
- Padrões de leitura, municípios do ITBI e local padrão ficam em `contracto_config.json`.

## 3. Apagar seus dados

- Para remover tudo: apague `%APPDATA%/Contracto/` e os PDFs gerados.
- Desinstalar **não apaga** `%APPDATA%/Contracto` de propósito. Apague
  manualmente se desejar (LGPD: controle total do titular).

## 4. Compartilhamento

Sem conta/nuvem: dados só saem se **você** copiar/ enviar arquivos.
Não envie dossiês com CPF/CNPJ para serviços públicos sem necessidade.
