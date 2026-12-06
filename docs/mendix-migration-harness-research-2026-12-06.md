# Mendix migration harness: research and executable qualification

Research date: December 6, 2026. This document separates documented Mendix
behavior, current kit capabilities, proposed engineering changes and measured
outcomes. It does not introduce another orchestrator or a marketing benchmark.

The useful upgrade is to turn source semantics into executable cases and small,
reproducible repair tasks. More dependencies or more passing assertions alone
do not demonstrate better migration.

## Evidence boundary

The existing public Video application comparison is a descriptive result from
two actual coding agents: the kit candidate initially passed 68/74 scenarios,
the control 72/74, and both passed 74/74 after different repair histories.
The source runtime matched 62/63 source criteria; one target failure contract
was an intentional improvement. Its enabled security was Off. These results
neither establish kit superiority nor qualify production authorization, jobs,
data cutover or every target stack.

The original kit target was generated with an earlier workflow and subsequently
requalified using the 2.3.0 engine. Requalifying the same application is not a
fresh generation and cannot measure the effect of this upgrade. See the
[comparison and retained limits](mendix-migration-comparison.md).

| Qualification | Status in this research document | Permitted interpretation |
| --- | --- | --- |
| Historical public-app generations and repair | Previously recorded; see linked evidence | Finite app reconstruction and observed defects |
| Existing target requalified with 2.3.0 | Previously recorded | Current checks accept those retained application bytes |
| Fresh generation using the semantic candidate | One actual writer pilot; TIMED_OUT, frozen app 20/20 finite checks | Executed reconstruction and external assessment; no superiority result |
| Matched eight-run experiment below | **NOT_RUN** | Protocol only; no invented outcome or model usage |

New implementation and test results must be attached separately by their
executor. Researching or reviewing source does not mark those checks passed.

## Implemented upgrade

The candidate now has a dependency-free semantic planner and structured outcome
comparator in `src/mendix-migrate/semantics.mjs`. New migration tasks require a
cited profile across eleven domains before design and a complete expected-value
baseline before implemented checkpoints. Cases map to retained source owners,
known features and check categories. Unknown applicability blocks readiness;
cited omissions are explicit and do not enter passing counts.

Expected values freeze at the first implemented checkpoint. Full plans and
baselines remain in content-addressed local snapshots; explicit rebaseline keeps
the previous snapshot and review reason. Snapshot deletion/tampering, source or
target drift invalidate current evidence. A reproduced oversized combined task
could previously be written above its own reader's 8 MiB limit; writes now fail
before replacing existing state so it remains resumable.

Verification compares actual JSON itself using EXACT, decimal-string or
explicit-offset/nanosecond timestamp semantics. Incorrect values fail the
corresponding check and produce bounded redacted counterexamples; missing cases
remain NOT_RUN. The installed skill explains owner tracing, focused repair and
full frozen re-verification. These mechanisms help agent execution without
authenticating writer-controlled observations or claiming complete extraction.

The metric helper fix is implemented and covered by regression tests. The new
`scripts/benchmarks/mendix-migration-worker.mjs` runs a bounded fresh Codex writer
from source-only inputs, retains raw JSONL/stderr, requested versus reported model
identity, actual reported usage, timeout/failure states, and source/kit/target
hashes. Its completion is always **NOT_GRADED** until an external grader runs.
Synthetic worker tests qualify this telemetry wrapper, not migration success.

## Executed app qualification

The [retained evidence](evidence/mendix-semantic-qualification/2026-12-06/README.md)
records **16/16 selected cases passed** on an actual retained Next.js/FastAPI/
PostgreSQL/Chrome application. A real second-write database failure left no
partial member or phone rows; removing the failpoint and retrying succeeded.
The same frozen expected baseline detected **two historical default defects**
against the actual initial backend; fourteen other initial cases remain NOT_RUN.
This is known-defect detection, not new bug discovery or held-out effectiveness.

Only two expected values are exact historical source-runtime observations; they
matched. Fourteen are MODEL_DERIVED. The source runtime was not rerun. Whole-app
extraction coverage intentionally remains UNKNOWN, so the semantic report stays
NOT_READY despite the selected checks passing. All six harness attempts remain
available, including environment and grader failures; correcting those did not
change the expected values or denominator. This evidence demonstrates executable
comparison and failure diagnosis without upgrading it to fresh generation,
production authorization, all-stack support or release readiness.

