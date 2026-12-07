#!/bin/sh
set -eu
cd /private/tmp/aak-mendix-no-kit-control-20261206/frontend
export PATH=/opt/homebrew/Cellar/node/24.1.0/bin:$PATH
exec /opt/homebrew/Cellar/node/24.1.0/bin/node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port "${UI_PORT:-3370}"
