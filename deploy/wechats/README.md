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
bash install.sh instalar teste.exemplo.com.br admin@exemplo.com.br wechats-v0.1.0-rc.4
```

O arquivo privado `.env` guarda o e-mail e a senha inicial de administrador
e a senha do PostgreSQL. Troque a senha inicial depois de entrar no painel.
Abra o subdomínio por HTTPS e confira login e atendimento com dados de teste.
No painel, defina o nome do aplicativo como WeChats nas configurações.

## Atualização e recuperação

Faça um backup ou snapshot do servidor para preservar também os arquivos e
volumes. Na pasta da instalação, execute:

```bash
bash install.sh atualizar wechats-v0.1.0-rc.5
```

O instalador baixa as imagens antes de alterar a versão e salva a configuração
anterior junto com um dump do PostgreSQL em `backups/`. A atualização mantém
os volumes existentes. Se a nova versão executar migrações incompatíveis, a
recuperação exige restaurar o banco e a configuração correspondentes antes de
subir as imagens anteriores. Valide esse procedimento em homologação antes de
aplicar uma atualização no servidor definitivo.

Para repetir a subida após corrigir um problema, use a mesma versão configurada
no `.env`. Para consultar o estado dos serviços:

```bash
docker compose --env-file .env ps
docker compose --env-file .env logs --tail=100 backend frontend proxy
```
