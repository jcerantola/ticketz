#!/usr/bin/env bash
set -euo pipefail
umask 077

directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
environment="$directory/.env"
version_format='^wechats-v[0-9]+\.[0-9]+\.[0-9]+(-rc\.[0-9]+)?$'
domain_format='^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
email_format='^[[:alnum:]_.+%-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}$'

usage() {
  cat <<'EOF'
Uso:
  bash install.sh instalar dominio.exemplo.com.br email@exemplo.com.br wechats-v0.1.0-rc.2
  bash install.sh atualizar wechats-v0.1.0-rc.3
EOF
}

case "${1:-}" in
  instalar)
    [[ $# == 4 && $2 =~ $domain_format && $3 =~ $email_format && $4 =~ $version_format ]] ||
      { usage >&2; exit 2; }
    ;;
  atualizar)
    [[ $# == 2 && $2 =~ $version_format ]] || { usage >&2; exit 2; }
    ;;
  -h|--help)
    usage
    exit 0
    ;;
  *)
    usage >&2
    exit 2
    ;;
esac

if [[ $(uname -m) != x86_64 ]]; then
  echo 'Esta edição do instalador usa imagens Linux x86-64.' >&2
  exit 1
fi

for command in docker flock; do
  command -v "$command" >/dev/null || { echo "Comando necessário: $command." >&2; exit 1; }
done
docker compose version >/dev/null
docker info >/dev/null

exec 9>"$directory/.instalacao.lock"
flock -n 9 || { echo 'Já existe uma operação do WeChats em execução.' >&2; exit 1; }

compose=(docker compose --file "$directory/compose.yaml" --project-name wechats)
if [[ $1 == instalar ]]; then
  if [[ -e $environment ]] || [[ -n $(docker ps -aq --filter label=com.docker.compose.project=wechats) ]] ||
    [[ -n $(docker volume ls -q --filter label=com.docker.compose.project=wechats) ]]; then
    echo 'Já existe uma instalação ou dados do WeChats. Preserve os volumes e use o modo atualizar.' >&2
    exit 1
  fi
  admin_password=$(openssl rand -hex 24)
  db_password=$(openssl rand -hex 32)
  candidate=$(mktemp "$directory/.env.XXXXXX")
  trap 'rm -f -- "$candidate"' EXIT
  {
    printf 'WECHATS_DOMAIN=%s\n' "$2"
    printf 'WECHATS_EMAIL=%s\n' "$3"
    printf 'WECHATS_VERSION=%s\n' "$4"
    printf 'WECHATS_ADMIN_PASSWORD=%s\n' "$admin_password"
    printf 'WECHATS_DB_PASSWORD=%s\n' "$db_password"
  } > "$candidate"
  "${compose[@]}" --env-file "$candidate" config --quiet
  "${compose[@]}" --env-file "$candidate" pull
  mv -- "$candidate" "$environment"
else
  [[ -f $environment ]] || { echo 'Instale o WeChats nesta pasta primeiro.' >&2; exit 1; }
  current_version=$(sed -n 's/^WECHATS_VERSION=//p' "$environment")
  [[ $current_version =~ $version_format ]] || { echo 'Versão atual inválida no .env.' >&2; exit 1; }
  if [[ $current_version == "$2" ]]; then
    "${compose[@]}" --env-file "$environment" up -d --wait --wait-timeout 240
    exit 0
  fi
  candidate=$(mktemp "$directory/.env.XXXXXX")
  trap 'rm -f -- "$candidate"' EXIT
  sed "s/^WECHATS_VERSION=.*/WECHATS_VERSION=$2/" "$environment" > "$candidate"
  "${compose[@]}" --env-file "$candidate" config --quiet
  "${compose[@]}" --env-file "$candidate" pull frontend backend

  mkdir -p -- "$directory/backups"
  backup=$(mktemp -d "$directory/backups/$current_version.XXXXXX")
  cp -- "$environment" "$backup/config.env"
  "${compose[@]}" --env-file "$environment" exec -T postgres \
    pg_dump -U wechats -Fc wechats > "$backup/postgres.dump.partial"
  [[ -s $backup/postgres.dump.partial ]] || { echo 'Backup do banco vazio.' >&2; exit 1; }
  mv -- "$backup/postgres.dump.partial" "$backup/postgres.dump"
  printf 'Backup do PostgreSQL e da configuração: %s\n' "$backup"
  mv -- "$candidate" "$environment"
fi

if ! "${compose[@]}" --env-file "$environment" up -d --wait --wait-timeout 240; then
  echo 'O WeChats não ficou pronto. Consulte docker compose logs e preserve o banco para diagnóstico.' >&2
  exit 1
fi

printf 'WeChats disponível para verificar em https://%s\n' "$(sed -n 's/^WECHATS_DOMAIN=//p' "$environment")"
printf 'O e-mail e a senha da primeira instalação estão no arquivo privado %s.\n' "$environment"
