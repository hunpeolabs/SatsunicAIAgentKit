# Independent Mendix Orders forward-test

Result: **LOCAL_EXECUTION_PASSED_TWICE**. This is an independently authored React/Vite + Python/SQLite app derived only from the supplied raw source and migration skill. No parent target, intended solution or parent tests were read. No original Mendix UI parity or generic kit completion is claimed.

## Identity and timing

- Source: `/private/tmp/aak-mendix-migrate-proof-20261206/source/KitQualification.mpr`, Mendix 11.13.0. Source reader revision `4ba2c1ef0a623560df1829c6f5578491314c35f655d44db5fa4753eed712d209`.
- Source MPR SHA-256: `986b2e5bd64b03aebaba4a1631e76db90a1b13781d3a8a557c769bd62c3be153`.
- Target: `/private/tmp/aak-migration-independent-20261206`. Final target candidate: `4e6a40b53e52afb39c6bcd073db4e6b04947bac81b5b68d4db7d0b1f294c525f`.
- Final first attempt: `b1a2aa76-3c44-4b97-b83a-fb5c03b8dce0`. Repeat: `d1b51b89-1104-4ae2-8187-8f5cb4f5ee93`. Both sourceStable and targetStable are true.
- Elapsed to report: 820.20 seconds (13.67 minutes). Usage/cost: unavailable.
- Host observations: {"node": "v25.9.0", "migrationNode": "v24.1.0", "python": "Python 3.14.4", "browser": "158.0.8127.108", "mxcli": "mxcli version v0.35.0 (2026-12-03T15:44:25Z)"}. Exact file identities: `file-identities.json`.

## What the raw source says

Orders has one persisted Order entity, five microflows and an overview. Quantity > 0 and Price >= 0 before commit; Total starts at zero. Submit permits own same-tenant Draft only, calculates quantity × price, and transitions to Submitted; its execute grant is Employee. Review requires manager role, same tenant and Submitted, yielding Approved or Rejected; execute grant is Manager. CanAccess is same tenant AND (owner matches actor OR manager). Source runtime settings define scale 8 and HalfUp rounding. Overview columns are Number, Status and Total. Raw Orders references are retained in `order-refs.txt`; whole module extraction in `Orders.mdl`; revision-bound helper reads remain under target `.ai-agent-kit/mendix-migrate/reads/`.

Important limitation: raw source app security is Off, Orders has no entity access rules, and Responsive navigation links Home only. The target intentionally enforces the explicit business predicate and grants at a server-authenticated boundary, with local test users. That is a scoped target security improvement, not observed enforcement parity. Other app modules, source UI parity, production data/user import and production cutover are explicit exclusions.

## Implementation

Actual React UI → same-origin Python JSON API → SQLite persistence, with session cookies, scrypt passwords, protected actor/tenant/role, bounded pagination, exact decimal strings, atomic transitions and real owner/tenant filtering. Employee creates and submits drafts; manager approves/rejects. Invalid input and network failures retain the form; retry works. Draft edit is available by API. Source has no Orders integrations, jobs, custom actions, files or associations.

A review caught JavaScript safe-integer precision before final verification. Quantity now crosses JSON as exact digit strings; regressions verify 9007199254740993 × 0.00000001 = 90071992.54740993 in API and browser. Target operational limits are positive signed 64-bit quantity, price < 1e28, eight fraction digits with HalfUp, and bounded requests.

## Verification

| Category | Final cycle | Repeat | Coverage |
|---|---:|---:|---|
| Build | 4 | 4 | Vite production output, React JS, CSS, Python compile |
| Behavior | 33 | 33 | Intake/edit validation, draft defaults, exact total, large integers, approval/rejection, repeated/invalid transitions, pagination, concurrent submission/review |
| Authorization | 32 | 32 | Anonymous, bad login, other owner, other tenant, manager/employee execute grants, protected fields, cross-origin, logout |
| Browser | 29 | 29 | Real Chrome create/submit, exact totals, approve/reject, bad login, validation, aborted network retaining form and retry, other-tenant emptiness, mobile overflow, no runtime errors |
| Database | 8 | 8 | Session/order persistence after restart, injected update failure, rollback of total/status, retry after repair, submitted persistence, DB constraint |
| Independence | 6 | 6 | Server outbound socket connects denied; create/submit/review still work without Mendix |
| **Total** | **112** | **112** | **Zero failures or skips** |

Earlier candidate direct probes passed 105 assertions; they are preliminary only. Four initial sandbox API categories failed before assertions due to denied loopback binding. Host escalation approved bounded local HTTP/Chrome runs; these failed receipts are retained under target coverage. npm network fetching stalled; an owned clone of the npm cache supplied offline packages, then was removed after installation; package-lock and installed dependencies remain. An OPEN source UI parity gap correctly made helper verify reject; `verify-open-refusal-receipt.txt` preserves that negative test. Per scope, source UI/enforcement parity was then explicitly excluded and the scoped specification/design/checkpoints renewed before final verification.

Browser plugin was unavailable; Playwright used installed Chrome. Screenshots at 1280×900 and 390×844 were rendered; the final desktop and mobile surfaces were visually inspected. Checked table labels, number/price/total readability, status distinctions, action availability, form alignment, header/session identity, and mobile containment. Mobile table deliberately scrolls horizontally; full mobile action journeys were not separately qualified. Screenshots and browser version are retained under `screenshots/`. No generated visual concept or fidelity-to-source-design claim is involved.

## Workflow findings and limits

- Durable helper start, inspect, specification, design, checkpoint, verify and repeated verify all worked with Node24; each source read bound to the saved revision.
- Helper correctly rejected OPEN gaps; local PASSED status explicitly says it is not independent review or arbitrary Mendix compatibility.
- Reader schema lacks appsecurity/settings/taskqueue/scheduledevent types, so raw mxcli was necessary for full security/runtime inspection. Broader migration discovery should make that fallback prominent.
- CodeGraph reported this source unindexed; bounded raw reads were used. No index or trust state was changed.
- Generic kit verification/task runtime is not installed in this intentionally new empty target: **NOT_RUN**. Parent independent review remains required. Helper PASSED must not be presented as generic managed completion.
- Ordinary Python standard-library HTTP server, demo account setup, local cookies and macOS Chrome path are local proof choices, not production deployment qualification. No source runtime/UI observed by this agent, marketplace parity, data migration, all-stack compatibility, deployment or performance/load testing is claimed.
- No source/model edits, Git configuration/trust changes, commit/push, publication, production account use, external messages, hidden coding workers or shared target reads occurred.

Official stack references consulted: [Vite guide](https://vite.dev/guide/) and [Python SQLite documentation](https://docs.python.org/3/library/sqlite3.html).
