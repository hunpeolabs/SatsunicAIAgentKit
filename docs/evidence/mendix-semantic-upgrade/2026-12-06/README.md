# Local semantic-upgrade checks

Node v24.1.0, macOS arm64. Raw logs are retained beside this note.

| Check | Actual result | Scope |
| --- | --- | --- |
| Full repository suite | 924 tests; 900 passed, 24 environment skips, 0 failures | Before the final unsafe-integer regression was added |
| Latest focused migration suite | 72/72 passed | Includes final unsafe-integer guard, workflow, analysis and metrics |
| Packed smoke | Passed | Disposable package installation, expansion and update fixtures |
| Capability validation | Valid | Installed capability catalog |
| Evaluations | Passed | Pulse, gate, design, team, routing, intent and memory fixtures |
| Adapter conformance, release evidence, supply chain | Passed | Local configured checks; no publication |

Lint, syntax and skill quick-validation also passed. The final patch needs its
own exact-commit hosted CI; the earlier fd142a0 run is only a baseline. Tests do
not authenticate source observations or establish universal migration quality.

The independent [packed consumer](../../mendix-semantic-pack/2026-12-06/README.md)
qualifies current runtime/guidance bytes, postinstall, native SQLite and guarded
CLI behavior. The [real-app qualifier](../../mendix-semantic-qualification/2026-12-06/README.md)
executes selected app cases separately. Neither is a fresh generation result.
