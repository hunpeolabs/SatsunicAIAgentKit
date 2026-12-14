# Mendix migration qualification, 2026-12-06

This qualification establishes a working optional agent-led rebuild workflow for
a scoped Mendix Orders fixture. Two real target stacks run without Mendix. It is
not a universal Mendix transpiler, a full original-UI parity claim, or production
cutover approval. Candidate-wide checks and packed installation receipts are
retained with the final candidate identity in
`docs/evidence/mendix-migrate/2026-12-06/`.

## Source and boundaries

The source is Mendix11.13.0, MPRv2, with Orders.Order, CalculateTotal, CanAccess,
Validate, Submit, Review and Overview. Reader revision:
`4ba2c1ef0a623560df1829c6f5578491314c35f655d44db5fa4753eed712d209`.
MPR SHA256: `986b2e5bd64b03aebaba4a1631e76db90a1b13781d3a8a557c769bd62c3be153`.
An official model check returned zero errors. Ten actual Mendix runtime cases
passed on a disposable copy: exact/zero totals, owner/coworker/manager/tenant
access, permitted/denied submission and review. JUnit includes executed assertion
counts, not merely an exit code.

Source app security is Off, entity AccessRules are empty and Orders is not linked
from the responsive navigation. Consequently the source baseline proves flow
predicates and transitions. The targets deliberately enforce these predicates
and declared execute grants at authenticated server boundaries. Original
interactive UI/security enforcement parity is unobserved and explicitly excluded.
Unused templates/platform UI plumbing were replaced with target responsibilities.
No source production dataset, user directory or files were supplied; legacy-data
ETL and live cutover are not qualified.

## Two executed rebuilds

| Proof | Stack | Executed checks |
|---|---|---|
| Primary agent implementation | Next.js16.5 / Go1.26.2 / PostgreSQL18.4 | Six categories, initial83 assertions in source harness (before final grant/limit regressions); exact Decimal8, owner/tenant/role authorization, transaction rollback, eight concurrent submissions with one transition/event, real Chromium UI and mobile containment |
| Independent source-only forward test | React/Vite / Python3.14.4 / SQLite | Two helper passes of112 assertions each: build4, behavior33, authorization32, browser29, database8, independence6; no failures or skips |

The primary source harness additionally detects deliberately introduced
wrong-calculation and cross-tenant-access defects, rejects a changed candidate
through `gate`, and accepts the restored bytes. Seven additional assertions
confirm PostgreSQL restart preserves an exact submitted total and session through
the running API. Root and frontend `npm ci` succeed from lockfiles; Go module
verification succeeds. Matching Playwright Chromium was installed and used.

The independent agent received only the raw source, the migration skill and a
separate empty target; it did not read the primary target, intended solution or
parent tests. It authored the frontend/backend/database implementation in the
active agent workflow. Its runner then executed real tests. Reported elapsed time
was820 seconds; provider usage/cost was unavailable. It found/fixed a JavaScript
safe-integer precision defect and tested `9007199254740993 × .00000001` through
API and browser. Tests also cover failed requests retaining form input, recovery,
approval/rejection, DB restart, injected update rollback, concurrent transitions
and operation with outbound socket connections disabled.

This is one independent live-agent forward test, not a repeated model benchmark
or automatic proof that every host loads every skill correctly. Local helper
PASSED is supplementary execution evidence. Generic target kit completion and
signed independent release review were not run for these new target apps.

## Bugs found, negative controls and recovery

- Primary Go implementation initially restricted decimals to two places. Review
  corrected fixed-scale math and exact decimal-string API output; the eight-place
  total regression passes. Primary fixture keeps explicit quantity1..10000 and
  price0..1000000 bounds to prevent int64 overflow; this disclosed operational
  constraint does not qualify the full Mendix Decimal range.
- Independent UI initially risked rounding64-bit quantities through JavaScript
  numbers. Exact string transport and UI/API regressions corrected it.
- The typed model reader lacks some application-security/runtime catalog types.
  Independent discovery used verified read-only mxcli output. Skill guidance now
  makes that fallback and effective-security/navigation inspection explicit.
- Runtime review added source-evidence hash checks, design/feature freshness,
  concurrent-contract edit preservation, unique evidence IDs, recoverable setup
  journaling, source-reader-only installation and fail-closed interrupted checks.
- Component regressions reject nonempty/nested targets, source mutation tools,
  invented/tampered reads, missing categories, zero/skipped reports, stale/reused
  results, path escapes/symlinks, active locks and source drift. The ordinary
  source-host completion requires an explicit task-to-target link and cannot bypass an incomplete migration; delivery receipts
  bind ignored source/task changes.
- A deliberately OPEN source UI gap correctly blocks the helper. Final scoped
  specifications explicitly exclude unobserved UI parity; the refusal remains
  retained. This is a scope disclosure, not evidence that UI parity was tested.
- Earlier sandbox loopback/network failures and the initial missing Chromium
  failure were retained. A source baseline read-only mount could not acquire its
  runtime test lock; corrected execution tests an identical disposable source
  copy and preserves the original source revision.

## Reproduction and evidence

The reference applications are under `examples/mendix-rebuild/`. They are
reviewable qualification artifacts, not installed app templates. Source model
preparation and cases live under `test/fixtures/mendix-migrate/`; supply an
appropriately licensed Mendix starter/input project and the pinned toolchain.
Use [the feature guide](mendix-migrate.md) for installation, structured contracts
and the reference runner. It qualifies an already agent-built target rather than
copying a template and calling that autonomous generation.

Raw evidence is preserved at
[docs/evidence/mendix-migrate/2026-12-06](evidence/mendix-migrate/2026-12-06/):
source JUnit/logs, primary red/green/stale receipts, restart proof, lockfile
install logs, independent report, both independent receipts, file hashes and
screenshots. Failed attempts remain alongside final successes. The final packed
candidate has its own archive identity and readback receipts; older2.1 snapshots
are preliminary and are not proof for2.2 bytes.

Local macOS/Node24 and the described reference stacks are the measured boundary.
All Mendix versions, custom Java/widgets, native mobile/offline, production SSO,
all database engines and backend languages, production load, historical-data
migration, deployment and cross-platform host enforcement require their own
qualification. A project with unsupported or uninspected behavior must retain a
blocking gap rather than claim a completed rebuild.

## Additional public multi-feature benchmark

The [Lackluster Video qualification](mendix-complex-migration-qualification.md) adds a real Mendix8.18.1 runtime baseline, a labeled dirty variant, frozen initial/final74scenario rates,20keep/drop decisions, mobile/recovery checks and the REA-inspired installed graph/case-closure upgrade. Its source/security/parity limits are reported separately from the Orders baseline.
