#!/usr/bin/env bash
# Baixa a versão nova do sistema e religa. Faz um backup antes.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo "Rode com sudo: sudo ./atualizar.sh"; exit 1; }
docker compose exec -T backup sh /backup.sh agora </dev/null
git -C .. -c safe.directory='*' pull --ff-only
docker compose up -d --build --wait
docker image prune -f >/dev/null
echo "Sistema atualizado."
