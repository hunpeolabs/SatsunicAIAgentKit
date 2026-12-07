# Mendix migration: workflow and no-kit control

Both targets were authored and repaired by actual coding agents. The scoring
harness sends requests to the running apps; it does not generate either target
or simulate a model response. Unit/guard assertion counts are not used as agent
migration-success measurements.

This is a descriptive comparison of two independently built replacements for
one public educational Mendix application. It does not establish that the kit
improves model quality, speed, cost or the probability of successful migration.
The ordinary agent control is allowed to succeed.

Both agents received the same pinned Packt Video Mendix 8 app with eight labeled
unused artifacts, standalone model-reading tools, and the requested Next.js,
FastAPI and PostgreSQL stack. Each started without the evaluator's expected
answers or the other target. The control was explicitly barred from the kit,
its helpers, prior targets, evaluator and source-runtime observations. No token
or billing telemetry was available. The app is multi-feature and educational;
it is not an enterprise-scale or production-data benchmark.

## What is measured

The frozen manifest contains **74 scenarios across 10 feature groups**: source
business behavior, browser recovery, database/transaction behavior, build,
security applicable to a source with security Off, and independence from the
Mendix runtime. Missing checks remain in the denominator. A passed scenario is
one scored outcome, not one assertion or one entity. Separate review covers
20 component decisions: 8 retained behaviors and 12 exclusions.

The kit's initial snapshot had 68 passes, 5 failures and 1 scenario not run.
The no-kit initial snapshot had 72 passes and 2 failures. Independent assessment
observed the original source runtime separately; 62 of 63 source criteria match.
The malformed-provider failure contract is an intentional target improvement,
so 74/74 target acceptance does not mean exact source parity.

The line chart counts fully passing feature groups, not individual assertions.
It shows only the two measured checkpoints: the frozen first runnable
candidate and the assessed candidate after repair. Connecting them does not
imply intermediate measurements, elapsed time or equal repair budgets.

## Recorded outcomes

| Measure | With mendix-migrate: initial → repaired | Without kit: initial → repaired |
| --- | --- | --- |
| Scenarios passed | 68/74 → 74/74 | 72/74 → 74/74 |
| Whole feature groups passed | 6/10 → 10/10 | 8/10 → 10/10 |
| Failed / actually executed | 5/73 (6.85%) → 0/74 | 2/74 (2.70%) → 0/74 |
| Not run | 1 → 0 | 0 → 0 |
| Final required behaviors retained | 8/8 reviewed decisions | 8/8 reviewed decisions |
| Final exclusions correctly omitted | 12/12 reviewed decisions | 12/12 reviewed decisions |

Final passes describe these checks, not the absence of other defects. The final
control also passed nine parent probes outside the score: eight literal-search
cases and a forced phone-draft transaction rollback. An earlier additional
literal-search failure, its repair, the original snapshots and the unchanged
score denominator are retained. The kit's separate case-bound app qualification
covers its documented additional behaviors; assertion totals are not directly
comparable with these nine probes.

## Fair transport adaptation

The same business inputs and criteria are applied through each target's public
contract. The control uses `/movies/import`, JSON `filters`, `q`, nested error
fields and route links; the kit target uses different transport names. Control
adapters map these without changing application logic. Decimal trailing zeros,
equivalent timestamp offsets, localized date presentation and a structured 409
transaction error versus 503 are not migration defects. Raw setup failures and
pre-normalization evaluator attempts remain in the evidence.

The two confirmed control gaps were preserving source duplicate semantics
within one MovieDB response batch and rounding all Fee form decimal inputs to
two places while preserving eight-place API/database storage. A new-member
phone-draft gap and literal SQL-pattern search were reviewed and repaired
separately, outside the unchanged 74-scenario score.
Both agents receive concrete source-derived failure feedback for repairs.

The kit's initial failures were a calendar-date offset in the movie API and
movie/rental forms, an unhandled malformed provider payload, and Fee form decimal
rounding. One source-independence check was not run. These are observed gaps in
the first candidate and its verification; this experiment cannot identify whether
the kit, model variability or other run conditions caused the difference.

## Limits and interpretation

The runs occurred sequentially, used different dependency versions, and received
different repair histories. The kit target was built with an earlier migration
workflow and subsequently requalified with the upgraded 2.3.0 installed engine;
that requalification is not another independent generation. Initial kit
source-independence was not observed by its evaluator and remains NOT_RUN.
The control's initial independence was observed. Neither timing nor the number
of fixes is a controlled treatment-effect estimate.

The control initially scored higher. The evidence supports a finite successful
reconstruction and the value of checking, retaining failures and repairing them;
it does not support a general superiority claim. The kit's product contribution
is its installed source access, durable contract, conservative exclusions,
case-bound verification and stale/missing-evidence gates. Ordinary agents can
also implement and repair an application when given a sufficiently thorough
external harness.

See [real-app qualification](mendix-complex-migration-qualification.md),
[metric definitions](mendix-migration-benchmark.md), and
[retained control evidence](evidence/mendix-comparison/2026-12-06/README.md).
The benchmark uses a local HTTP provider fixture, not a live MovieDB account.
Production-data migration, native-host governed completion and production
cutover remain unqualified.

One evaluator rerun accidentally reused the initial independence JSON path.
The original execution stdout remained intact and supports the initial result;
the corrected attempt references that retained log. The old reference-bearing
attempt and an artifact-recovery note remain available. This was an evidence
path error, not an application defect or a new successful initial execution.
