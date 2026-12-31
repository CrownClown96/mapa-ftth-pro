#!/usr/bin/env bash
# Religa o sistema com os arquivos que estão nesta pasta. Faz um backup antes.
# Antes dele, abra o pacote novo: tar xzf /tmp/mapa-ftth.tar.gz -C /opt
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo "Rode com sudo: sudo ./atualizar.sh"; exit 1; }
docker compose exec -T backup sh /backup.sh agora </dev/null
docker compose up -d --build --wait
# estes dois leem arquivos desta pasta: recria para pegar os novos
docker compose up -d --force-recreate --no-deps --wait web backup
docker image prune -f >/dev/null
echo "Sistema atualizado: versão $(sed -n 's/.*Versão do app: \([0-9]*\).*/\1/p' ../index.html | head -1)"
