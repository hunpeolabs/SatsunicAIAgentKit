# Discovery, design and continuation

The helper accepts `start`, `link`, `status`, `resume`, `gate`, `inspect`, `specification`,
`analyze`, `view`, `semantics`, `baseline`, `design`, `checkpoint`, `refresh` and `verify`. Pass `--target /absolute/new-app`
and, except for status/resume/gate, `--file /absolute/input.json`. `start` additionally
accepts `--source /absolute/mendix-app`. Run it from the installed source helper.
After start, call `link` with `{"sourceTask":"the explicit task ID in the current
source host context"}`. This binds that source conversation's governed task to
this target so source-host completion also requires current migration checks.
Never infer a latest task. Missing explicit host context is a prerequisite for
managed source completion, not permission to invent a task ID. Existing bindings
to another migration are preserved. Target policy/review still applies separately.

Inputs are structured JSON; commands are argument arrays, never shell snippets.

Start input: `{"stack":{"frontend":"Next.js","backend":"Go","database":"PostgreSQL"},"request":"the user's actual rebuild request"}`.
The target must already exist and be empty. Creating it is part of authorized
implementation, not research. The helper records progress under the target's
`.ai-agent-kit/mendix-migrate/`; keep this machine-local directory out of Git.

Use `inspect` with `{"tool":"mendix_list","arguments":{"type":"modules","limit":100}}`
or a source describe/search/context. Its `evidenceRef` retains the complete
returned read at that revision. Follow pagination and describe windows; process-local
MCP result references do not survive a separate helper invocation. Use describe
with explicit offsets again or the persistent MCP connection for more content. A bounded
context is not full extraction. Catalog references are partial: inspect Java and
JavaScript actions, entity events, navigation, integrations, queues, scheduled
events and runtime/configuration entrypoints. Inspect custom code and themes
with the host's normal read tools. Report unavailable or proprietary dependencies.

The typed reader catalog is not the complete Mendix metamodel. If it lacks
application security, runtime settings, task queues or scheduled events, inspect
these through documented read-only operations of the checksum-verified installed
mxcli and retain the output, command, version and source revision with the
analysis. Do not mistake an unsupported catalog type for an absent capability.
Check effective security level, entity rules and actual navigation before claiming
permission or UI parity. A flow predicate alone does not prove source enforcement.
Never use this fallback to mutate the source or expand the reader's write authority.

Separate model types from observed defaults and widget behavior. A legacy client
can display an unset numeric value as zero while the runtime still distinguishes
unset from explicitly saved zero. Probe creation, explicit values and restart;
do not infer `empty` semantics from the displayed value or translate every case
to a target null check. Fresh server reads are needed when a client API returns
cached objects. Inspect widget precision, parsing and rounding separately from
entity precision: an eight-place Decimal does not prove an eight-place UI input.
Preserve untouched precise values when applying display or edited-input rounding.

Exercise new and existing parent/child forms, including child save, parent
validation failure, retry and cancel. Translate necessary draft state and
transaction boundaries into the chosen stack. If cleaning a broken source
autocommit/orphan path, record the observed source behavior and intentional target
improvement explicitly; do not claim exact intermediate persistence parity.

Record `specification` as:

```json
{
  "features": [{"id":"submit-order","summary":"Employee submits their own draft order","acceptance":["Only the owner can submit; reject empty orders"],"sources":["the evidenceRef returned by inspect"]}],
  "gaps": [],
  "excluded": [{"name":"unused sample module","reason":"confirmed absent from runtime and static entrypoints"}]
}
```

Each gap has `description` and `status` (`OPEN` or `RESOLVED`). An uninspected
model is a gap, not an exclusion. Specifications must retain evidence for rules,
permissions and side effects. Include file/code evidence in the source analysis;
the helper's model read alone does not prove complete dependency coverage.

Record `design` with non-empty `architecture`, `api`, `data`, `authorization`,
`operations` strings and a `decisions` list. Choose module/service boundaries by
responsibility, transactions and operational need; a source module is not a
microservice. Preserve the user's backend and database. Define API requests,
responses, errors, pagination and necessary idempotency. Model data constraints,
precision, dates, associations, file storage and background work explicitly.
Non-persistable source objects can become DTOs or UI state rather than tables.

Before design, record the complete cited `semantics` profile described in
[semantic probes](semantics.md); unknown applicability blocks readiness. Before
an implementation checkpoint, record `baseline` expected values for every planned
case. They freeze at the first implemented checkpoint. Explicit source refresh
also supports a reviewed expectation correction at the same revision; retain
the reason, old content-addressed snapshot and separate before/after results.
Do not rewrite expectations merely to accept the target's output.

Implement real vertical slices. Record `checkpoint` with `feature`, `status`
(`PENDING` or `IMPLEMENTED`), existing target-relative `files`, and `next`.
Implemented is progress, not a passed acceptance test. Do not overwrite the whole
target on retries. Status/resume reports current drift and retained next action.
If source hashes change, inspect that source revision and call `refresh` with
`expectedRevision` and `reason`; specification/design/checks are invalidated while
target code is preserved. Renew the affected analysis and implementation.

Local helper state is not an authority store. Run implementation inside the
target's authorized workspace and use its own task/session/policy. Never infer
write permission for a sibling directory from source read access. Missing runtime
or dependencies should produce a concrete prerequisite and independent work can
continue; do not start an unlimited worker/retry loop.
