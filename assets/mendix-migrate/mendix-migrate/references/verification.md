# Completion evidence

Create observable acceptance from the source's business capabilities and the
user's requested changes. Prefer a running Mendix baseline and independently
specified expected values. When unavailable, distinguish source-derived tests
from observed behavioral parity. Never claim all possible Mendix apps or stack
combinations are qualified from one reference application.

For a benchmark, freeze business scenarios before scoring, retain the first
runnable candidate and every repair round, and measure errors per executed
scenario separately from feature completion. Keep unsupported, blocked and
unrun scenarios in the frozen denominator. Report cleanup precision, recall
and required-component preservation against independently labeled keep/drop
ground truth; an unreferenced ordinary caller does not prove safe removal.
Label public originals and injected dirty variants separately. A repaired test
harness, a newly discovered source expectation and a repaired application are
different events: preserve previous results and rerun the unchanged first
candidate when correcting an expectation. Put added regression scenarios beside
the original denominator, rather than rewriting the original sample silently.

`verify` takes `checks`, each with `id`, `category`, `command` (executable and
argument array), `features` (feature IDs), optional `timeoutMs` (100–600000), and a
fresh `resultFile` under `coverage/mendix-migrate/`. Checks execute sequentially
inside the bound target using current host permissions. Each command must run
real assertions and write `{"schema":1,"assertions":12,"failures":0,"skipped":0}`
using its actual test counts. For analyzed tasks, behavior reports also include
`obligations: [{"id":"submit-atomic","case":"rollback","status":"PASSED"}]`
for the exact cases actually executed successfully. Emit these from real test
results, not from the requested graph or a copied expected-case list. All kept
cases must be covered by successful behavior checks whose feature scope includes
the obligation. Missing cases block completion despite positive assertion totals. Adapt a real runner report; a hardcoded success
file or an echo command is not evidence. Keep the output directory ignored.

New migrations also require [semantic outcome comparison](semantics.md). Emit
actual JSON values under `semantics` with the current plan and baseline digests.
The helper compares them itself, marks differing checks failed, and retains
counterexamples. A positive assertion count or PASS label cannot substitute for
these observations. Missing cases remain NOT_RUN in the frozen denominator.
Old task records remain readable; their legacy PASS is not semantic qualification.

Required categories are `build`, `behavior`, `authorization`, `browser`,
`database`, and `independence`. Every feature requires a behavior check. Include
transaction failure, retry/concurrency, validation, integrations, jobs and files
where used. Exercise the UI in a real browser and authorization through direct
API calls. Test database persistence across restarts. For independence, stop
the Mendix baseline or deny its network access and re-exercise the application.

Checks must leave source and target application bytes stable. Local logs, test
outputs and caches stay in ignored runtime/build directories. A changed source,
target, specification or checkpoint invalidates earlier checks. Failed checks,
missing reports, zero assertions, skipped tests, timeouts and interruptions never
produce a successful migration. Preserve failed attempts and repair the actual
cause before rerunning with fresh report paths.

Also run the target's required kit verification and independent review. The
migration helper's local receipts supplement that pipeline; they do not replace
its authority or give the writer permission to sign their own review. A release
qualification additionally needs packed-kit installation, clean target install,
source/target/package identities, host/model versions, source stability and
explicit disclosure of scripted vs live-agent execution and human intervention.

Only state complete when the in-scope application runs with the selected stack,
the required checks pass on the current bytes, and mandatory target review is
satisfied. Record untested platforms, unsupported source constructs and remaining
coverage separately. Report actual elapsed time and available usage; unknown
cost is unavailable rather than zero.
