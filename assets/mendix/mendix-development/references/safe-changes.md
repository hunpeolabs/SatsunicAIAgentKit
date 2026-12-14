# Safe model changes

Confirm the same project and revision for inspection, preview, and application.
The file backend requires Studio Pro to be closed and no competing writer. If
editor state cannot be established, keep investigation read-only. A live Studio
Pro connection must prove the same project and supported tools; do not switch to
file writes after a failed live operation.

Prepare a small MDL script. Preserve existing access rules, transaction boundaries,
error handling, and local naming. Use the bridge to check and execute it on a copy.
Inspect the preview and semantic changes before applying the returned receipt.
The receipt is tied to the task/session, project revision, script, and toolchain.
A stale receipt needs a new preview, not a force flag.

Keep the user's uncommitted changes. Recovery must never overwrite later edits.
MPRv2 includes mprcontents; protecting only the .mpr file is insufficient. Java
and JavaScript actions, resources, and widgets can also belong to the change.

Do not import Marketplace packages, convert the model, migrate runtime data,
start public tunnels, or change deployment settings as part of an ordinary fix.
Those operations need their own user intent and verification.

## Intent contract

For new work, pass `contract` to `mendix_preview`: exact repository-relative
`allowedPaths`, nonempty `postconditions` with model `type`, `name`, `contains`
and/or `excludes` text, and optional `preserve` model descriptions. Determine the
smallest paths from the actual project, not guessed UUIDs. A path list is not
permission: the existing task scope and host session still govern application.
The candidate must pass file scope, postconditions and preserved-description
checks before a trusted receipt is created. Apply verifies that identical candidate.
Legacy callers without a contract remain accepted but report NOT_REQUESTED.

These assertions cover MDL-visible model text. They do not certify hidden metadata
inside an allowed .mpr/.mxunit or runtime behavior. For MPRv1 especially, one allowed
.mpr contains many documents: review the semantic diff and relevant regressions.
Do not widen paths or weaken assertions merely to get a passing preview.
