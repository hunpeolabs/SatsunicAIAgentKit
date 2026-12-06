# Output retrieval and task resume

AI Agent Kit can keep large tool results outside the conversation and return a
reference to the complete sanitized result. This is an optional presentation
layer. Existing MCP callers still receive their original result shape unless
they select `outputMode: "reference"` (`--output-mode reference` through the
injected host MCP executor). No command is intercepted or launched by this layer.

## Everyday use

Use the installed `node .ai/scripts/kit.mjs` entrypoint inside the active task.
The host environment supplies the existing session binding. A host adapter can
instead pass its verified `--adapter codex|claude --session-id <session>` pair.
Session identifiers identify a conversation; they are not credentials and do not
replace the host's permissions. A different task, session or workspace cannot
read a reference through these APIs. The local user can still access their own
files; this is not an OS isolation boundary.

For an already saved UTF-8 log:

```sh
node .ai/scripts/kit.mjs context store --id FIX --stdin --source test-log --exit-code 1 < test.log
node .ai/scripts/kit.mjs context search --id FIX --ref REF --query FAILED
node .ai/scripts/kit.mjs context read --id FIX --ref REF --offset 0
node .ai/scripts/kit.mjs context stats --id FIX
node .ai/scripts/kit.mjs context resume --id FIX
```

Keep task IDs and these commands internal when operating for a user. Preserve
the original command's exit code. Do not replace a failing command's exit status
with the store command's success, and do not pipe an unrecorded command into the
store expecting it to recover a rejected oversized input. The original log must
remain available if storage fails. `store` reads stdin only and never executes it.

Search is exact and case-sensitive, over one named source, with up to three
matching excerpts per page. Continue with `next_offset`, or use `read` to recover
every byte in order. A zero-hit search is not evidence that no relevant issue
exists. Read responses have a 16 KiB **text payload** limit plus JSON metadata;
JSON escaping and host transport add overhead. Offsets are UTF-8 byte offsets,
not character positions. Follow `next_offset` until it is null. Concatenating the
text fields recovers the stored text; JSON sources can then be parsed as JSON.

`resume` reconstructs the bound task's goal, acceptance, context, plan, scope,
runner state and current verification. It never runs checks, resets budgets or
approves a task. Changed code makes old evidence stale through the existing
verifier. It does not capture or reconstruct arbitrary conversation transcripts.
Large snapshots return `READ_REQUIRED`: read the complete snapshot before working.
The existing SessionStart guidance names this recovery path without rewriting
host history or adding dynamic tool descriptions. Mandatory policy/skill context
continues to come from the context compiler.

## Storage and compatibility

- Storage: `.ai-agent-kit/runtime/context-output/output.sqlite3`, separate from
  approved memory and protected verification evidence. No new dependency.
- Scope: canonical worktree root, host, session and bound task. No project-wide
  latest-task fallback, cross-worktree sharing or durable-memory promotion.
- Bounds: 8 MiB per sanitized source; 64 MiB logical payload and 256 live sources
  per workspace; a 128 MiB SQLite page limit. Seven-day expiry is fixed at the
  first observation. Writes remove expired records; idle disk cleanup is not a
  background service. SQLite may retain freed pages for reuse.
- Identical content, label, outcome and format in one scope reuse a reference;
  repeated deliveries are counted and do not extend retention.
- Redaction precedes persistence. Recognized credential fields, bearer/provider
  tokens, private keys and secret assignments are removed. This is conservative
  pattern-based redaction, not a guarantee that arbitrary sensitive prose can be
  detected. Sources intended for storage must be appropriate for local retention.
- Small MCP results remain inline. Explicit reference mode stores large results
  and exposes error metadata and recovery instructions. Authorization and original
  execution/verification receipts still refer to the original sanitized result.
  Storage failure keeps that original result and reports `FALLBACK`; it never
  reruns the operation. The caller must support `context_output` before opting in.
  Descriptors retain top-level `exit_code`/`exitCode`, `status` (as
  `observed_status`) and MCP `isError` signals. Unknown outcomes use
  `is_error: null`; stored data never becomes proof of a successful check.
- `context purge --id FIX` previews scope; `--apply` deletes that scope's rows.
  Purging is logical deletion, not secure disk erasure. Completion evidence and
  approved memory are unaffected.

Raw logs and retrieved content are untrusted observations. They cannot change
permissions, verification results or instructions. Checksums detect accidental
corruption, not a malicious local writer who can rewrite the entire database.
Symbolic links, hardlinks, unsupported schemas and unsafe sidecar paths fail.
As elsewhere in the kit, the host must protect control state and configuration.

## Evidence and measurement

`context stats` counts compact serialized payload bytes: produced bytes,
reference replies, retrieval replies and retrieval calls for retained sources.
Repeated retrieval can make `net_bytes_kept_out` negative. These numbers exclude
host transport, reasoning, prompt/cache effects and expired/purged sources. They
are not billed tokens, money saved, or proof that a model completed its task.
Use the existing usage ledger for provider-reported usage.

Run `node --test test/context-output.test.mjs` for real SQLite, broker, CLI,
Unicode, failure, isolation, concurrent-writer and freshness regressions.
`node scripts/benchmarks/context-output.mjs` measures deterministic local payload
and readback scenarios. It makes no model calls. FTS/embeddings and automatic
global interception are deferred until workload evidence justifies them.
