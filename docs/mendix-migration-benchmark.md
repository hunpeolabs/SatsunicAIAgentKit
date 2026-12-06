# Measuring a Mendix rebuild

Freeze the source identity, selected stack, feature/scenario inventory and cleanup
ground truth before inspecting target results. Preserve the first runnable
candidate, failed checks and each repair round. A public educational app and a
synthetically dirty variant are different evidence classes; identify both.

The source-only accounting tool is
`scripts/reference/mendix-migration-metrics.mjs`. It calculates descriptive rates
from retained runner output; it does not generate an application, authenticate
test producers or grant release approval. It is not an installed CLI command.

```
node scripts/reference/mendix-migration-metrics.mjs \
  manifest.json attempt.json /absolute/evidence-root metrics.json
```

Manifest schema 1 has `scope`, `features` (`id`), `scenarios` (`id`, `feature`,
`kind`: `SOURCE_PARITY` or `TARGET_REQUIREMENT`) and `components` (`id`,
`expected`: `KEEP`, `DROP` or `UNKNOWN`). Use stable business scenarios rather
than assertion counts. A feature with several required scenarios passes only
when every scenario passes. Do not remove unsupported or blocked scenarios
from the original denominator after seeing results. Version an intentional
scope change separately and retain the original report.

Attempt schema 1 has `id`, `manifestSha256` (SHA-256 of exact manifest bytes),
`baseline` and `target` scenario results, and component `decisions`. A result has
`id`, `status` (`PASSED`, `FAILED`, `BLOCKED`, `NOT_RUN`) and `evidence`:
`{"file":"relative/log.json","sha256":"64 lower-case hex characters"}`.
A component decision has `id`, `actual` (`KEEP`, `DROP`, `UNKNOWN`) and the same
evidence reference. Evidence must exist under the explicit artifact root and
match its digest. Missing scenario results become `NOT_RUN`; they do not pass.
Retain source, candidate, package and runner identities beside each attempt.

Report these separately:

| Measure | Numerator / denominator |
| --- | --- |
| Feature completion | Features with every scenario passing / frozen features |
| Scenario pass | Passed target scenarios / frozen scenarios |
| Execution coverage | Passed + failed target scenarios / frozen scenarios |
| Observed failure rate | Failed / executed target scenarios |
| Unresolved scenario rate | All non-passing / frozen scenarios |
| Source baseline coverage | Observed passing source parity checks / frozen parity checks |
| Observed parity | Checks passing on source and target / frozen parity checks |
| Exclusion precision | Correct removals / all proposed removals |
| Exclusion recall | Correct removals / known removable components |
| Required preservation | Required components kept / known required components |

Zero executed tests yields an unknown failure rate, not 0%. Removal of a
required component or one whose safety is unknown prevents target acceptance,
even if all target tests pass. Preserve event/startup/navigation/integration
entrypoints when classifying reachability. An absent ordinary caller is not
sufficient evidence of dead code. A DTO replacing a nonpersistent entity can
retain its business responsibility without copying a Mendix table or class.

For bug hunting, log trigger, expected source behavior or explicit target
requirement, initial observed behavior, severity, affected capability, fix,
and fresh retest artifact. Keep test/adaptor errors distinct from application
defects. Measure each repair round against the same frozen manifest and record
added regression probes separately. Report assertion totals as test detail, not
as extra migrated features. Provider stubs prove local contracts; a missing
provider credential cannot be converted into live-provider success.

These rates describe a particular source, stack, sample and attempt. One app,
or repeated runs of one target, cannot estimate success across all Mendix apps.
Target acceptance, observed source parity, governed host completion and release
qualification are separate claims. Passing one does not imply the others.
