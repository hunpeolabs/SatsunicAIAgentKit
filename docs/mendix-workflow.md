# Mendix workflow: focused context and verified intent

This opt-in extension keeps existing installation commands, schema-1 metadata,
read tool names, and preview/apply/recovery receipts compatible. Normal kit setup
and update do not acquire Mendix tools. Refresh an enabled extension explicitly
with `update --apply --mendix` after these changes are released. No release is
performed by this implementation.

Skill guidance: [Mendix skills and engineering rules](mendix-skills.md).

Completion gate: [Mendix quality pipeline](mendix-quality.md).

## Daily use

Ask in the existing Codex/Claude conversation: “Explain this microflow and find
its callers” or “Fix the total when quantity is zero.” There is no second chat,
new account, or required command workflow. The installed skill selects the tools.

- For one document, use `mendix_describe`; `maxChars` bounds the visible output.
- For a multi-document task, use `mendix_context` with the target's type and name.
  It returns target MDL, impact, related model candidates, focused guidance and
  explicit coverage gaps. `maxChars` bounds document content, not metadata tokens.
- `mendix_search` and `mendix_list` return total, offset, hasMore, nextOffset,
  revision and a resultRef. Optional fields project exact upstream JSON keys.
- Read more with `mendix_read_result` using resultRef, revision and nextOffset.
  References are process-local; they expire on model/toolchain/config changes,
  bridge restart or bounded cache eviction. No hidden persistent memory is added.
- On repeated describe/impact, ifResultRef suppresses content only when the exact
  previous result is still current. Use this only if the complete result is
  already available in the conversation or its retained evidence.
- `mendix_doctor` probes Java and reports validation/runtime/browser separately.
  checkModel=true runs the matching model validator. It does not download tools,
  start an app/database, disable browser security or silently retry a mutation.

Read caches are bounded to 8 MiB/128 entries. The bridge hashes the selected model
files before and after reads; successful read operations may reuse results only
for the same model, installation and tool identity. Validator results are never
cached. The upstream subprocess still has a 2 MiB output ceiling: large queries
must be narrowed; server-side pagination is not claimed where mxcli lacks it.

## Intended changes

Pass an optional contract to mendix_preview alongside the existing script and
host task/session context:

```json
{
  "allowedPaths": ["App.mpr", "mprcontents/aa/bb/actual-unit-id.mxunit"],
  "postconditions": [
    {
      "type": "microflow",
      "name": "Orders.CalculateTotal",
      "contains": ["return $Quantity * $Price;"],
      "excludes": ["return $Quantity + $Price;"]
    }
  ],
  "preserve": [{ "type": "page", "name": "Orders.Overview" }]
}
```

The path above is illustrative; derive exact paths from the real model, never
copy a fabricated UUID. There are no globs and this contract grants no authority.
Existing host permissions, task scopes, exact tool qualification and editor
checks still apply. The candidate is executed and validated on a copy. Unexpected
file changes, failed postconditions or changed protected descriptions prevent a
trusted receipt. The receipt binds the contract and results to candidate hashes.
Apply checks the same candidate and source revision again. Existing clients can
omit contract; the result explicitly says intent NOT_REQUESTED.

File scope preserves bytes outside allowed files. Text postconditions and
preservation checks only cover MDL-visible properties inside those files: they
cannot certify unknown BSON metadata, all properties of an allowed MPRv1 database,
or business behavior. Review the semantic diff and run the focused runtime/UI
regression. Never widen scope or weaken assertions just to pass.

## Errors and native Studio Pro

MCP errors retain isError=true and carry message, code, next and automaticRetry=false.
STALE_STATE requires fresh inspection; RECOVERY_REQUIRED uses the existing journal
and receipt; ENVIRONMENT calls for prerequisite repair; INTENT_MISMATCH needs a
revised candidate. Nothing retries an uncertain mutation automatically.

An explicit loopback HTTP /mcp endpoint can be supplied to doctor for a bounded
mxcli capability probe. REACHABLE_UNBOUND is not proof of the open project. There
is no port scan, remote endpoint, automatic backend switch or native write path.
The user currently has no native Studio Pro/Windows runner; those writes remain
disabled. Project binding, saved/live reconciliation and editor-supported recovery
need real-host qualification before native writing can be added safely.

## Evidence and benchmark

Run existing tests plus test/mendix-workflow.test.mjs and the ordinary npm check.
The packed smoke checks require the new runtime modules. The real Linux harness
uses a generated app, rejects a deliberately wrong postcondition, checks exact
scope and a preserved model, applies the candidate through actual authority,
then reruns the same failing behavior assertions. No shipping write manifest is
modified; this evidence qualifies that disposable scenario only.

A read benchmark is available at scripts/reference/mendix-context-benchmark.mjs:

```sh
node scripts/reference/mendix-context-benchmark.mjs \
  --fixture /absolute/disposable-fixture --cache /absolute/tool-cache \
  --name Administration.Account --type entity --output /tmp/context-report.json
```

It copies the fixture and uses the installed bridge. It checks full pagination,
exact output reconstruction, stale-read rejection, cold/warm subprocess counts,
latency and returned character counts. chars/4 is a labeled estimate, not a billed
token measurement. A small model can be cheaper to read directly than through a
context bundle. Compare multiple task sizes and repeated runs; do not infer a
universal saving from a single example. An autonomous LLM benchmark with matched
model/settings, real token usage and task success remains a separate evidence tier.
