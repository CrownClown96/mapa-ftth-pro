#!/usr/bin/env bash
# Instala o Mapa FTTH Pro nesta máquina (Ubuntu ou Debian). Pode rodar de novo sem perder dados.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo "Rode com sudo: sudo ./instalar.sh"; exit 1; }
if ! docker compose version >/dev/null 2>&1; then
  echo "== Instalando o Docker"
  apt-get update -q && apt-get install -yq docker.io docker-compose-v2 || apt-get install -yq docker.io docker-compose
  systemctl enable --now docker
fi
if [ ! -f .env ]; then
  read -rp "Endereço do sistema (ex.: mapa.suaempresa.com.br): " D
  D=$(printf %s "$D" | tr 'A-Z' 'a-z' | sed 's#^https\?://##; s#/.*##; s/[[:space:]]//g')
  [[ "$D" =~ ^[a-z0-9.-]+$ ]] || { echo "Endereço inválido"; exit 1; }
  (umask 077; printf 'DOMINIO=%s\nSENHA_BANCO=%s\n' "$D" "$(od -An -tx1 -N24 /dev/urandom | tr -d ' \n')" > .env)
fi
D=$(sed -n 's/^DOMINIO=//p' .env)
if ! getent ahosts "$D" >/dev/null; then echo "AVISO: $D ainda não aponta para nenhum IP. Crie o registro no DNS; o certificado HTTPS sai sozinho depois disso."; fi
mkdir -p backups; chmod 700 backups
echo "== Montando e ligando o sistema"
docker compose up -d --build --wait
if [ "$(docker compose exec -T banco psql -U ftth -tAc "SELECT count(*) FROM usuarios WHERE perfil='admin'" </dev/null)" = 0 ]; then
  read -rp "Seu nome: " N
  while read -rp "Login do administrador (ex.: joao.silva): " L; do
    docker compose exec -T app node criar-admin.js "$L" "$N" </dev/null && break
  done
fi
echo "Pronto. Abra https://$D"
