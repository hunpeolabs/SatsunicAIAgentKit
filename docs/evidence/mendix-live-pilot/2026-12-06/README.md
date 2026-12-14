# Fresh source-only actual-agent pilot

One real Codex writer rebuilt the public Video Mendix application into Next.js,
FastAPI/Python and SQLite from a fresh source copy and empty target. The requested
model was `gpt-6-astra`, high reasoning. This is an unpaired pilot, not a causal
comparison or a population migration-success rate.

The [20-case manifest](grader/manifest.json) was frozen at 14:50:52 UTC before
the writer started at 14:55:21 UTC. Its SHA256 is
`bc242eb296e84236ab6d40d9a4596a22c922cb29d1d9d5a9d290cb12ec950acc`.
Transport/field adapters were derived after target freeze without changing the
business criteria. Executable grader code was not frozen before generation.
Retained solutions, prior benchmark answers and package documentation containing
them were removed from writer context before its snapshot. No private grader
outcome or repair feedback was supplied to the writer.

## Observed results

| Measurement | Actual outcome |
| --- | --- |
| Writer execution | TIMED_OUT at 720,065 ms against a 720,000 ms budget |
| Source / kit changes during writer | None; strict before/after snapshots match |
| Frozen candidate after external grading | Unchanged, verified against every frozen file |
| External API/database/source checks | 15/15 passed |
| External production frontend build | 1/1 passed |
| External Chrome journeys | 4/4 passed after grader corrections |
| Total frozen pilot cases | 20 passed, 0 failed, 0 blocked, 0 not run |
| Resolved model, final token usage, monetary cost | Not reported / unknown |

The writer handled termination with exit code zero, but the wrapper correctly
kept TIMED_OUT. No `turn.completed` usage event was received. Do not turn missing
usage into zero, infer the resolved model from generated prose, or call this a
completed managed migration. Writer-authored backend tests/build are separate
from the independent twenty-case score.

The candidate's own UI/API socket attempts were denied by its sandbox. External
grading used authorized local services and a consumer copy of the frozen target,
actual SQLite and Google Chrome. A first consumer build failed on a dependency
symlink crossing Turbopack's root; copying the same cached third-party dependency
bytes resolved that setup issue. No application source was repaired.

## Preserved grader failures

The first browser attempt passed navigation and timed out on three form labels.
The controls had valid enclosing labels; raw label text included trailing space
or select-option text. Exact anchored matching was a grader error. Attempts two
and three corrected whitespace but still missed the select label. Attempt four
uses the known source-caption prefix and passes all four unchanged journeys.
The fee check additionally requires a new row ID, preventing an earlier fixture
row from satisfying the save assertion. All prior scripts, screenshots, HTML,
results and logs remain under `grader/browser-attempt-*`. No expected business
value or case denominator changed.

## Limits and reproduction

Large hash inventories and raw logs are stored losslessly as gzip to keep the
review small. `compressed-artifacts.json` maps every original filename to its
stored file, byte length and original/compressed SHA256. For example, recover a
snapshot with `gzip -dc writer/target-freeze.json.gz > /tmp/target-freeze.json`.
Original result records keep their original artifact filenames. No log text or
snapshot content was normalized; all compressed payloads were round-trip checked.

See [summary](summary.json), raw [writer events](writer/events.jsonl), invocation,
prompt, snapshots, executable graders, HTTP evidence and retained candidate code.
Hashes provide local consistency, not execution attestation or adversarial
filesystem isolation. The source is the pinned MIT educational Packt Video app
with a separately labeled dirty-source variant, not a production enterprise app.

The writer used candidate archive `3140d65f…`, before the final unsafe-integer
refinement. This pilot does not qualify the final release artifact. The final
runtime has separate package and comparator qualification. Twenty mixed finite
cases are not the historical 74 scenarios or all source behavior. The source
runtime was not rerun. Enabled source security, jobs, live MovieDB, legacy data
cutover, cold dependency install and governed target review remain unqualified.
The retained candidate declares additional gaps in `candidate/MIGRATION.md` and
`candidate/VERIFICATION.md`. There is no kit-versus-control or speed/cost claim.

Reproduce with `scripts/benchmarks/mendix-migration-worker.mjs` using the retained
invocation fields and a fresh source/target/output; this launches a real model.
The original local dependency caches remain outside Git. To reassess these exact
candidate bytes, install their declared Next/Python dependencies, run the startup
instructions with a disposable SQLite path, update only local paths/ports in
`grader/adapter.json`, and run the API and browser graders. The reference browser
import expects the locally supplied toolkit Playwright; adapt its dependency
location without altering scenarios. No source MPR, database, native executable,
dependency directory or compiled frontend is committed here.