The separate [fresh actual-agent pilot](evidence/mendix-live-pilot/2026-12-06/README.md)
used the earlier semantic candidate, a fresh Video source/empty target, and a
12-minute `gpt-6-astra`/high request. It ended TIMED_OUT with unknown final usage;
its unchanged frozen app passed all twenty finite external cases after documented
grader locator corrections. No application repair or hidden-test feedback was
given. This demonstrates a bounded source-only reconstruction, not completion of
the entire migration or improvement over a matched control. The eight-run
comparative protocol remains NOT_RUN.

## Confirmed metric defect and interpretation fixes

The metric helper accepted both a parsed `manifest` and frozen `manifestBytes`.
It checked the attempt digest against the bytes, but computed scenario and
cleanup denominators from the separate object. Changing that object after the
freeze could shrink the scored scenario set or alter component ground truth
while the reported digest still named the original bytes. In the reproduced
case, one passing result scored 1/2 and acceptance was false. Removing the
second scenario only from the object changed the old result to 1/1 and
acceptance true without changing the frozen digest. This is a helper integrity
defect, not an observed application migration defect. The CLI historically
parsed both inputs from the same bytes; no historical result has been shown
wrong by this reproduction.

The fix must parse the exact frozen bytes, reject disagreement with a supplied
object, and derive denominators and cleanup labels from that same input. A
regression should change both the scenario list and a keep/drop label after
freezing, require rejection, then confirm unchanged content still works. The
regression's execution status belongs in the implementation test report. The
implementing agent reported 10/10 metric tests passing and unchanged values for
21 legacy fields across four retained attempts; this research did not execute
those tests independently.

Two other distinctions must remain visible in metric output:

- A source criterion that executes and fails still contributes to source
  execution coverage. Criterion match is a separate numerator.
- Source-PASS plus target-PASS is agreement with a shared criterion, not a
  structured source/target output comparison. Keep legacy fields readable,
  label their basis, and use actual compared observations for new parity claims.
- Passing all target scenarios while retaining known unnecessary artifacts does
  not pass cleanup. Report target acceptance, cleanup and their conjunction
  separately; none alone proves source equivalence or production readiness.

Missing, blocked and not-run cases stay in frozen required denominators.
Assertions, scenarios, whole features and component decisions are different
units and must not be substituted for one another.

## Strengths, gaps and action

Current source was inspected under `src/mendix-migrate/` and the installed skill
references. It already has source reads, durable state, conservative planning
graphs, keep/drop decisions, obligation cases, source/target drift checks and
six verification categories. The following actions extend those capabilities.
Mendix behavior in the evidence column is documented; actions are engineering
recommendations, not claims that the source SDK performs migration.

