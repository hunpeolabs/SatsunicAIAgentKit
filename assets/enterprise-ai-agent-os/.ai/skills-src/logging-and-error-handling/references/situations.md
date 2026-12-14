# Situation guide

Use existing application contracts first. Levels below are defaults based on
outcome and operational significance, not HTTP status alone. Public errors use
stable codes and safe, useful messages; internal causes stay in protected diagnostics.

| Situation | Handling and recovery | Diagnostic default | Meaningful verification |
| --- | --- | --- | --- |
| Input validation or expected domain rejection | Return field/domain errors; no exception wrapper or retry needed for ordinary control flow. | No routine error stack; debug/info or aggregate metrics if useful. Security-significant invalid input follows the audit policy. | Invalid input produces no side effect; caller can correct it. |
| Unauthenticated or forbidden action | Enforce the existing auth boundary; reveal no protected resource details. Never fall back to privileged access. | Existing security/audit event with safe subject reference; no credentials. | Denied calls cannot mutate/read protected data; no retry loop. |
| Expected missing object or duplicate/conflict | Preserve not-found/conflict semantics. Use version checks, uniqueness or deduplication as designed. | Info/debug for expected outcomes; warn only if actionable or anomalous. | Missing/duplicate/stale requests preserve invariants and return the existing contract. |
| Dependency outage, throttling or network timeout | Bound connection and operation time. Retry only classified transient failures with replay safety; stop at the overall deadline. | Bounded retry diagnostics, then one terminal warn/error according to impact; include dependency, attempt and elapsed time. | Permanent failures stop immediately; transient recovery and exhaustion both work. |
| Write timed out; outcome unknown | Reconcile by operation/idempotency key before replay. Surface pending/unknown when needed; do not report confirmed failure or success prematurely. | Outcome unknown, safe operation reference and reconciliation result. | Simulate remote commit followed by connection loss; no duplicate mutation. |
| Transaction failure, deadlock or optimistic concurrency | Roll back and release resources. Retry the complete transaction only when its contract permits; exclude nontransactional side effects from replay. | Final failure at transaction owner; safe code and operation, no raw SQL values. | Rollback leaves no partial state; retry does not duplicate external effects. |
| Queue/job or partial batch failure | Distinguish retryable items from poison messages; use existing retry/dead-letter limits. Acknowledge only after the required durable outcome. Report item failures without claiming whole-batch success. | Job/message reference, attempt and bounded aggregate counts; separate final failure from individual attempts. | Redelivery is safe; retry exhaustion and partial outcomes are observable. |
| Cancellation or shutdown | Propagate cancellation/interruption, stop retrying and release resources. A caller abandoning a request does not undo a committed write. | Usually debug/info, not an unexpected-error stack. | No new attempts after cancellation; cleanup runs and committed effects remain accurately reported. |
| File, stream, lock or resource failure | Use native scoped cleanup/finally/defer; distinguish missing, denied and exhausted resources. Preserve the primary error if cleanup also fails. | Safe operation/resource category and code; omit sensitive paths/content. | Failure and cleanup failure release owned resources without masking the first error. |
| UI action or background async task | Observe rejected promises/tasks at the owning boundary. Preserve form state, clear pending state and provide a safe recovery action. Do not claim save failure merely because refresh after a successful save failed. | Redacted client event where supported; correlate server failures without emitting duplicate server stacks. | Pending, success, failure, cancel and safe retry states; duplicate submit protection. |
| Missing required configuration or unexpected invariant/defect | Fail startup or the affected operation clearly. Map to a safe public error; use the runtime's fatal/restart policy when process integrity is compromised. | Error; fatal only when the process cannot continue safely. Protected diagnostic details, never config secrets. | Nonzero CLI/startup exit or correct error response; no success-shaped fallback. |
| Optional cache or diagnostic sink unavailable | Degrade only where the contract permits. Bound buffers/fallback output; avoid recursive logging. Mandatory audit persistence must follow its documented fail-open/fail-closed policy. | Bounded fallback signal/metric through an independent channel if available. | Sink/cache failure cannot silently change required business or audit guarantees. |

## Log levels and volume

- Debug/trace: opt-in diagnostic detail; never a bypass for redaction.
- Info: meaningful lifecycle/business outcome or recovery, not every function call.
- Warn: actionable degradation or a condition operators may need to investigate.
- Error: operation failed unexpectedly or cannot satisfy its contract.
- Fatal/critical: process cannot safely continue, where the logger supports it.

Do not emit a stack at every layer or for every failed retry. Keep event names
stable, fields bounded, and high-frequency diagnostics sampled/aggregated under
the existing policy. Required audit events must not be silently sampled away.
Catch-all handlers belong at framework/process/task boundaries, not around every
statement. A documented optional fallback is recovery, not silent swallowing.

## References

Consult these primary references when a changed boundary needs more detail:

- [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html): sensitive fields, log injection, sink failures.
- [OWASP Error Handling Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html): safe public errors and internal diagnostics.
- [AWS Builders' Library: Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/): deadlines, retry amplification and ambiguous side effects.
