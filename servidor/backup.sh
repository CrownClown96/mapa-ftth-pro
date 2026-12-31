#!/bin/sh
# Cópia de segurança. Sozinho: todo dia às 2h. Na hora: docker compose exec backup sh /backup.sh agora
umask 077
mkdir -p /backups/fotos
copiar() {
  f="/backups/banco-$(date +%Y-%m-%d_%H%M%S).dump"
  if pg_dump -Fc -f "$f.tmp" && pg_restore -l "$f.tmp" >/dev/null; then
    mv "$f.tmp" "$f"
    # fotos nunca mudam: copia só as que faltam
    for i in /fotos/*; do n="/backups/fotos/${i##*/}"; [ -f "$i" ] && [ ! -e "$n" ] && cp "$i" "$n.tmp" && mv "$n.tmp" "$n"; done
    find /backups -maxdepth 1 -name 'banco-*.dump' -mtime +14 -delete
    echo "backup pronto: ${f##*/}"
  else rm -f "$f.tmp"; echo "ERRO: o backup falhou" >&2; return 1; fi
}
if [ "$1" = agora ]; then copiar; exit $?; fi
trap 'exit 0' TERM INT
ls /backups/banco-*.dump >/dev/null 2>&1 || copiar
while :; do
  falta=$(( ( 26*3600 - $(date +%H | sed 's/^0//')*3600 - $(date +%M | sed 's/^0//')*60 ) % 86400 ))
  [ "$falta" -lt 60 ] && falta=86400
  sleep "$falta" & wait $!
  copiar || { sleep 600 & wait $!; copiar; }
done
