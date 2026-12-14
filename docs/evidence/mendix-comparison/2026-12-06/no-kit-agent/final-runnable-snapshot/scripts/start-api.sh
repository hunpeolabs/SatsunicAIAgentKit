#!/bin/sh
set -eu
cd /private/tmp/aak-mendix-no-kit-control-20261206
exec .venv/bin/python -m uvicorn backend.app:app --host 127.0.0.1 --port "${API_PORT:-8870}"
