# Evidence-led reconstruction

New tasks require `analyze` before completion. Extract facts with the installed
reader; the helper does not parse the full Mendix metamodel or generate an app.
Use `inspect` with `{"tool":"source_file","arguments":{"path":"javasource/MyModule/actions/Calculate.java"}}` to retain custom code evidence (explicit regular UTF-8 file, maximum512KiB; no hidden files or symlinks). Hashes of these cited files are checked even outside normal model directories. Model the source in a language-independent graph before choosing target code.
Never paste a whole large dump into each prompt: retain reads, page descriptions,
inspect summaries, and trace only the feature currently being implemented.

Use the exact source revision and actual retained `evidenceRef` values. Input:

```json
{
  "schema": 1,
  "sourceRevision": "the actual 64-character source revision",
  "coverage": {
    "inventory": {"status":"COMPLETE","reason":"All pages and modules inspected","sources":["actual evidenceRef"]},
    "entrypoints": {"status":"COMPLETE","reason":"Navigation, startup, entity events, published APIs, jobs and queues inspected","sources":["actual evidenceRef"]},
    "references": {"status":"COMPLETE","reason":"Paged model relationships and custom-code calls inspected","sources":["actual evidenceRef"]},
    "dynamic": {"status":"PARTIAL","reason":"One dynamic Java action dispatch remains unresolved","sources":["actual evidenceRef"]}
  },
  "nodes": [{
    "id":"Orders.Submit","kind":"microflow","entrypoint":true,
    "disposition":"KEEP","reason":"Published application operation",
    "sources":["actual evidenceRef"],
    "obligations":[{"id":"submit-atomic","summary":"Submit owned valid drafts atomically","features":["submit-order"],"cases":["valid","invalid","wrong-owner","rollback","retry"]}]
  }],
  "edges": [],
  "unknowns": [{"id":"java-dispatch","description":"Dispatch names assembled at runtime","affects":["Orders.Submit"],"status":"OPEN","sources":["actual evidenceRef"],"nextEvidence":"Inspect action source and observe bounded dispatch traces"}]
}
```

Coverage status is `COMPLETE`, `PARTIAL` or `UNKNOWN`, with cited rationale.
Nodes use explicit `entrypoint`, `KEEP`/`DROP`/`REVIEW`, reason, sources and
obligations (an empty list is appropriate for dropped nodes). Include pages,
flows, entities, rules, settings and custom artifacts where relevant. Edges have
`from`, `to`, `kind`, `sources`; kinds are `CALL`, `DATA`, `PAGE`, `EVENT`,
`SCHEDULE`, `SECURITY`, `INTEGRATION`, `CUSTOM`, `DYNAMIC`. Root startup,
entity hooks, background jobs and security separately from visible navigation.
Do not infer lack of use from zero ordinary callers or one runtime trace.

The helper follows all supplied edges, retains an entrypoint-to-node path,
rejects dropping reachable nodes, and blocks exclusions while any discovery
category is incomplete or an unknown remains open. Unreachable nodes become
**exclusion candidates**, not automatically proven dead code. Review configured
and dynamic loaders, scripts, reflection, Java, JavaScript and integrations.
Resolve an unknown only with the requested evidence; changing its label is not
proof. An unsupported construct stays a gap with a next evidence action.

Use `view` with `{"kind":"summary"}`, `{"kind":"nodes","offset":0,"limit":25}`
or `{"kind":"trace","node":"Orders.Submit","offset":0,"limit":25}`. Read
case requirements with `{"kind":"obligations","node":"Orders.Submit"}`.
Node, trace and obligation pages are bounded to100rows; follow `nextOffset`. Complete input stays in task state. `analyze` invalidates
design, feature completion and verification; source refresh also clears analysis.
Historical tasks remain readable; adding analysis opts them into the new gate.

Map every kept obligation to real specification feature IDs and target files via
feature checkpoints. Cases are a required planning inventory, **not executed
test results**. Implement source and target probes for them and emit actual
`obligations: [{id, case, status:"PASSED"}]` rows from behavior runners, only
after the named case assertions run successfully. Every kept case must appear
in a successful behavior check covering its mapped features. Unknown/duplicate/failed
case identities and cases exceeding actual assertion counts fail; missing cases
prevent overall completion even if all six categories pass. Build/browser/database
categories remain separate. Graph declarations
and source hashes cannot certify completeness, assertion quality or host authority.

Prioritize risky semantics: unset versus zero, integer width, Decimal model
precision versus widget rounding, UTC/local dates, literal Contains filters,
exact-title matching, association delete behavior, events, transaction boundaries,
draft parent/child lifecycle and effective SecurityOff versus declared roles.
Probe ties, boundaries, malformed provider responses and cancellation/recovery.
Separate observed behavior, inference, unknown and intentional target improvement.

Create one complete vertical slice first, then advance dependency-first. Prefer
one modular backend unless deployment/ownership/scaling requires services; retain
transactions across related operations. Produce an OpenAPI contract and SQL/schema
migrations (or the selected database equivalent), typed DTOs, consistent errors,
pagination and meaningful idempotency. Honor user-selected technologies. Use
native stack tools; avoid adding a workflow engine, vector database, graph server
or universal transpiler merely to migrate a local application. Existing durable
task state, cited JSON graph and bounded views cover the default workflow.

If source runtime can run, freeze source probes and compare observable outcomes
on the new stack. External provider stubs measure contract behavior, not live
acceptance. If runtime cannot run, keep parity unverified and continue supported
static extraction. A passing graph is READY_FOR_DESIGN only.
