# Rebuild a Mendix application in another stack

`--mendix-migrate` installs an optional agent workflow for reconstructing an
application from its Mendix model. Choose the frontend, backend and database
independently. The agent reads the source, records business requirements and
gaps, designs ordinary application code, implements it and verifies the result.
The kit provides model access, workflow state and completion checks. The active
coding agent performs the rebuild; there is no hidden app generator or background
worker. A flag alone cannot guarantee compatibility with every Mendix application.

## Installation and use

From the Mendix repository, with a supported Codex or Claude adapter:

```sh
npx --yes @hunpeolabs/ai-agent-kit@latest bootstrap --agents codex --mendix-migrate
# Existing installation; acquire the published version and preserve local work:
npx --yes @hunpeolabs/ai-agent-kit@latest update --latest --apply --mendix-migrate
```

These commands become available after publication. Add `--mendix-project App.mpr`
when multiple projects exist. `--mendix` is the separate model-development option;
both can coexist. A fresh migration-only install configures source reads with
model writes disabled. Existing development permissions are preserved. Migration
inspection itself never exposes source mutation commands.

Ask the installed host agent, for example:

> Rebuild this Mendix app into /absolute/path/new-orders using Next.js for the
> frontend, Go for the backend and PostgreSQL for storage. Preserve the business
> behavior and permissions. Inspect the whole application, identify missing
> evidence, design module/service boundaries and API contracts, implement it,
> then run UI/API/database and recovery tests until the scoped acceptance passes.

React, Angular, Next.js, backend languages and databases are user choices, not a
fixed translation table. The two qualified reference stacks are listed below;
other choices require their own toolchain and behavior qualification. The agent
uses a separate empty target directory. It preserves the source and existing
work, resumes retained tasks and blocks completion when input or code changes.
The target also needs its normal kit setup, required verification and independent
review before a governed delivery; the migration gate does not grant that authority.

## Durable contract

The installed source helper survives an ephemeral `npx` invocation:

```sh
node .ai-agent-kit/mendix-migrate/cli.mjs start --source /source --target /new-target --file /inputs/start.json
node .ai-agent-kit/mendix-migrate/cli.mjs link --target /new-target --file /inputs/source-task.json
node .ai-agent-kit/mendix-migrate/cli.mjs inspect --target /new-target --file /inputs/read.json
node .ai-agent-kit/mendix-migrate/cli.mjs analyze --target /new-target --file /inputs/graph.json
node .ai-agent-kit/mendix-migrate/cli.mjs view --target /new-target --file /inputs/view.json
node .ai-agent-kit/mendix-migrate/cli.mjs specification --target /new-target --file /inputs/spec.json
node .ai-agent-kit/mendix-migrate/cli.mjs semantics --target /new-target --file /inputs/semantics.json
node .ai-agent-kit/mendix-migrate/cli.mjs baseline --target /new-target --file /inputs/expected.json
node .ai-agent-kit/mendix-migrate/cli.mjs design --target /new-target --file /inputs/design.json
node .ai-agent-kit/mendix-migrate/cli.mjs checkpoint --target /new-target --file /inputs/feature.json
node .ai-agent-kit/mendix-migrate/cli.mjs verify --target /new-target --file /inputs/checks.json
node .ai-agent-kit/mendix-migrate/cli.mjs gate --target /new-target
node .ai-agent-kit/mendix-migrate/cli.mjs resume --target /new-target
```

The public CLI also supports `ai-agent-kit migrate <action>`. `status`/`resume`
inspect state even when incomplete. `gate` and `verify` return nonzero unless
current checks pass. `refresh` explicitly binds a reviewed source revision and
invalidates the old specification/design/evidence while retaining target code.

| Record | Required input |
|---|---|
| start | `stack: {frontend, backend, database}`, `request` |
| link | `sourceTask`: explicit current source host task ID; requires migration routing, preserves existing bindings |
| inspect | `tool`, `arguments`; read tools only, returns a retained `evidenceRef` |
| analyze | Cited semantic graph, coverage, entrypoints, keep/drop decisions, obligations and residual unknowns; see [reconstruction guide](mendix-migrate-reconstruction.md) |
| view | `kind: summary`, `nodes`, `trace` with `node`, or `semantics` with `section: cases or omissions`; bounded `offset`/`limit` |
| specification | `features: [{id, summary, acceptance: [string], sources: [evidenceRef]}]`, explicit `gaps: [{description, status: OPEN or RESOLVED}]`, `excluded: [{name, reason}]` |
| semantics | Current `sourceRevision`, cited coverage for all eleven domains, facts with retained `owner`, known `features`, source `settings` and `sources`; unknown coverage blocks design |
| baseline | Current `planDigest`, expected observations for every case with `origin`, `expected`, `comparison`, `sources`, `reason`; freezes on first implemented checkpoint |
| design | `architecture`, `api`, `data`, `authorization`, `operations` strings; `decisions` list |
| checkpoint | `feature`, `status: PENDING or IMPLEMENTED`, existing `files`, `next` |
| verify | `checks: [{id, category, command: [executable, ...args], features: [featureId], resultFile, timeoutMs?}]` |
| refresh | `expectedRevision`, `reason` |

