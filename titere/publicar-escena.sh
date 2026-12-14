#!/usr/bin/env bash
# La escena (titere/web) → turuben.cl/escena/ (puerta/puerta/escena). La portada (puerta/puerta/index.html) es la
# conversación de WhatsApp y este script no la toca. Después: cd puerta && npx wrangler deploy --env staging,
# revisar https://staging.turuben.cl, y npx wrangler deploy.
set -euo pipefail
cd "$(dirname "$0")"
(cd web && npm run build --silent)
rm -rf ../puerta/puerta/escena
cp -R web/dist/escena ../puerta/puerta/escena
sed 's#<head>#<head><base href="/">#' web/dist/index.html > ../puerta/puerta/escena/index.html
du -sh ../puerta/puerta/escena
