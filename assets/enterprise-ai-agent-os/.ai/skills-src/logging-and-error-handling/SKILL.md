---
name: logging-and-error-handling
description: Implement or review application logging, exception handling, and failure recovery when changing runtime code, I/O boundaries, APIs, workers, or UI actions. Compose with implement-feature, fix-bug, and code-review; does not govern the agent's conversation or replace broader observability review.
---

# Logging and Error Handling

Make changed operations diagnosable and give each relevant failure an explicit
outcome. Use the project's language idioms, logger, error types, middleware and
telemetry before adding helpers or dependencies. This skill is shared by all kit
adapters; no host-specific SDK or command is required.

Read `.ai/rules/logging-and-error-handling.md` and the applicable rows of
[the situation guide](references/situations.md). Preserve existing public error
contracts. Review-only requests stay read-only.

## Before writing code

Trace the changed operation from caller through external dependencies to its
response or durable result. Identify:

- Expected invalid input, domain rejection, conflict, and permission failures.
- Dependency failures, timeout, cancellation, and ambiguous write outcomes.
- Unexpected defects, partial completion, and resources requiring cleanup.
- Which boundary owns recovery, the final diagnostic, and the user-facing result.

For a small change, keep these decisions in a concise implementation/check note.
Use only relevant situations; a pure calculation or copy edit need not gain logs
or exception wrappers. Do not add a logging framework just to satisfy this skill.

## Implement the boundary

Catch only where code can recover, translate to a stable contract, clean up, or
terminate the operation correctly. Else propagate using native error mechanisms
(exceptions, typed results, error returns). Preserve causes internally without
returning raw dependency errors or stack traces to users.

Write the terminal failure diagnostic once at its owning boundary. If an outer
handler already logs it, inner layers add safe context and propagate. Separate
retry attempts from terminal failures and label recovery or partial outcomes
honestly. Follow existing event names and levels; the situation guide supplies
defaults, not a replacement severity policy.

Use structured allowlisted fields: stable event name, operation, outcome, error
code/type and a safe correlation ID; add duration, dependency, attempt and limit
when useful. Use existing timestamp/severity/component metadata. An opaque
request ID is not a session token. Avoid raw bodies, headers, URLs with queries,
SQL parameters and arbitrary exception serialization. Sanitize even error
messages, causes and stacks before sending them to an approved diagnostic sink.

Retries require a transient condition, replay safety, bounded attempts and an
overall deadline. Account for retries already performed by SDKs. Follow the
dependency's retry contract; use capped backoff with jitter and bounded
Retry-After handling. Cancellation ends retries. A timeout after a write does
not prove that write failed; reconcile or use a supported idempotency contract.

## Verify and hand off

Use the project's existing tests and a captured logger/fake dependency where
appropriate. Check observable outcomes, not the spelling of prose:

- Success remains correct; failure cannot be mistaken for empty/success data.
- The relevant failure produces the intended response, state or nonzero exit.
- Recovery and cleanup preserve data and the original failure cause.
- Transient retries stop; permanent failures/cancellation do not retry; replay
  does not duplicate effects where retry is supported.
- A synthetic secret and newline-bearing input do not leak or forge log entries;
  check nested error fields as well as public responses.
- A diagnostic sink failure does not recursively log, hide the original error
  or exhaust resources. Required audit persistence follows its explicit policy.

Select checks proportional to the changed behavior. Report which situations were
tested, actual results, the log owner and any unverified recovery path. Guidance
and asset validation alone do not prove application runtime behavior.
