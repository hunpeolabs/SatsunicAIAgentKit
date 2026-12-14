#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export PYTHONDONTWRITEBYTECODE=1
PYTHON=${PYTHON:-/private/tmp/aak-video-live-pilot-20261206-g819cmqp/toolkit/python-env/bin/python}
mkdir -p runtime
"$PYTHON" -m uvicorn backend.main:app --host 127.0.0.1 --port 8971 > runtime/api.log 2>&1 &
API_PID=$!
trap 'kill "$API_PID" 2>/dev/null || true' EXIT INT TERM
npm run dev
