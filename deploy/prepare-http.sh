#!/usr/bin/env sh
set -eu
origin="${1:?Usage: sh deploy/prepare-http.sh http://server:8080}"
case "$origin" in
  http://*) ;;
  *) printf '%s\n' 'HTTP trial origin must start with http://' >&2; exit 1 ;;
esac
cd "$(dirname "$0")/.."
if [ -e .env ]; then
  printf '%s\n' '.env already exists; keeping the current keys and configuration.'
  exit 0
fi
umask 077
{
  printf 'JWT_SIGNING_KEY=%s\n' "$(openssl rand -base64 48 | tr -d '\n')"
  printf 'CHAT_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32 | tr -d '\n')"
  printf 'IM_HTTP_ORIGIN=%s\n' "$origin"
  printf 'IM_HTTP_PORT=8080\n'
} > .env
printf '%s\n' 'Created private .env. Keep these keys with the database backups.'
