# Verify the actual behavior

Check the script against the project before application. Validate the resulting
model with the matching Mendix validator and compare with baseline errors. Re-read
the changed element and its callers. A model check does not exercise behavior:
add or run a focused regression for the bug, including the relevant failure path.

For microflows and nanoflows, inspect inputs, null/empty cases, branches, commits,
exceptions, and caller expectations. For pages, inspect bindings, navigation,
permissions, and the affected interaction. For domain changes, check associations,
access rules, persistence, and data impact. For actions/widgets, run the applicable
Java/JavaScript checks as well as model consistency.

Run app behavior in an isolated development/test environment. Do not use production
data or silently provision a runtime database. If no test runtime is available,
report model validation separately from the unexecuted behavior test. Keep the
kit's required review and evidence policy; installing this skill grants neither
review authority nor permission to weaken project checks.

Report intent assertions separately from model validation and behavioral tests.
An unavailable browser or runtime is NOT_RUN/BLOCKED, never a passing behavior
check. Keep baseline errors separate from new failures. Read the compact error
code and next action; do not retry a write when its result is uncertain. Reuse a
valid read reference instead of re-running completed work. References are local
to this bridge process and expire after model changes, eviction or restart.


## Completion is governed by the pipeline

Run the installed kit's `runtime check run --id TASK --tier handoff` and inspect
`runtime task verify --id TASK` before claiming verified completion. The fast tier
is partial. Model changes require typed `mendix` model and behavior checks with
pinned project/scenario contracts; the setup placeholder is not a test runner.
Use actual executed case results and assertion counts, never synthesize a pass
from reading the model. Add applicable security/UI/data/integration scenarios.

The report binds task, policy, candidate and model revision. Any subsequent edit
needs fresh evidence, including changes to Git-ignored model files. Required
review still applies. If prerequisites or scenario coverage are missing, report
what changed and what is blocked. Do not replace the check with `exit 0`, remove
an obligation or approve your own policy migration to obtain completion.