Read evidence is content-addressed and bound to the model revision. The installed
skill includes focused source-reading/design and verification references. Use
paged `describe` reads for large model elements; process-local result references
cannot be reused across independent CLI calls.

## Scope and verification

The agent inventories entities/associations, flow graphs and expressions, pages,
navigation, roles/entity rules, events, jobs, connectors, custom Java/JavaScript,
widgets, documents and runtime assumptions. Each relevant capability must map to
a feature, an explicit exclusion, or a blocking gap. Unknown constructs are not
silently dropped. Shared source readers retain their documented version/format
limits. See [Mendix setup](mendix.md).

Architecture follows business ownership and transaction boundaries. A coherent
module can remain in one backend; splitting every microflow into a service is
not required. API design includes validation, authorization, errors, pagination,
concurrency and idempotency where needed. Replace runtime plumbing while keeping
its observable responsibilities: permissions, transactions, decimal/time/null
semantics, jobs and integration behavior still matter.

Verification requires **build, behavior, authorization, browser, database and
independence** checks, with behavior coverage for every feature. Commands run
without a shell, bounded to 100 checks and 600 seconds per check. Each must write
a fresh JSON report under `coverage/mendix-migrate/`:

```json
{"schema":1,"assertions":12,"failures":0,"skipped":0}
```

Counts must come from executed assertions. Missing, zero, failed or skipped tests
cannot pass. Source/target/contract drift makes receipts stale. Interrupted runs
remain incomplete and may resume with fresh report paths. Local records are
supplementary execution evidence; an agent-controlled JSON file is not an
independent signature or proof that its test coverage is sufficient.

New tasks generate stable semantic probes for model/widget decimals, dates,
defaults, integers, literal search, transactions/hooks, authorization,
associations, integrations and jobs. Facts require retained source owners and
citations. Probe omissions need source-backed reasons; unknown applicability
blocks readiness. Freeze expected outcomes before the first implemented
checkpoint, then emit actual JSON values under each check's `semantics` object,
with current plan/baseline digests. The helper compares exact JSON, exact decimal
strings or explicit-offset instants, retains bounded counterexamples and fails
differing checks. Missing cases remain NOT_RUN. See the installed
[semantic contract](../assets/mendix-migrate/mendix-migrate/references/semantics.md).

Full expected profiles are retained in content-addressed local snapshots.
Rebaseline requires explicit `refresh` reason and keeps previous snapshots and
attempt logs; changing source expectations to match an incorrect target is not a
repair. Source-runtime parity excludes model-derived and intentional changes.
Origins/citations are locally declared and cannot authenticate execution.
Legacy tasks remain readable without acquiring this new qualification. Passing
finite source-derived tests does not establish complete source equivalence.

Data migration is application-specific: request a source snapshot/export and
file inventory, map identifiers/relationships/types, reconcile counts and business
totals, rehearse restore/retry, and plan write freeze or change capture plus
rollback. With no source dataset, qualify schema and target persistence only;
do not claim historical records or production cutover migrated.

## Reproducible qualification

`test/fixtures/mendix-migrate/` holds model preparation and Mendix runtime cases.
`examples/mendix-rebuild/next-go-postgres/` holds the separately agent-built Next.js/Go/
PostgreSQL application as a reviewable qualification artifact. It is not installed
as a generated solution. Its manifests and lockfiles pin its toolchain inputs.

After installing dependencies and starting the target API/frontend against a
**disposable** database, run:

```sh
node scripts/reference/mendix-migrate.mjs \
  --source /source --target /target --cli /installed-kit/dist/bin/ai-agent-kit.mjs \
  --baseline /evidence/source-business.xml --output /evidence/qualification
```

The target must already have its migration specification/design and actual
implementation. Environment includes `DATABASE_URL`, `DEMO_PASSWORD`, matching
`PLAYWRIGHT_BROWSERS_PATH` and normal Go/Node tools. This runner checks the
10-case source baseline, confirms the named Mendix baseline is stopped, exercises
two deliberately broken candidates, invokes all six installed-kit checks, tests
stale completion blocking and preserves logs and identities. It does not generate
the target or turn scripted execution into live-agent evidence.

The independent forward test uses only source plus the installed skill to build
React/Vite + Python + SQLite in a new target without the reference solution.
See the dated [qualification report](mendix-migrate-qualification.md) for exact
artifacts, hashes, failures retained and limits. This fixture has Security Off,
zero entity access rules and incomplete interactive source navigation: target
checks demonstrate source-derived flow behavior with a stricter authenticated
boundary, not observed full original UI/security parity. Production identity,
legacy-data cutover, all Mendix versions, native mobile/offline apps, arbitrary
widgets/Java actions and every target-stack combination remain unqualified.

The [reconstruction guide](mendix-migrate-reconstruction.md) documents the REA comparison, technology choices, installed graph/trace interface and current limitations. New tasks require this analysis before completion.

For the public multi-feature app, initial/final rates and deliberate source differences, see [complex benchmark](mendix-complex-migration-qualification.md).
