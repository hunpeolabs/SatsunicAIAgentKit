# Lackluster Video rebuild benchmark

A separate Next.js + Python + PostgreSQL rebuild of the supplied real Mendix 8.18.1 Lackluster Video application. This app reproduces source-derived business behavior; it does not use the Mendix model or runtime. The original source and the selected synthetic dirty variant remain unchanged.

## Run

Requirements: Node 24+, Python 3.12+, PostgreSQL 14+, and the ordinary native build prerequisites for installed packages.

```sh
npm ci
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
export DATABASE_URL=postgresql://USER@127.0.0.1:5432/video_benchmark
export DB_SCHEMA=video_app
.venv/bin/python -m uvicorn backend.app:app --host 127.0.0.1 --port 8858
```

In another terminal:

```sh
npm run build
API_ORIGIN=http://127.0.0.1:8858 npm run start -- --port 3358
```

Open http://127.0.0.1:3358. The backend creates its tables in the selected PostgreSQL schema. For this disposable benchmark an isolated native cluster runs on port 55436 under the owned evidence directory; it does not use or alter an existing application database. That cluster uses trust authentication on loopback and is solely a local test fixture.

The source has **Security Off**, so the local target intentionally exposes the same business surfaces without login. No role header activates a permission model absent from the source. Production authorization, account migration, deployment and cutover are outside this benchmark.

## Source business functionality

- Members: server-generated member ID, required first/last names, source email regex, member rating and birthday validation, configured minimum age, active flag, create/edit/delete, original overview filters. Contains searches treat percent, underscore and backslash literally. Before commit sets full name to first name + literal space + last name, preserving spaces and overwriting the editable full-name field.
- Phone numbers: member association, phone number and Home/Work/Cell type. The actual source page uses direct save-changes. Its unused custom validation/save pair is deliberately not imposed on the reachable page. Phone numbers can be created/edited while editing a saved member. New-member phone entry uses local drafts, retained across parent validation failures and committed atomically with the parent. Cancel discards drafts. This intentionally improves the source runtime's observed pre-parent orphan writes; exact intermediate persistence parity is not claimed.
- Configuration: retrieve/create singleton, editable signed 32-bit integer minimum age and source startup check. The actual Mendix 8.18.1 runtime distinguishes an unset numeric attribute from explicitly stored zero, although its client may display both as zero. A new/unset configuration becomes ten at startup; an explicitly saved zero remains zero across restarts. The target retains NULL separately, allows clearing the configuration field, and fills only NULL at startup. The initial wrong zero seed and an intermediate overly broad zero-reset hypothesis are preserved in evidence.
- Movies: manual CRUD, title/description/rating/release date, per-attribute contains/equality filters, select-all/delete. Empty optional values, negative ratings and duplicate manually created titles are retained because the source has no corresponding validation.
- Rentals: optional movie/member relationships and rented/due dates, CRUD and date filters. No date-order, member-active, return or availability rule is invented.
- Fees: independently editable rental fee, late fee, total amount due and discount, plus member association. The model's rental association is retained by API. No automatic total or discount scheme is invented.
- MovieDB: actual GET search endpoint, query encoding, JSON mapping, source exact-title duplicate behavior, count feedback, empty/error paths and atomic writes. Source maps Title/Overview/Vote_average, not Release_date. Existing database titles are checked before the pending batch commits, so same-title entries within one new response are retained as the original flow does.
- Navigation: Home, Members, Configuration, Movies, Rentals and Fees; actual forms call the Python API and persist to PostgreSQL. Responsive tables preserve readable columns inside labeled horizontal scroll regions, with keyboard access and reachable Edit/Delete actions.

MovieDB defaults to `https://api.themoviedb.org/3/search/movie` and requires `MOVIEDB_API_KEY`. The source key is empty; no real key is invented. Tests set `MOVIEDB_ENDPOINT` to a labeled local contract/failure stub. `MOVIEDB_TIMEOUT` defaults to the source's 300 seconds; tests explicitly use one second. Provider acceptance is not claimed from stub evidence.

Decimals use PostgreSQL numeric(28,8) and HalfUp. Responses carry decimal strings. Original movie rating and all four fee editor/grid widgets use two decimal places. Edited UI inputs round to two decimals; direct API/import storage retains eight decimals and an untouched precise value survives an editor save. Dates from date-level UI controls use UTC timestamps; responses normalize timestamps to UTC to avoid the prior-date display defect found in initial verification. Birthday is a nonlocalized date. `APP_TODAY=YYYY-MM-DD` is an explicit optional test clock; normal operation uses today's UTC date.

## Tests and evidence

```sh
.venv/bin/python tests/probe.py build coverage/build.json
.venv/bin/python tests/probe.py behavior coverage/behavior.json
.venv/bin/python tests/probe.py authorization coverage/authorization.json
.venv/bin/python tests/probe.py database coverage/database.json
.venv/bin/python tests/probe.py draft_phones coverage/draft-phones.json
.venv/bin/python tests/probe.py independence coverage/independence.json
VIDEO_PYTHON="$PWD/.venv/bin/python" node tests/browser.mjs coverage/browser.json
```

The probe runner uses `DATABASE_URL` or the disposable benchmark DSN, creates a separate random PostgreSQL schema, and preserves actual assertion/case counts and failures. Browser checks use installed Chrome on macOS through Playwright because no Browser plugin is available. Other platforms should select their local Playwright executable; browser qualification is macOS-only here. The independence category denies outgoing Python socket connections except the local provider stub; PostgreSQL remains the required native database dependency. Source runtime HTTP attempts are explicitly denied and ordinary business and import flows are re-exercised.

The first runnable application was frozen before parent findings at 2026-12-06T03:36:11.959332Z. Its original source files, hashes, initial failures, numbered bug/fix/retest log, source classifications and later receipts are preserved outside the target under `/private/tmp/aak-complex-video-evidence-20261206`. Parent assessments use independently maintained scenarios; this implementation does not read their test source or ground truth.

All 93 original CommunityCommons actions and eight added dirty-source files were considered. Only the reachable YearsBetween calendar semantics are ported. The other 92 utility actions, unused phone validation flows, unreachable account/platform scaffolding, and every extra file have evidence-backed exclusions in the retained keep/drop manifest. No arbitrary invoice calculation, loyalty points, trimming policy, obsolete dashboard, stylesheet, sample fixture or old SQL table was migrated merely because it existed in the source tree.

Generic managed kit completion remains NOT_RUN: no explicit source host task/session binding was supplied, and target policy/independent review is separate from migration-helper receipts. This is a local benchmark, not production readiness or proof of every Mendix construct/stack. Original source UI visual parity and live external provider behavior require separate evidence.

## Attribution

Source application: PacktPublishing, *Building Low-Code Applications with Mendix*, copyright (c)2020Packt, MIT License. Pinned source commit `f4a8d70ed8b06e6360ecf81baf88a01faafdaf72`; original app archive SHA256 `3051608b0dde1da5688ca0a1ed65712414b9c1966d0495e23995c0d42ad34585`. This independently rebuilt benchmark retains source attribution in THIRD_PARTY_NOTICES.md. The extra eight files are a separately labeled synthetic dirty variant, not claimed as upstream Packt files.