| Area | Existing strength / remaining gap | Recommended action and primary evidence |
| --- | --- | --- |
| Model coverage | Typed local reads and official SDK fallback; graph completeness is still agent-declared | Retain loaded/unsupported/omitted/failed units and properties. SDK unit interfaces omit private details; load full relevant units before claiming validation/hook coverage. [Metamodel](https://docs.mendix.com/apidocs-mxsdk/mxsdk/mendix-metamodel/) |
| Decimal and widgets | Precision risks documented; generic cases miss edited versus untouched fields | Extract model precision, app rounding, widget formatting and submit events separately. Probe positive/negative half ties, adjacent-field blur and untouched precise values; compare UI, API and storage. [Rounding](https://docs.mendix.com/refguide/mathematical-function-calls/), [Text Box](https://docs.mendix.com/refguide/text-box/) |
| Dates and time | Calendar/UTC risks documented; version and localization need explicit cases | Record `Localize`, user zone, expression variants and scheduler generation. Test midnight offsets, DST and reopen/edit flows. Legacy interval schedules differ from queue-based schedules. [Date handling](https://docs.mendix.com/refguide/date-and-time-handling/), [DateTime FAQ](https://docs.mendix.com/refguide/datetime-handling-faq/) |
| Transactions and hooks | Verification asks for rollback/retry; generic atomicity can contradict the source | Extract activity error mode, hook event/moment and `withEvents`. A Mendix object commit is not SQL COMMIT; inject failure after an intermediate write and compare final storage and effects for the actual source error mode. [Commit](https://docs.mendix.com/refguide/committing-objects/), [Error modes](https://docs.mendix.com/refguide/error-handling-in-microflows/) |
| Authorization | Direct API category exists; historical SecurityOff sample cannot qualify real roles | Build role/operation/ownership/member matrix from effective settings. Grants are additive; flow roles are checked at client entry, nested calls differ, and entity access defaults off. Test actual API denial/redaction, including multiple roles. [Access rules](https://docs.mendix.com/refguide10/access-rules/), [Microflow properties](https://docs.mendix.com/refguide/microflow/) |
| Associations | Keep/drop and schema design exist; SQL cascades alone are insufficient | Extract both-direction keep/cascade/restrict settings; probe committed and in-memory children and failed deletion. Preserve behavior, not Mendix table layout. [Associations](https://docs.mendix.com/refguide10/association-properties/), [In-memory delete behavior](https://docs.mendix.com/refguide/configuring-a-domain-model/) |
| Jobs and integrations | Categories are inventoried; public sample does not exercise all of them | Test enqueue only after successful enclosing transaction, rollback suppression, interruption/retry and duplicate effects. Distinguish local provider fixtures from live integrations. [Task Queue](https://docs.mendix.com/refguide/task-queue/), [Scheduled Events](https://docs.mendix.com/refguide/scheduled-events/) |
| Safe exclusions | Current traversal blocks exclusions under incomplete discovery | Include Java-called/marked-used flows, configured hooks, URLs and jobs as roots or unresolved evidence. Official unused search can miss Java callers; lack of ordinary callers is not removal proof. [Mark as used](https://docs.mendix.com/refguide/microflow/) |
| Repair and incremental work | Checkpoints preserve progress; a raw failed command is a poor next task | Retain exact counterexamples and owner-to-case mappings; use reverse dependencies to prioritize affected probes, then rerun full frozen acceptance before completion. This is a recommendation, not proof that inferred dependency coverage is complete. |

The official Model SDK exposes relevant fields such as
[`applyEntityAccess`, allowed roles and `markAsUsed`](https://apidocs.rnd.mendix.com/modelsdk/latest/classes/microflows.Microflow.html),
[`event`, `moment`, `raiseErrorOnFalse` and handler flow](https://apidocs.rnd.mendix.com/modelsdk/latest/classes/domainmodels.EventHandler.html),
and [association deletion settings](https://apidocs.rnd.mendix.com/modelsdk/latest/classes/domainmodels.AssociationDeleteBehavior.html).
Field availability is version-specific. An unsupported or unread field remains
unknown; a local reader must qualify its own extraction rather than inherit
the official SDK's coverage claim. Online SDK access does not authorize uploading
a local-only project. [SDK introduction](https://docs.mendix.com/apidocs-mxsdk/mxsdk/sdk-intro/)

## Concrete semantic and counterexample contract

Use a bounded, cited semantic profile: source revision, domain coverage, stable
fact ID, source owner, feature IDs, extracted settings and evidence references.
For each applicable fact, generate stable required case IDs and relevant check
categories. Unknown domains block readiness; explicit non-applicability needs a
source-backed reason. A checklist or planned case is not an executed result.

An observation must identify its basis: `SOURCE_RUNTIME`, `MODEL_DERIVED`, or
`INTENTIONAL_CHANGE`. Store the actual expected value, comparison policy and
evidence. Only runtime-backed source observations support observed parity;
model-derived expectations support conformance to the extracted specification.
An intentional target improvement must not silently become source equivalence.

Use exact structured comparison by default. Decimal equivalence may normalize
trailing zeroes in decimal strings without converting through binary floating
point. Timestamp equivalence must require an explicit offset and preserve
precision; calendar dates need their own declared semantics. Do not apply a
global tolerance or trim values until a failed application looks correct.

Every failure should retain a small repair record containing:

- Case/obligation ID and revision, source/target/plan digests and implementation
  owner; exact input or reproducible seed and action sequence.
- Expected and actual structured outcomes, mismatch path and source observation
  basis; references to browser trace, request/response and database evidence.
- Classification: application bug, harness bug, intentional source difference,
  or unavailable evidence; the original failure and next required evidence.
- Repair candidate identity, changed owners, affected cases and full final
  acceptance result. Preserve failed candidates instead of rewriting history.

This makes the agent's next action concrete: reproduce one failing sequence,
identify the responsible source setting, repair the smallest owner, then verify
the counterexample and affected behavior before the final full acceptance run.

## What to take from REA

REA was read at verified GitHub head
[`3e1bdb1ff1a25e7a3f33473b61a6927cf8a0094f`](https://github.com/morluto/rea/tree/3e1bdb1ff1a25e7a3f33473b61a6927cf8a0094f).
Its [obligation ledger](https://github.com/morluto/rea/blob/3e1bdb1ff1a25e7a3f33473b61a6927cf8a0094f/docs/reference/reconstruction-obligation-ledgers.md)
binds proof applicability to an owner commitment, obligation revision and exact
fixture/verifier identities. It separates integrity, authority and applicability;
missing or unavailable proof does not close a claim. The ledger evaluates retained
proof, and does not itself execute verifier commands or recompute owner digests.

Its [application workflow](https://github.com/morluto/rea/blob/3e1bdb1ff1a25e7a3f33473b61a6927cf8a0094f/docs/guides/javascript/javascript-application-workflows.md)
keeps structural fingerprints as inferences, preserves ambiguous matches, and
requires complete opposing coverage before treating absence as removal. Static
reachability and runtime observation remain different claims.

Apply these principles to the existing kit contract and bounded views. Do not
claim REA attestation or authenticated extraction merely because local hashes
and a similarly shaped ledger exist. No REA code or dependency is required for
the proposed additions.

## Minimal technology choice

Implement the initial semantic registry, structured comparator, counterexample
records and deterministic boundary cases with the existing Node runtime, JSON,
hashing and check executor. Use actual selected database and existing browser
tests. No vector store, separate graph service, message broker or workflow
service is necessary for this local upgrade.

Property/metamorphic testing is conditional rather than a mandatory install:

- Use independent invariants such as failed-save leaves committed state unchanged,
  read-after-restart preserves data, and literal search does not expand `%`/`_`.
  Apply duplicate-import idempotency only when the source contract requires it;
  the public sample deliberately preserves some within-batch duplicates.
- When existing target tooling supports it, generated action sequences and
  shrinking can explore save/cancel/retry/delete interleavings. The model must
  simplify independently specified behavior rather than copy the target.
  [fast-check](https://fast-check.dev/docs/advanced/model-based-testing/),
  [Hypothesis](https://hypothesis.readthedocs.io/en/latest/stateful.html)
- OpenAPI-derived fuzzing can find malformed-input and schema faults, but API
  schema conformance does not establish Mendix equivalence.
  [Schemathesis](https://schemathesis.readthedocs.io/en/stable/)
- Browser network interception can provide repeatable provider faults and trace
  requests. It cannot by itself block backend-to-backend Mendix dependencies;
  source-off independence needs process or network evidence too.
  [Playwright network API](https://playwright.dev/docs/network/)

These are recommendations inferred from documented capabilities, not tools
installed or experiments executed by this research.

## Matched future actual-agent protocol

For a single opt-in writer run, create fresh source/target copies and freeze the
independent grader before invoking the worker. A configuration file has this
shape (replace all paths, model and goal with the actual protocol):

```json
{
  "id":"video-kit-r1",
  "codex":"/absolute/path/to/codex",
  "sourceDir":"/trial/source",
  "targetDir":"/trial/empty-target",
  "outputDir":"/trial/new-output",
  "kitDir":"/trial/read-only-installed-kit-context",
  "model":"gpt-6-astra",
  "reasoningEffort":"high",
  "timeoutMs":720000,
  "stack":{"frontend":"Next.js","backend":"FastAPI","database":"SQLite"},
  "prompt":"Rebuild the required application behavior from this source."
}
```

Run `node scripts/benchmarks/mendix-migration-worker.mjs /trial/config.json`.
This explicitly launches a real model; it is not part of installation or normal
unit tests. Omit kitDir for a control arm. Match reader/tools, cached dependencies,
stack, model and budgets across arms. Remove retained solutions and benchmark
answers from the writer context before freezing it. The worker captures strict
source/kit snapshots and a target freeze, and leaves grading external. Workspace
sandbox limits can prevent loopback services; preserve that environment boundary
and have an authorized external runner test the frozen app. Never manufacture
browser passes or silently widen host permissions to remove that boundary.

The smallest planned comparative qualification is **2 tasks × 2 arms × 2 repeats
= 8 fresh agent runs**. It is a small descriptive experiment, not a population
success probability or an enterprise guarantee.

1. Use the two available source tasks: **Video**, the public educational
   multi-feature Mendix 8.18.1 app, and **Orders**, a real-MPR v2 Mendix 11.13
   fixture. Orders is not a public production application. Both have source
   security Off, so this experiment cannot qualify source authorization, XPath
   policy or jobs. Freeze source/license-or-fixture provenance, version and
   applicable runtime/model oracle before dispatch. An enabled-security/jobs
   public app remains a separate coverage gap, not an implied third task.
   Two feature bundles of one app must be labeled as feature tasks, not two
   whole-app reconstructions.
2. Freeze source/custom-code bytes, authorized requirements, target stack and
   toolchain versions, package/tarball digests, dependency locks, reader access,
   provider fixtures, grader/adapters, required scenarios, cleanup ground truth
   and separately held-out probes. Inspect the original runtime before freezing
   expectations. Unknown source behavior stays unknown.
3. Both arms use the same exact agent host/model identifier, reasoning/settings,
   permissions, source-reading tools, machine/resource class and work budgets.
   The kit arm alone receives the frozen candidate kit. The control has no kit,
   earlier targets, evaluator answers, repair history or cross-run memory. Each
   run starts in a separate empty target and fresh agent context.
4. Alternate order within each task: repeat 1 runs kit then control; repeat 2 runs
   control then kit. Pre-record the full order. Preserve temporal/environment
   differences even with alternating order; the order does not remove all bias.
5. Freeze the first runnable candidate before independent scoring. Run exactly
   the same business scenarios through declared transport adapters; adapters may
   normalize equivalent representation, not change application logic. Keep raw
   observations and pre-normalization failures. Do not reveal holdout probes to
   the builder or tune the frozen grader after viewing an arm's score.
6. Set a common repair budget before the first run: at most **3 feedback rounds**
   per run, with the same wall-time and agent-usage limits for both arms. Each
   round returns the same schema of counterexamples. A round changes a candidate,
   scores it and retains its identity. Timeouts and unavailable runs remain in
   the eight-run ledger; replacement runs are new labeled attempts.
7. Retain actual host JSONL events and available model/usage fields, tool calls,
   start/end timestamps, interruptions and human intervention. Sum recorded
   usage using the host's field definitions; distinguish fresh input, cache reads,
   output and reasoning only when those fields exist. Missing usage/cost/model
   identity is **UNKNOWN**, never zero or an estimated model response. Scoring
   scripts measure apps; they do not substitute for actual agent generation.
8. After the repair budget, score the unchanged candidate on frozen acceptance,
   independent holdouts, cleanup decisions, real browser/database persistence
   and source-off behavior. Run a separate harness calibration against known
   failures so a broken grader cannot manufacture passes. If a grader defect is
   found, retain it, version the correction and rescore all frozen candidates.

Report each run before aggregating: first-candidate scenario/semantic-case
passes, failed/executed, blocked/not-run, fully passing features, clean
reconstruction status, required preservation, exclusion precision/recall,
repair rounds, newly found holdout defects, elapsed time and actual available
usage. Runtime-observed semantic parity uses its own frozen required denominator;
model-derived and intentional-change cases remain separate. Use medians/ranges
only after all applicable runs, and disclose incomplete pairs. Do not rank arms
using raw assertion counts or conceal a control that succeeds.

All eight new-generation result rows remain **NOT_RUN** until actual retained
agent transcripts, frozen candidates and independent application observations
are supplied. A bounded pilot subset is a pilot, not a completed eight-run
experiment. Historical 2.2 generation and 2.3 requalification cannot fill them.
