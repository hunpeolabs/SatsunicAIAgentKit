# Logging and Error Handling Rules

Apply when implementing or reviewing runtime code across all supported agents,
languages and platforms. Use `.ai/skills-src/logging-and-error-handling/SKILL.md`
for workflow and situation-specific decisions. This complements engineering and
observability rules; it does not require logs in every function.

- Reuse the project's logger, error contracts and framework handlers. Every
  changed fallible boundary needs an explicit failure outcome and recovery owner.
- Distinguish expected rejection, transient failure, cancellation, partial/unknown
  outcome and unexpected defect. Do not turn failure into empty data or success.
- Catch to recover, translate, clean up or terminate correctly; otherwise propagate.
  Preserve the internal cause. Never leave an unexplained empty catch or blanket
  catch-and-continue; use language-native typed errors/results where appropriate.
- Log terminal failures once at the responsible boundary. Keep retries and recovery
  events distinct; choose severity by impact and avoid stacks for normal control flow.
- Prefer structured, bounded, allowlisted event fields and safe correlation IDs.
  Redact nested causes/messages/stacks too; never dump request/response objects,
  secrets, credentials, session tokens or sensitive personal/business data.
- Encode untrusted log fields safely against newline/control-character injection.
  Public messages expose safe codes and recovery guidance, not internal diagnostics.
- Retry only transient, replay-safe operations within attempt and elapsed-time
  limits; respect cancellation and existing SDK retry policies. Reconcile ambiguous
  write outcomes. Never retry authorization, validation or programming errors blindly.
- Clean up resources and transactions on success, failure and cancellation without
  masking the primary error. Await/observe async failures; retain honest partial results.
- Keep diagnostics bounded in volume, cost and storage. Sink failures must not
  recurse or hide the original failure. Preserve explicit required-audit guarantees.
- Verify relevant failure/recovery behavior, privacy and retry/cleanup invariants;
  report actual checks and gaps. Do not infer runtime enforcement from these rules.
