#!/usr/bin/env bash
# La escena (titere/web) → la puerta de turuben.cl (puerta/puerta). Después: cd puerta && npx wrangler deploy --env staging,
# revisar https://staging.turuben.cl, y npx wrangler deploy.
set -euo pipefail
cd "$(dirname "$0")"
(cd web && npm run build --silent)
rm -rf ../puerta/puerta/escena
cp -R web/dist/escena ../puerta/puerta/escena
cp web/dist/index.html ../puerta/puerta/index.html
du -sh ../puerta/puerta/escena
