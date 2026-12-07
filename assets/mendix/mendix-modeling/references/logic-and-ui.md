# Logic, pages and external effects

For microflows, trace parameters, return type/variable, branches and caller
expectations. Check empty objects/lists, zero values and the relevant error path.
Inspect commits, event handlers and error-handling choices together; catching an
exception does not establish that earlier work was rolled back. Preserve the
existing transaction intent and test it on the affected path.

Nanoflows execute client-side logic and can cross server/offline boundaries.
Do not assume microflow transaction or error-object behavior transfers to them.
Check local state, synchronization and what the user sees after a server failure.

For pages, inspect layout/snippets, data source and parameter bindings,
navigation and role access. Verify empty/loading/error states, validation,
cancel/save and repeated submission where relevant. Test the affected viewport
and keyboard interaction in a browser if available; a valid page model is not
rendering evidence. Follow existing visual conventions rather than redesigning
unrelated screens.

For REST/service calls, inspect the current mapping, authentication source,
timeout and failure handling. Use test credentials and sanitized fixtures. Retry
only when the operation's effect and idempotency are understood; a timeout may
occur after the remote side accepted a mutation. Do not put secrets in model
constants, generated MDL, logs or evidence. Do not change external services as
part of an unrequested local fix.

For Java/JavaScript actions or widgets, identify the authored source and its
configured build/test commands. Preserve generated scaffolding and supported
user-code boundaries. Check the model-facing signature and its consumers as well
as language compilation; neither proves the other.

Official references, checked 2026-12-05; use the matching version's behavior:
- [Microflow error handling](https://docs.mendix.com/refguide/error-handling-in-microflows/)
- [Microflows and nanoflows, Mendix 10](https://docs.mendix.com/refguide10/microflows-and-nanoflows/)
- [Nanoflow errors, Mendix 10](https://docs.mendix.com/refguide10/error-handling-in-nanoflows/)
