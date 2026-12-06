# Lackluster Video replacement

Next.js / React frontend, FastAPI backend, and SQLite persistence reconstructed from `Lackluster_Video_Ch12.mpr` (Mendix 8.18.1.13528). This is a runnable candidate, not certified source-runtime parity. No source runtime or source database was supplied.

## Start

From this target directory:

```sh
./scripts/start.sh
```

Open **http://127.0.0.1:3971**. The API is **http://127.0.0.1:8971**, interactive API documentation is `/docs`, and the OpenAPI schema is `/openapi.json`. The frontend proxies `/api` to port 8971. Both applications bind only to loopback.

The startup script defaults to the supplied toolkit's Python environment. Override `PYTHON` with an environment containing `requirements.txt` if needed. JavaScript dependencies have been copied locally into `node_modules`; no download is necessary. To run independently:

```sh
/private/tmp/aak-video-live-pilot-20261206-g819cmqp/toolkit/python-env/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8971
# Separate terminal:
npm run dev
```

Production frontend: `npm run build`, then `npm start`. The backend command stays the same. SQLite initializes automatically in `runtime/video.sqlite3`. Override `DATABASE_PATH` for a separate database. Stop processes with Ctrl-C. Configuration and business records survive restart. No demo business records are seeded.

This execution sandbox denied socket binding (`EPERM`) on both requested ports, so servers could not remain running here. Startup must be exercised in an environment that permits local listening sockets.

## API contract

Source security is **Off**. All routes deliberately allow public access; no artificial login or role restrictions were added.

| Route | Methods | Body / response |
|---|---|---|
| `/api/health` | GET | status, security, database |
| `/api/configuration` | GET, PUT, PATCH | `member_minimum_age`: nullable signed 32-bit integer; id is always 1 |
| `/api/members` | GET, POST | `first_name`, `last_name`, `email`, `rating`, `birthday`, `active`, `full_name`; optional `phone_numbers` array |
| `/api/phone-numbers` | GET, POST | `phone_number`, `phone_number_type`, `member_id` |
| `/api/movies` | GET, POST | `title`, `description`, `rating`, `release_date` |
| `/api/rentals` | GET, POST | `rented_date`, `due_date`, `movie_id`, `member_id` |
| `/api/fees` | GET, POST | `rental_fee`, `late_fee`, `total_amount_due`, `discount`, `member_id`, `rental_id` |
| `/api/{entity}/{id}` | GET, PUT, PATCH, DELETE | Read, merge changes, or delete one record |
| `/api/members/{id}/phone-numbers` | GET, POST | Read or add associated phone numbers |
| `/api/movies/import` | POST | `{"movie_name":"Alien"}`; returns `added`, `message`, `close` |

Collections return JSON arrays. Records have an integer `id`; members also expose the generated `member_id`, computed `full_name`, and UTC creation/change timestamps. POST returns 201 (nested phone POST returns 200); update returns 200; deletion returns `{"deleted": id}`. Missing records return 404. Validation errors return 422 with `detail.fields`; provider errors return 502, and absent provider configuration returns 503. PUT and PATCH both merge provided fields.

List queries support `limit` (1–1000, default 100), `offset`, `sort` (field name), `order=asc|desc`, `q`, and individual field filters. Names, title, description, email and phone use literal case-insensitive Contains; `%` and `_` are ordinary characters. Numbers use equality; date filters accept ISO prefixes (release year works as `release_date=2000`). Active is `true` or `false`. The UI uses 20 records per page.

Decimals are JSON strings and SQLite TEXT, rounded half-up to eight fractional digits. Null and zero remain distinct. Dates accept ISO dates or ISO datetimes. Birthday is stored as a date; other dates preserve an explicit offset or receive UTC when omitted. The UI uses date-only controls. Unedited decimal values preserve precision; edited inputs round half-up to two places on blur. The API permits direct eight-place values.

Member ratings: `Platinum`, `Gold`, `Silver`, `Sketchy`. Phone types: `Home`, `Work`, `Cell`. Member save validates required fields, the exact source email regex, and whole-year age against configuration. The full name is always recomputed. Phone form Save intentionally permits empty values: the source custom validator is not wired to this form. Fees are manually entered; totals are not automatically calculated. Associations are optional and deletion clears references while retaining other records.

Example:

```sh
curl -X POST http://127.0.0.1:8971/api/members \
  -H 'Content-Type: application/json' \
  -d '{"first_name":"Ada","last_name":"Lovelace","email":"ada@example.com","rating":"Gold","birthday":"1980-01-01","phone_numbers":[{"phone_number":"555-0100","phone_number_type":"Cell"}]}'
```

## MovieDB integration

`TMDB_BASE_URL` is deliberately unset by default. For a local provider fixture, set it to a loopback URL ending in `/3`. The app requests `GET {base}/search/movie?api_key=...&query=...` with URL encoding. `TMDB_API_KEY` and `TMDB_TIMEOUT` (default 10 seconds) are configurable. Expected JSON: `{"total_results":1,"results":[{"title":"Movie","overview":"Description","vote_average":7.5}]}`.

Import compares exact titles against existing records, maps title/overview/vote_average, and deliberately does not map release date. Duplicate titles within one new response are retained, matching the source's deferred batch commit. Empty responses keep the import dialog open. Success or all-existing duplicates close it. Invalid responses produce an error with no partial import. The source GET timeout is 300 seconds; the replacement defaults to 10 for bounded failure recovery and can be set to 300. No external service was contacted during development.

## Checks

```sh
PYTHONDONTWRITEBYTECODE=1 /private/tmp/aak-video-live-pilot-20261206-g819cmqp/toolkit/python-env/bin/python -m tests.test_api
npm run build
# After starting both servers, with a locally installed Playwright browser:
npm run test:browser
```

Backend tests use an isolated `runtime/test.sqlite3`, the real FastAPI application, and SQLite. Integration tests mock only the HTTP transport and inspect real imports/persistence; they do not establish live provider acceptance. Rollback testing injects a failure on the second valid child write, checks that the parent and first child were rolled back, then retries. Persistence testing imports the backend in a fresh Python process.

Build and backend results are recorded under `runtime/`; durable assessment is in `VERIFICATION.md`. Browser checks were attempted but blocked by a missing local Chromium executable and denied server sockets. Downloads were forbidden. Kit standards verification was attempted and blocked by absent target kit configuration. No managed review or source-runtime equivalence is claimed.

See `MIGRATION.md` for source evidence, intentional differences, exclusions, and unresolved semantics.
