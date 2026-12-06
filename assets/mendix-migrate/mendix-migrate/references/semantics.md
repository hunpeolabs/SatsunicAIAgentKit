# Source semantics and repair

The workflow generates probes from cited source facts. It does not infer missing
Mendix settings or execute a source baseline for you. Inspect model properties,
custom code and a running source where available. Use independent expected
values; keep unavailable observations explicit.

After analysis and specification, record `semantics` with:

```json
{
  "schema": 1,
  "sourceRevision": "the bound 64-character revision",
  "coverage": {
    "defaults": {"status":"COMPLETE","reason":"Inspected defaults and startup flows","sources":["retained evidenceRef"]}
  },
  "facts": [{
    "id":"order-quantity", "domain":"defaults", "owner":"Orders.Save",
    "features":["submit-order"], "sources":["retained evidenceRef"],
    "settings":{"attribute":"Quantity","default":"0","allowsUnset":true}
  }]
}
```

The example abbreviates coverage. Supply **every** domain below. Each needs a
non-empty reason, retained source citations and `COMPLETE`, `NOT_APPLICABLE` or
`UNKNOWN`. COMPLETE requires facts; NOT_APPLICABLE requires source evidence of
absence or explicitly agreed scope, never just lack of ordinary callers. UNKNOWN
blocks readiness. An all-NOT_APPLICABLE profile yields no semantic passing cases
and cannot establish source equivalence.

| Domain | Inspect and probe |
| --- | --- |
| `decimal_model` | Model scale/range, positive/negative ties, precise storage round trip |
| `decimal_widget` | Parsing/blur, edited precision, untouched values and adjacent inputs |
| `date_time` | Localize setting, offset/day/DST boundaries and calendar reopen/edit |
| `defaults` | Omitted/unset/zero/false/empty values, startup and restart |
| `integer` | Exact bounds, fractions, booleans and malformed input |
| `literal_search` | Literal `%`, `_`, escape, case/operators and every filter control |
| `transactions_hooks` | Error mode, events, intermediate-write failure, retry/cancel drafts |
| `authorization` | Effective security, additive roles, direct API/object/member access |
| `associations` | Both-direction delete rules, optional/missing references, in-memory objects |
| `integrations` | Empty/malformed provider data, timeout/recovery, partial batch failure |
| `jobs` | Trigger/version, enqueue on commit, rollback suppression, duplicate retry |

Facts need stable IDs, retained graph owners, known feature IDs, non-empty JSON
settings and source reads from the current revision. Use multiple facts when
settings differ. Source platform version matters. Do not treat object commit as
SQL COMMIT, assume every grant is restrictive, or turn a source module into a
microservice automatically.

Inspect cases with `view` input
`{"kind":"semantics","section":"cases","offset":0,"limit":25}`. Follow
`nextOffset`; limits are 1–100. For individual inapplicable probes, supply a fact's
`omittedProbes` map keyed by the exact generated probe suffix, each with `reason`
and `sources`. At least one probe must remain per fact. Inspect omissions with
`section:"omissions"`; omissions never count as passing executions.

Record `baseline` before the first IMPLEMENTED checkpoint:

```json
{
  "schema":1,
  "planDigest":"current plan digest",
  "observations":[{
    "id":"semantic:order-quantity:unset-versus-zero",
    "origin":"MODEL_DERIVED", "expected":{"omitted":null,"explicitZero":0},
    "comparison":"EXACT", "sources":["retained evidenceRef"],
    "reason":"Expected values derived from inspected model; runtime unavailable"
  }]
}
```

Supply exactly one expected observation for **every** generated case, including
database/browser probes. `SOURCE_RUNTIME` means values actually observed on the
source; retain command, version, inputs and raw result as readable evidence.
`MODEL_DERIVED` means conformance to inspected specification, not observed parity.
`INTENTIONAL_CHANGE` records an agreed target difference with its reason. The
helper validates citations and hashes but cannot authenticate a claimed origin.
Never label model-derived expectations as runtime observations.

EXACT compares JSON values and types, preserving null/zero distinctions, array
order and UI strings. DECIMAL accepts plain decimal strings and normalizes only
trailing zeros/signed zero, without binary floating point. INSTANT requires an
explicit ISO offset and compares exact nanoseconds. Date-only values and display
precision generally require EXACT; never add tolerances to hide differences.
Integers outside JavaScript's safe numeric range must retain their exact digits
as strings at the API/test boundary; unsafe numeric integers are rejected before
comparison rather than accepted after JSON rounding.

Each successful verification command emits actual results for its category and
feature scope, alongside actual assertion counts and obligation outcomes:

```json
{
  "schema":1,"assertions":4,"failures":0,"skipped":0,
  "semantics":{
    "planDigest":"current plan digest", "baselineDigest":"current baseline digest",
    "observations":[{"id":"semantic:order-quantity:unset-versus-zero","actual":{"omitted":null,"explicitZero":0}}]
  }
}
```

Read actual API responses, UI controls and persisted data. Do not copy expected
values into actual values or manufacture assertion counts. Cases must appear
once across checks, under their generated category with every mapped feature in
scope. Wrong digests, duplicate/unknown cases and status-only observations fail.

For database rollback, fail the **second valid write** after the first succeeds,
assert neither persists, remove the failpoint and retry successfully. A rejected
single INSERT does not prove multi-write atomicity. Test source error modes and
intentional improvements separately.

On failure, inspect `verification.semantics.counterexamples` (case ID, JSON pointer,
expected/actual previews and hashes), find its owner in the semantic case view,
then use graph `view` with `{"kind":"trace","node":"owner ID"}`. Repair the
smallest responsible slice and rerun affected tests, then all frozen checks with
fresh result paths. The helper bounds/redacts previews; retain private raw results
locally for diagnosis. Do not narrow the frozen case set or alter expectations to
match a defective candidate. An independently justified source correction needs
explicit `refresh` reason and preserves the old snapshot for audit.

Report compared/required cases, failures and NOT_RUN separately. Source-runtime
parity excludes MODEL_DERIVED and INTENTIONAL_CHANGE; if there are no observed
source cases, it is UNVERIFIED. Passing this finite profile is local evidence,
not proof of exhaustive extraction, all stacks or production readiness.
