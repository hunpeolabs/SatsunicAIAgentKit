# Mendix completion pipeline

Mendix changes use the kit's existing governed verification pipeline, receipts,
review policy and completion gate. The agent must run the configured checks on
the current candidate before it can obtain verified completion. This candidate
implementation is not yet published.

## Required evidence

| Gate | Evidence |
| --- | --- |
| Model consistency | Installed matching validator succeeds on the bound saved model. |
| Business regression | Named scenarios execute assertions in a Mendix runtime; required cases pass. |
| Additional obligations | Required security, UI, data and integration checks declared by the project also pass. |
| Freshness | Task, policy, candidate and model revision match; later edits invalidate evidence. |
| Final review | Existing project review requirements remain enforced. |

A valid model does not establish correct behavior. An exit code, empty test suite,
skipped required case, JSON `PASSED` label without assertions, absent executable,
or stale result cannot satisfy the model-change completion gate. `fast` is partial;
`handoff` is required for completion. Release checks remain a separate obligation.

The gate detects changed `.mpr`/`.mxunit` files and authored companions such as
`mprcontents`, `javasource`, widgets and theme beside an app. It also hashes bound
model files independently of Git, so ignored model edits invalidate receipts.
Multiple affected apps need their own bound checks. Deleted/unavailable models
require resolving the binding before completion.

## Configure once, run on every candidate

1. Enable Mendix setup and resolve the matching validator/runtime prerequisites.
2. Keep the generated model check. Replace the explicit
   `configure-mendix-behavior-tests` setup placeholder with the app's real test
   adapter and meaningful scenario IDs. The kit does not invent business assertions.
3. Add relevant denied-access, UI, migration or integration scenarios. Pin the
   policy and its test sources through existing operator authority. Existing pinned
   policies are preserved; use the reviewed migration flow when changing them.
4. The agent runs the handoff pipeline and fixes failing cases, within the normal
   recovery budget. After any further change it needs fresh passing evidence.
5. The final decision checks that the full run finished, all required checks are
   current, and required review is verified. Missing environments remain blocked.

Internal agent commands, from the installed project:

```sh
node .ai/scripts/kit.mjs runtime check run --id TASK --tier handoff
node .ai/scripts/kit.mjs runtime task verify --id TASK
```

Normal users can say “fix this and verify the change” in their existing chat.
Task IDs and these commands are handled by the agent. The host Stop integration
uses the same decision. It depends on the host actually dispatching the configured
hooks; a skill cannot prevent arbitrary text from an unmanaged/unhooked agent.

## Policy contract

Use `.ai/verification.json`, not a second approval store. Example check definitions
(the behavior adapter must exist and execute the app's actual tests):

```json
{
  "schema_version": 1,
  "review_required": true,
  "protected_paths": ["quality"],
  "checks": [
    {
      "id": "mendix-model", "kind": "static", "required": true,
      "commit": true, "tier": "fast", "command": "node",
      "args": [".ai/scripts/check_mendix_model.mjs"], "parser": "mendix",
      "timeout_ms": 600000, "tool_version": "Pinned project Mendix toolchain",
      "mendix_contract": {
        "project": "App.mpr", "role": "model", "scenarios": ["model-consistency"]
      }
    },
    {
      "id": "mendix-behavior", "kind": "test", "required": true,
      "commit": false, "tier": "handoff", "command": "node",
      "args": ["quality/behavior.mjs"], "parser": "mendix",
      "timeout_ms": 600000, "tool_version": "Pinned project test adapter",
      "mendix_contract": {
        "project": "App.mpr", "role": "behavior",
        "scenarios": ["normal-total", "zero-quantity"]
      }
    }
  ]
}
```

Roles are `model`, `behavior`, `security`, `ui`, `data`, `integration`. Each check
is required and unconditional; it cannot be deferred to release or hidden behind
path triggers. Only model validation may run at the fast tier. Model and behavior
are the minimum; binary model changes cannot reliably infer all semantic/security
coverage. Review the scenarios for the actual requirement and affected roles.

The behavior adapter should invoke the real test runner, use a fresh report path,
parse actual cases/assertion counts and preserve failures. Run tools that generate
model/source files on an isolated copy: compare its model revision with the
runner-supplied revision before execution, and keep the candidate unchanged.
A test that mutates the candidate invalidates its own evidence. For mxcli, the real
qualification uses `test ... --local --db-type hsqldb --skip-app-startup
--require-assertions --junit <fresh-file>` on an isolated fixture. This is an example
test environment, not permission to use production data or provision a database
silently. Browser/UI cases need browser evidence; server tests cannot impersonate it.

## Result contract

The runner supplies `AAK_CANDIDATE_HASH`, `AAK_MENDIX_PROJECT`,
`AAK_MENDIX_MODEL_REVISION` and `AAK_MENDIX_ROLE` from the pinned check and current
model. The adapter returns a single JSON object on stdout; diagnostics go to stderr:

```json
{
  "schema_version": 1, "status": "PASSED",
  "candidate_hash": "value from AAK_CANDIDATE_HASH",
  "project": "App.mpr", "model_revision": "value from AAK_MENDIX_MODEL_REVISION",
  "role": "behavior",
  "environment": { "kind": "mendix-runtime", "version": "actual runtime version" },
  "cases": [
    { "id": "normal-total", "status": "PASSED", "assertions": 1 },
    { "id": "zero-quantity", "status": "PASSED", "assertions": 1 }
  ]
}
```

Required cases must be present, unique, passed and have positive assertion counts.
Any reported failing case blocks success. Model validation uses environment kind
`model-validator`; UI uses `browser` or `native-ui`; other behavior roles use
`mendix-runtime`, `browser` or `native-ui`. A fixture-only report is not live evidence.
The model-consistency case represents a validator check, not a business assertion.

This envelope binds observed execution; it cannot prove that a dishonest or badly
written adapter really tested the intended requirement. Pin/review adapter source,
assertions and test dependencies, keep trusted runtime/control files protected,
and perform mutation/negative tests where useful. The candidate cannot approve
its own policy migration or independent review.

## Compatibility and qualification

Non-Mendix tasks retain the existing pipeline and input digest when no Mendix
binding/contracts exist. Existing Mendix policies are not overwritten, but a model
change requires the stronger typed model/behavior contracts before verified
completion. Re-run after upgrading; old evidence is not grandfathered into a pass.
Production/native model writes stay disabled. No commit, merge or deployment is
performed by this gate.

`scripts/reference/mendix-quality.mjs` exercises a disposable real Linux Mendix
fixture: model passes while behavior fails, completion is refused, the fixture is
corrected, the same checks pass, and a subsequent edit invalidates completion.
Fixture preparation is not a production-write qualification or autonomous-LLM proof.
