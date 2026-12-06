# Public multi-feature Mendix reconstruction qualification

The optional migration workflow rebuilt a real public Mendix application into
Next.js + Python/FastAPI + PostgreSQL. The scoped target acceptance is74/74.
Exact-source criterion match is62/63, with an intentional malformed-provider
response improvement. These are finite local measurements, not a probability
that arbitrary Mendix applications or target stacks will migrate successfully.
The candidate remains a release candidate; native-host governed completion and
production cutover are not qualified by this run.

## Source and target identity

- Public MIT source: [Packt Chapter12](https://github.com/PacktPublishing/Building-Low-Code-Applications-with-Mendix/tree/f4a8d70ed8b06e6360ecf81baf88a01faafdaf72/Chapter12), commit`f4a8d70ed8b06e6360ecf81baf88a01faafdaf72`.
- Original `Lackluster_Video_Ch12.mpk`:24,290,577bytes,
  SHA-256`3051608b0dde1da5688ca0a1ed65712414b9c1966d0495e23995c0d42ad34585`.
- Actual model version8.18.1.13528, MPRv1. Original393files remain unchanged.
  Dirty variant401files includes eight separately labeled synthetic unused files;
  original model unchanged. Do not describe the injected files as original app dirt.
-10modules; member/phone management, configuration/startup, movies, rentals,
  fees, MovieDB mapping/import, navigation and entity hooks.24total microflows,
  93CommunityCommons Java actions; only YearsBetween reachable for business logic.
- SecurityOff. No observed jobs/queues/published services. An educational app with
  multiple features, not an enterprise-scale/security/offline benchmark.
- Reviewable target: [complex-video-next-python-postgres](../examples/mendix-rebuild/complex-video-next-python-postgres/QUALIFICATION.md).
  V5 snapshot18files, aggregate`aed3bd021eeff924e16add49fab0d76ebec4a7fe56881293ae08ded50ba8447a`.
  Frozen2026-12-06T04:36:41.444113Z. Agent elapsed72m35.67s includes assessment waits;
  model token usage/cost unavailable, not zero. This excludes earlier parent
  research/runtime preparation and later requalification time.

## Execution and frozen results

A source-only forward agent used the packed kit, original app and dirty source
copy, without the parent's target holdouts. Parent independently ran the exact
Mendix8runtime via MxBuild, native ARM Mono + JDK11, HSQLDB and Chromium UTC.
Original source bytes stayed unchanged; builds used a disposable source copy.
The source's fixed MovieDB endpoint used an explicitly labeled local TLS fixture
inside an owned container. No live provider credential or acceptance is claimed.

The manifest froze10feature groups,74scenarios (63source-parity,
11target requirements) and20component decisions before target assessment.
The evaluator retained the first runnable target and every intermediate repair.

| Metric | Initial runnable candidate | Final V5 |
| --- | --- | --- |
| Target scenario pass / frozen scenarios |68/74(91.89%) |74/74(100%) |
| Executed / frozen scenarios |73/74(98.65%) |74/74(100%) |
| Observed failures / executed scenarios |5/73(6.85%) |0/74(0%) |
| Unresolved / frozen scenarios |6/74(8.11%) |0/74(0%) |
| Fully passing feature groups |6/10(60%) |10/10(100%) |
| Source criteria matching on source and target |58/63(92.06%) |62/63(98.41%) |
| Correct removals / proposed removals |Not separately recorded |12/12 |
| Correct removals / known removable decisions |Not separately recorded |12/12 |
| Required semantics preserved |Not separately recorded |8/8 |

Initial source-off independence was not separately observed by this evaluator;
its missing case remains NOT_RUN in the denominator. The agent's own restricted
network test exists separately. Final independence was observed with the actual
Mendix container absent and source HTTP unavailable, followed by9core API/DB
assertions. Movie/rental/fee UI coverage includes supplemental edit/delete runs,
not only create screens. Exact source criteria were inspected across all63cases;
one does not match the frozen failure expectation.

The final independent evaluator executed58API/database scenarios and14browser
scenarios, plus production build and source-off independence. The original packed
kit passed194actual assertions including45desktop/mobile browser checks on V5.
These are different denominators; do not add assertion totals to scenario counts.

An initial fee-UI expectation wrongly assumed eight-place widget input from the
model Decimal type. The running source instead rounded edited input to2places.
The evaluator corrected this expectation and reran the unchanged initial target:
fee UI became the fifth observed failing scenario. Earlier12/14browser results
remain retained alongside corrected11/14. Date movie/rental API/UI failures and
malformed provider error account for the other failures, with shared root causes.

## Bug hunt and repairs

Ten unique target defects/omissions were found; affected scenario counts are a
separate measure. Failed candidates and raw reports remain in the evidence tree.

| ID | Finding and repair |
| --- | --- |
|001 | PostgreSQL timezone serialized calendar dates on the previous day; normalize transport UTC. |
|002 | Null provider result produced unhandled500; validate and return structured502 with atomic writes. |
|003 | Missing original per-attribute filters; restore typed/equality/contains controls. |
|004 | New config0 versus source10; distinguish unset/NULL from explicit stored0. Wrong intermediate zero-reset hypothesis retained. |
|005 | Missing signed32-bit config bounds; validate and store the source integer range. |
|006 | Missing phone entry before parent save; implement staged parent/child drafts, validation retry/cancel and atomic commit. |
|007 | UI decimal precision2 confused with model precision8; round edited inputs/display, preserve untouched precise values. A blur/state-update race caught during repair is retained. |
|008 | SQL ILIKE interpreted literal%,underscore,backslash as patterns; escape while retaining case-insensitive source Contains semantics. |
|009 | Mobile columns squeezed titles into character strips; use readable widths and labeled keyboard-scrollable table region, reach Edit/Delete. |
|010 | Default favicon404 violated console QA; ship a local icon and distinguish expected422/502 negative requests from unexpected errors. |

Extra integer/draft/rounding/literal-search/mobile probes remain outside the
frozen74denominator. Clean-up decisions group92unused library actions as one
component to avoid inflating rates. Eight injected junk files, two unreachable
phone flows, unused library actions and platform scaffolding were excluded.
Startup, before-commit name derivation, YearsBetween, nonblank validation,
import mapping and business entities remain implemented.

Intentional changes are not hidden: the original pre-parent phone save can
persist unlinked orphan rows; the target stages/commits atomically. The original
provider accepts a null item as zero imports; target502 is an explicit integrity
improvement, so exact observed parity remains62/63rather than100%.

## Upgraded kit proof and REA-derived improvements

See [reconstruction guide](mendix-migrate-reconstruction.md) for the pinned REA
research, technologies and complete agent loop. The new installed helper adds
cited semantic graphs, conservative entrypoint reachability, unknown gates,
case obligations, bounded views/traces and hashed custom source reads.

The exact clean-installed2.2.0 runtime candidate and final packaged readback
identities are retained in the evidence manifest. The final documentation pack
may differ from the runtime-qualified tarball only in documentation; compare
all installed runtime/skill file hashes and runtime-bundle identity before reuse.
Source and installed runtime/skill bytes were compared. Bootstrap on a fresh
public-app copy installed the persistent helper; custom reads captured all eight
unused files. Requalification used the already agent-built V5 product code plus
two explicit case-result adapter files; it was not a second generation attempt.

The final helper executed9checks across all six categories,239actual assertions,
16grouped obligations and29required cases, zero missing cases. This total repeats
45browser assertions in behavior and browser categories; it is not239unique
business scenarios. Source/target/contract remained stable.

An independent synthetic audit passed144measured assertions (67general +77focused) against the final package, without reading repository tests/parent holdouts. It found and reproduced two checkpoint defects:
ignored coverage output admitted as implementation, and deleted implementation
before a fresh verify. Both are fixed with tracked source admission/current file
checks. A1001node trace exposed unbounded route delivery; predecessor storage
and paged traces fix it. Local graph completeness declarations and deliberately
forged machine-local state are still not authenticated source/independent proof.

Harness/setup failures are separate: legacy mxcli installer layout mismatch,
x86Mono crashes, missing runtime launcher, client cache/selector ambiguities,
source modal lifecycle, npm cache permissions, missing Git workspace, wrong
runtime API_ORIGIN and a Turbopack dependency-symlink build failure. Gate correctly
kept the failed/timed-out package attempt incomplete; real npm ci and fresh paths
passed. No failure log was rewritten into success.

## Qualification boundary

| Surface | Status |
| --- | --- |
| Exact original runtime/build and observed business/UI baseline |PASSED locally; one intentional criterion difference |
| Final target API/UI/PostgreSQL/recovery/independence |PASSED74/74scenarios |
| Frozen keep/drop benchmark |PASSED20decisions |
| Fresh exact package + installed persistent helper |PASSED239assertions/29cases |
| Original393and dirty401source files; frozen18target files stable |PASSED |
| Native Codex/Claude SessionStart and governed source-task completion |NOT_RUN; no task/session identity invented |
| Live MovieDB, production SSO, historical-data cutover, load/deployment |NOT_RUN |
| Every Mendix version/stack, proprietary widgets, jobs/mobile/offline |NOT_QUALIFIED by this sample |

The source SecurityOff app is not a production authentication/security benchmark.
Local synthetic component tests are not native-host proof. A universal automatic
model-to-any-language compiler and production migration guarantee are not claims
of this feature. No commit, push, tag, publication or production cutover occurred.

## Reproduction and evidence

Use the frozen example's README/lockfiles, a disposable actual PostgreSQL database,
Python dependencies and a real browser. Obtain the exact licensed original from
the pinned public commit and verify the archive digest before extraction.

Raw original/initial/final evidence, frozen manifest, metric attempts, bug log,
snapshots, case adapter, installed helper receipts, package identity and screenshot
comparisons are retained in [complex-video evidence](evidence/mendix-complex/2026-12-06/README.md).
Source-specific runtime runners retain their measured host paths/configuration;
portability beyond the listed host requires fresh toolchain qualification.
The general metric calculator and invariant tests live in
`scripts/reference/mendix-migration-metrics.mjs` and
`test/mendix-migration-metrics.test.mjs`. Hashes detect changed records; they do
not authenticate test producers or establish assertion completeness.

## Integrated 2.3.0 candidate follow-up

The local branch was integrated with published 2.2.1 recovery, context and CI
changes before final review. The resulting suite ran 886 tests: 862 passed, 24
environmental skips, 0 failures. Three integration causes were repaired without
weakening production gates: a duplicated native harness block, a component
fixture that needed the current parser/quality evidence, and an omitted harness
inventory row. The failed first integration run is retained.

A reproduced migration defect accepted an assertion count beyond JavaScript's
exact integer range. The counter now uses safe-integer validation; 44 focused
migration tests pass. An independent installed-tarball follow-up exercised 75
auditor assertions over 11 cases and 48 migration CLI invocations with no new
concrete defect in that bounded audit. Synthetic audit fixtures do not replace
the real source/runtime qualification.

The clean-installed 2.3.0 candidate ran the same actual migrated app checks again:
9 checks, 239 assertions, 29 required obligation cases, no missing cases, with
source and target unchanged. This is engine requalification of the retained
app, not a new agent generation. Archive identities and final runtime readback
are retained with the integrated-candidate evidence.

A separately blinded no-kit agent control and the README comparison are described
in [the comparison report](mendix-migration-comparison.md). No universal
migration-success, error-free operation, speed or cost claim follows from these
finite measurements.
