# Instalação do WeChats em homologação

Use um servidor Linux x86-64 separado da produção, com Docker Engine, Docker
Compose com suporte a `up --wait`, OpenSSL e `flock`. Aponte o DNS do subdomínio
de teste para esse servidor. O Caddy precisa acessar as portas 80 e 443 para
servir o aplicativo e obter o certificado HTTPS.

O instalador usa as imagens versionadas do frontend e do backend no GitHub
Container Registry. Para imagens privadas, autentique o Docker no registro com
uma credencial que tenha acesso de leitura antes de instalar.

Na pasta `deploy/wechats`, execute:

```bash
bash install.sh instalar teste.exemplo.com.br admin@exemplo.com.br wechats-v0.1.0-rc.9
```

O arquivo privado `.env` guarda o e-mail e a senha inicial de administrador
e a senha do PostgreSQL. Troque a senha inicial depois de entrar no painel.
Abra o subdomínio por HTTPS e confira login e atendimento com dados de teste.
No painel, defina o nome do aplicativo como WeChats nas configurações.

## Atualização e recuperação

Faça um backup ou snapshot do servidor para preservar também os arquivos e
volumes. Na pasta da instalação, execute:

```bash
bash install.sh atualizar wechats-v0.1.0-rc.9
```

O instalador baixa as imagens antes de alterar a versão e salva a configuração
anterior junto com um dump do PostgreSQL em `backups/`. A atualização mantém
os volumes existentes. Se a nova versão executar migrações incompatíveis, a
recuperação exige restaurar o banco e a configuração correspondentes antes de
subir as imagens anteriores. Valide esse procedimento em homologação antes de
aplicar uma atualização no servidor definitivo.

### Restaurar um backup para testar a versão anterior

Use um servidor isolado com as portas 80 e 443 livres e uma cópia da pasta do
instalador. Copie para ele o dump e a configuração correspondentes, mantendo
o subdomínio de recuperação nessa cópia de `config.env`. Rode os comandos a
seguir somente em um projeto Docker novo, com banco vazio:

```bash
backup=/caminho/absoluto/do/backup
restaurar=(docker compose --project-name wechats-restauracao --env-file "$backup/config.env")
"${restaurar[@]}" up -d --wait postgres
"${restaurar[@]}" exec -T postgres pg_restore --exit-on-error --no-owner \
  --section=pre-data -U wechats -d wechats < "$backup/postgres.dump"
"${restaurar[@]}" exec -T postgres psql -U wechats -d wechats -v ON_ERROR_STOP=1 \
  -c 'ALTER FUNCTION public.immutable_unaccent(text) SET search_path TO pg_catalog, public;'
"${restaurar[@]}" exec -T postgres pg_restore --exit-on-error --no-owner \
  --section=data --section=post-data -U wechats -d wechats < "$backup/postgres.dump"
"${restaurar[@]}" up -d --wait --wait-timeout 240
```

O ajuste de `search_path` permite que o índice de etiquetas seja recriado na
restauração. O dump cobre o banco PostgreSQL. Para recuperar anexos e outros
arquivos, restaure também os volumes do snapshot correspondente.

Para repetir a subida após corrigir um problema, use a mesma versão configurada
no `.env`. Para consultar o estado dos serviços:

```bash
docker compose --env-file .env ps
docker compose --env-file .env logs --tail=100 backend frontend proxy
```

## Avisos de versão no painel

Em **Configurações → Atualizações**, o superadministrador pode consultar a versão
instalada e abrir as notas quando houver uma versão mais nova. A consulta usa os
releases publicados em [jcerantola/ticketz](https://github.com/jcerantola/ticketz/releases)
e pode levar até cinco minutos para refletir uma publicação. Instalações
estáveis recebem avisos de versões estáveis. Instalações RC também recebem
avisos de pré-lançamentos.

Publique o release no GitHub usando a tag correspondente depois que as duas
imagens estiverem disponíveis e as verificações da versão passarem. Marque
tags com `-rc.N` como pré-lançamento. Para ativar o painel em uma instalação
existente, copie o `compose.yaml` atualizado para a pasta da instalação,
preserve o `.env` e siga o procedimento de atualização acima com a tag aprovada.

### Incorporar versões do TicketZ

A branch `main` do fork reúne as personalizações do WeChats. A rotina
`atualizar-ticketz.yml` consulta os releases oficiais do TicketZ e prepara uma
branch quando encontra uma versão que ainda não entrou na `main`. Se o
GitHub bloquear a abertura automática do pull request, a execução mostra o
link para abri-lo no resumo do GitHub Actions.
Resolva os conflitos em uma branch de atualização e publique uma tag
`wechats-v…-rc.N` para rodar os testes de instalação, atualização e recuperação.
Após a validação, incorpore a branch à `main` preservando o commit de merge e
publique o pré-lançamento do WeChats no GitHub.

## Mercado Pago (Pix)

No ambiente de homologação, use as credenciais de teste de uma aplicação do
Mercado Pago para Checkout Transparente com Orders. Configure no arquivo
privado `.env` da instalação:

```dotenv
MERCADO_PAGO_ACCESS_TOKEN=
MERCADO_PAGO_WEBHOOK_SECRET=
```

Use o Access Token do ambiente escolhido e a assinatura secreta da sessão de
Webhooks do Mercado Pago. Mantenha as credenciais no backend e recrie o
contêiner depois de salvar o arquivo.

No painel do Mercado Pago, configure o evento **Order** para o endereço:

```text
https://teste.exemplo.com.br/backend/subscription/mercadopago/webhook
```

No WeChats, use a conta de superadministrador e selecione **Mercado Pago (Pix)**
nas configurações de pagamento. Concilie cobranças pendentes da Efí e do PixPDV
antes da troca. O Pix do Mercado Pago usa o valor em reais já gravado na fatura
e o e-mail da conta que solicitou a cobrança.

Em homologação, verifique a geração de Pix, a confirmação por webhook, a
renovação do vencimento e o reenvio da mesma notificação. A renovação deve
acontecer uma única vez antes de usar credenciais de produção.
