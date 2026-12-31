#!/usr/bin/env bash
# Volta o mapa e os usuários para um backup: sudo ./restaurar.sh backups/banco-2026-12-31_020000.dump
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Rode com sudo"; exit 1; }
[ -f "${1:-}" ] || { echo "Uso: sudo ./restaurar.sh backups/banco-AAAA-MM-DD_HHMMSS.dump"; exit 1; }
F=$(realpath "$1"); cd "$(dirname "$0")"
read -rp "Isto troca TODO o mapa atual pelo do arquivo $(basename "$F"). Digite SIM para continuar: " R
[ "$R" = SIM ] || exit 1
docker compose up -d --wait banco backup
docker compose exec -T backup pg_restore -l < "$F" >/dev/null || { echo "Arquivo de backup inválido"; exit 1; }
echo "== Guardando o estado atual antes"; docker compose exec -T backup sh /backup.sh agora </dev/null
docker compose stop app
docker compose exec -T banco pg_restore -U ftth -d ftth --clean --if-exists --single-transaction < "$F"
# época nova: os aparelhos percebem e baixam o mapa inteiro de novo
docker compose exec -T banco psql -U ftth -qc "UPDATE config SET epoca=gen_random_uuid()" </dev/null
[ -d backups/fotos ] && docker compose run --rm -T --no-deps --user root -v "$PWD/backups/fotos:/b:ro" --entrypoint sh app -c 'cp -n /b/* /dados/fotos/ 2>/dev/null; chown -R node:node /dados/fotos' </dev/null
docker compose up -d --wait
echo "Backup restaurado."
