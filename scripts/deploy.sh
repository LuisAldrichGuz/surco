#!/usr/bin/env bash
# Build local y sube el artefacto a la VPS. Uso: ./scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${VPS_HOST:-vps}"
DEST=/srv/surco.luisaldrichguz.net

npm test
npm run build
ssh "$HOST" "sudo install -d -o \$USER -g \$USER $DEST"
rsync -az --delete dist/ "$HOST:$DEST/"
scp -q infra/surco.caddy "$HOST:/tmp/surco.caddy"
# si el bloque no valida, se regresa el anterior y no se recarga
ssh "$HOST" 'set -e
  f=/etc/caddy/sites.d/surco.luisaldrichguz.net.caddy
  sudo test -f $f && sudo cp $f /tmp/surco.caddy.bak || rm -f /tmp/surco.caddy.bak
  sudo install -m 644 /tmp/surco.caddy $f
  if ! sudo caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
    test -f /tmp/surco.caddy.bak && sudo cp /tmp/surco.caddy.bak $f || sudo rm $f
    echo "Caddy no validó; no se recargó" >&2; exit 1
  fi
  sudo systemctl reload caddy'
curl -fsS -o /dev/null -w 'surco.luisaldrichguz.net → %{http_code}\n' https://surco.luisaldrichguz.net/
