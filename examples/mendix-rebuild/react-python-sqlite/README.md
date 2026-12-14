# Orders — independent Mendix rebuild

Local forward-test implementation: React 19 + Vite 8, Python 3, SQLite. No Mendix runtime, service or model dependency. The source is the supplied Mendix 11.13.0 `KitQualification.mpr`, reader revision `4ba2c1ef0a623560df1829c6f5578491314c35f655d44db5fa4753eed712d209`. No source code/model was edited.

## Run locally

```sh
npm ci
npm run build
python3 server.py --port 8766 --db coverage/runtime/orders.sqlite --seed-demo
```

Open http://127.0.0.1:8766. `--seed-demo` deliberately provisions disposable local identities; omit it for an existing database. Local test password: `Orders-local-2026!`. Employees `alice` and `bob` and reviewer `manager` belong to tenant `north`; employee `eve` and reviewer `south-manager` belong to `south`. These accounts are target test fixtures, not migrated source credentials. The server binds loopback only. This is a local functional proof, not production account provisioning or deployment.

## Source behavior preserved

- `Orders.Order`: Number/OwnerName/Tenant strings (80), positive integer Quantity, nonnegative Price, Total default zero, Status default Draft. Before-commit Validate applies on mutation.
- `Orders.CalculateTotal`: Quantity × Price. Source Settings defines DecimalScale 8 and HalfUp; exact decimal strings avoid binary floating point. Quantity is also exchanged as a decimal integer string so browser JSON preserves every signed 64-bit value.
- `Orders.CanAccess`: same tenant and owner match or manager role.
- `Orders.Submit`: Employee execution grant, own same-tenant Draft only; atomic Total calculation and Submitted transition.
- `Orders.Review`: Manager execution grant, same-tenant Submitted only; Approve → Approved, otherwise Rejected. Terminal status cannot be overwritten.
- `Orders.Overview`: Number, Status and Total shown in the target table.

Raw source app security is **Off**, Orders has no entity access rules, and Responsive navigation links only Home. The target deliberately enforces the explicit business predicate and grants at an authenticated boundary. This proves source-derived business behavior; it does not prove matching enforcement or visual parity in a running source UI. Target login, draft intake/edit API, pagination, failure recovery and reachable action controls are explicit additions needed to exercise the model capabilities. The source has no Orders jobs, integrations, custom actions, files or associations; other app modules are outside scope.

The target bounds quantity to SQLite's positive signed 64-bit integer range and price below 1e28 with an input limit. Those operational limits are explicit target choices. No production data import or user migration was requested. Draft editing is supported through PATCH API; the browser focuses on create, submit and review.

## Verification

Run real category checks, each writing actual assertion counts:

```sh
python3 tests/check.py build coverage/check-build.json
python3 tests/check.py behavior coverage/check-behavior.json
python3 tests/check.py authorization coverage/check-authorization.json
python3 tests/check.py database coverage/check-database.json
python3 tests/check.py independence coverage/check-independence.json
node tests/browser.mjs coverage/check-browser.json
```

Browser plugin was unavailable, so browser checks use installed Google Chrome through Playwright. The browser runner uses the macOS Chrome executable; other hosts need to select their installed executable. The Python checks create bounded local HTTP servers and temporary SQLite databases under ignored `coverage/`. Database checks restart the service against the same data and inject an SQLite update failure to verify rollback and recovery. Independence checks disable outbound socket connects in the server and repeat create/submit/review without contacting Mendix. Browser checks run with the same restriction, test login errors, server validation, network failure preserving input, retry, exact totals, approval/rejection, cross-tenant emptiness and mobile layout.

Initial no-network sandbox attempts failed before assertions because loopback binds were denied; reports are retained. Subsequent local socket/browser checks required and received host escalation. Build artifacts, databases, reports, screenshots and migration receipts are ignored. Passing local checks does not supply independent review or the ordinary kit completion pipeline: that pipeline is not installed in this intentionally empty target. Parent review remains required.
