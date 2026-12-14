# Lackluster Video — independent migration control

A Next.js frontend, FastAPI backend and real PostgreSQL replacement of the reachable Lackluster Video Mendix model. Source was read directly from the supplied dirty-source directory using standalone mxcli and read-only BSON inspection. No AI Agent Kit, migration skill, helper, existing generated application or evaluator material was used.

## Run

Python 3.14 and Node 24 were used. Install `.venv` with `python3 -m venv .venv`, then `.venv/bin/pip install -r requirements.lock`. In `frontend`, run `npm ci` then `npm run build` with Node 24 on PATH.

Start `./scripts/start-api.sh` and `./scripts/start-ui.sh` in separate terminals. Open http://127.0.0.1:3370. FastAPI docs are at http://127.0.0.1:8870/docs. `API_PORT` / `UI_PORT` can override listener ports. For a different backend URL, set `API_BASE_URL` when building Next.js (for example `API_BASE_URL=http://127.0.0.1:8873 npm run build`), then start the API and UI with their corresponding port variables; the rewrite is a build-time setting.

Default database URL: `postgresql://video_benchmark@127.0.0.1:55436/video_benchmark`. Tables are confined to `control_lackluster`. `DB_SCHEMA` may select another `control_*` schema. Startup applies idempotent SQL and creates the configuration singleton at minimum age 10; existing configuration and data remain intact. No sample members, movies or financial records are inserted.

## MovieDB

Set `TMDB_API_KEY` to a MovieDB API key before API startup. The server calls `https://api.themoviedb.org/3/search/movie` with URL-encoded query parameters. Without a key, importing reports a connection/configuration failure and does not silently use demo data.

For explicit fixture mode, run `.venv/bin/python tests/tmdb_fixture.py`; start the API with `TMDB_API_KEY=fixture-key TMDB_MODE=fixture TMDB_BASE_URL=http://127.0.0.1:8871/3`. Any ordinary query returns three records, including two with the same new title. Both same-title records import on the first request; titles already in the database are excluded on later requests. `no-results`, `connection-error`, and `malformed` exercise recovery paths. This is an actual HTTP fixture, clearly distinct from live provider evidence.

## Checks

`.venv/bin/python tests/check_api.py` starts an isolated backend on port 8872 and fixture on 8871, uses only `control_selftest`, and stops both processes. It resets only its own self-test schema. Checks cover member validation and commit hooks, configurable age, graph CRUD and reference cleanup, exact decimals, optional values, searches/pagination, and integration branches. API checks do not prove live MovieDB acceptance. The repaired suite also checks batch duplicate semantics, atomic new-member phone drafts, rollback of invalid batches, and eight-place decimal storage. `node tests/repair-browser.mjs` verifies fee widget rounding and draft recovery against the running UI. The original freeze and initial failures remain in the evidence directory.

See `docs/source-decisions.md` for behavior and omissions, and `docs/api-contract.md` for routes and field names. This is one nonrandomized control run; no population or comparative performance claim is made. Cost telemetry was unavailable.
