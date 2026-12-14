# Independent migration upgrade runtime audit

One concrete checkpoint admission/freshness defect was reproduced through normal exported APIs and its fix is now verified against the fresh patched package. The final audit passed144 measured auditor assertions (67general+77focused), zero failures. No kit, benchmark app, original source, parent evaluator/holdout, or repository test files were edited/read by this audit. Only the exact installed mendix-migrate runtime/guidance and package metadata were inspected. Fixture source is explicitly synthetic, including a non-Mendix placeholder MPR; no bootstrap, actual model extraction, browser/database, or host authority qualification is claimed from these fixtures.

Package: `/private/tmp/aak-migration-upgrade-final-install-20261206/node_modules/@hunpeolabs/ai-agent-kit`, version2.2.0. Ten inspected runtime/guidance files are hashed in package-provenance.json, aggregate `a0ecf37ce3b4d0accda09cd0ccb5423a91168f684b8f0e2c6c2a5261f7ec0f0e`. Node24 executes all fixtures. Existing app V5 remained unchanged; parent separately reports independent58API+14browser pass after stopping the actual source runtime.

## Confirmed defect: implementation paths can escape candidate tracking

**Priority P2, correctness/completion gate.** `workflow.mjs:111` only rejects `.ai-agent-kit/` and requires a currently existing file; it does not require the checkpoint path be in `targetFiles()`. `state.mjs:10,20` excludes coverage/build/dependency directories from candidate tracking. `migrationStatus()` does not recheck declared implementation files. A workflow can therefore claim an implementation whose bytes are outside the candidate and still report PASSED after it is deleted.

Exact reproduction (audit-extra.mjs; no direct task edits after constructing the synthetic fixture):

1. `inspectMigration(source_file)` retains actual fixture Java evidence; `recordMigration(analyze/specification/design)` creates a complete one-entrypoint fixture contract.
2. Place actual executable fixture application code in `coverage/app.mjs`. Normal `recordMigration(checkpoint)` with `files:["coverage/app.mjs"]` accepts IMPLEMENTED.
3. `verifyMigration` executes six child Node checks that import that application file and make a real assertion. Behavior emits the one declared case after that assertion. All six checks pass and overall status is PASSED (synthetic category stand-ins, not browser/database qualification).
4. Delete `coverage/app.mjs`, the actual imported implementation. `migrationStatus` remains PASSED, candidate fingerprint unchanged, `implementationExists:false`. An application run would now fail its import.

Evidence: `round3/ignored-checkpoint-reproduction.json`, `round3.log`, exact script `audit-extra.mjs`. Parent has been notified and plans to require all checkpoint files be in the tracked candidate map.

An adjacent tracked-path variant is also confirmed: checkpoint an ordinary `app.mjs`, then delete it **before a new verify**. Status only reports VERIFICATION_REQUIRED, without a missing-implementation blocker. A new runner can produce valid structured reports and a fresh PASSED receipt with the declared implementation file absent. The unrelated assertion/reported case semantics remain the writer's trust boundary, but the runtime can and should validate its own declared required file exists. Evidence: `round3/missing-implementation-reproduction.json`. Parent plans a current-path guard in status/verify as well.

Fix/retest status: **FIX VERIFIED** against the final RC install below. Both original failing reproductions remain unchanged. No local patch was made by this auditor.

## Guards exercised successfully

Round2 first-attempt.json: **67 assertions, zero failures,14 cases**. The first independent attempt/fixtures are retained separately; no repository tests were read to derive these cases.

- Complete known graph marks unreachable items only EXCLUSION_CANDIDATE; partial inventory or open dynamic unknowns block drops.
- Reachable DROP is blocked through DYNAMIC, EVENT, SCHEDULE and SECURITY edges; missing roots, duplicate IDs and invalid endpoints reject.
- Nodes view pages return correct next offsets, negative/oversized page bounds reject, cycles produce finite root traces, nonexistent trace nodes reject.
- Unknown, duplicate, FAILED, wrong-feature-scope and more-cases-than-assertions obligation proofs reject.
- Missing obligation cases prevent overall completion even when all six checks each execute100 real assertions: all six local checks PASSED but overall FAILED with2 missing cases. `round2/missing-cases-receipt.json` retains this600-assertion synthetic example.
- Invented nonexisting evidence refs, stale analysis revisions and tampered content-addressed reads reject.
- Cited source-file changes outside normal model folders invalidate analysis/view contract.
- Seven source_file boundaries rejected: hidden path, symlink, hardlink, oversized file, invalid UTF8, relative escape and absolute outside-root path. No source_file escape was found in these bounded tests. No exhaustive filesystem race/platform audit is claimed.
- Valid declared cases produce a local PASS; subsequent tracked target drift yields VERIFICATION_STALE.

The first fixture run had41 assertions and7 harness failures: creating a hardlink increased the shared positive evidence file's link count before fresh fixture setup. That correctly tripped the runtime regular-file check, then skipped cleanup and contaminated later fixture setup. First attempt/logs remain intact. Round2 uses a new owned source tree and isolates setup before negative file links. These are harness corrections, not product failures.

## Explicit non-authenticated limits, not authority bypass claims

OPEN→RESOLVED with the exact same evidence and unchanged `nextEvidence` is accepted and yields READY_FOR_DESIGN. No resolution evidence field or extra observation is required mechanically. Evidence: `round2/accepted-unchanged-unknown.json`. This is an agent-authored graph limitation; the skill explicitly instructs the agent not to resolve by relabeling and disclaims completeness/truth certification.

A deliberately authored retained-read JSON with a matching content-addressed filename, current revision and unsupported `tool:"invented_reader"` is also accepted. Evidence: `round2/accepted-forged-read.json`. This requires writing local runtime state directly; the helper explicitly does not treat that state as authority. Hashes prove consistency, not that a trusted reader actually executed. Report this trust boundary candidly; do not call it authenticated extraction.

Likewise a runner can lie about which semantic cases its real assertions exercised. The synthetic all-cases fixture deliberately repeats valid-input assertions then supplies invalid/rollback identities; those identities pass the gate because assertion relevance is not automatically provable. This confirms the documented limitation, not a claim that those scenarios were truly exercised. Independent source/runtime observations and review remain necessary.

## Trace boundary observation

A valid1001-node chain returns a1001-node trace even when view is called with `limit:1` (10,547 serialized bytes,18ms in this bounded run); nodes pages remain bounded. Evidence: `round3/trace-boundary.json`. The documentation's "pages bounded to100nodes" wording clearly describes nodes pagination but is ambiguous for traces. This is a usability/bounds observation, not a completion bypass; no maximum-sized memory stress test was run.

## Audit limitations

This is a focused synthetic API/fixture audit of analysis, view, evidence contracts and obligations against installed bytes. It does not parse a real model or exercise setup, native host tasks, managed review authority, original UI, live providers, full concurrency/race behavior, or all filesystem/platform cases. No parent evaluator holdouts or implementation tests were accessed. Elapsed fixture execution is recorded per receipt; total human/agent analysis time is not inferred from those subsecond fixture timings.

## Fresh patched-package closure

Package root: `/private/tmp/aak-migration-final-rc-install-20261206/node_modules/@hunpeolabs/ai-agent-kit`. Version2.2.0 remains the development candidate version; hashes distinguish it from the vulnerable candidate. Ten inspected runtime/guidance files are retained in package-final-rc-provenance.json; aggregate **ae2d5b7ae2ddfc5f64bc5e6023aee224a3fcc4c1c7b456249cd481d39a053e0f**. No repository implementation tests or parent evaluator holdouts were read before or after this retest.

- General suite: round4/first-attempt.json, **67assertions,14cases,0failures**. Original guard cases rerun against the fresh installed bytes; only the changed trace API assertion uses documented `analysisView` rather than removed eager decision.trace.
- Focused suite: round5/patched-regressions.json, **77assertions,0failures**. Exact APIs from the original reproduction are reused with expected refusal, not direct task-state edits.
- Total: **144 measured auditor assertions,0failures**. Synthetic child-runner assertions are recorded separately and are not inflated into business/real-browser/database qualification.

Checkpoint admission now refuses eight existing ignored files: coverage, node_modules, .next, dist, build, vendor, nested src/coverage, and .ai-agent-kit runtime-side. Each rejection leaves the feature PENDING. Ordinary tracked app.mjs is accepted; deleting it before new verification yields IMPLEMENTATION_FILES_MISSING and VERIFICATION_REQUIRED. verifyMigration refuses before executing a check. Recreating and checkpointing the source permits a positive six-check fixture PASS. Deleting it after that PASS yields IMPLEMENTATION_FILES_MISSING and VERIFICATION_STALE, and a new verify also refuses.

The same1001-node chain now returns1trace row for limit1, totalTraceNodes1001, nextOffset1. Eleven limit100 pages recover every node in order without duplicates/loss. Final-page offsets are correct. Nodes pages omit full trace/obligation payload and retain a count; separate obligations pages return correct totals, offsets and final case. Bounds>100 and unknown obligation nodes reject. The prior unpaged trace observation is therefore addressed too.

Exact reproducible scripts: audit-r4.mjs and audit-r5.mjs. Original audit.mjs/audit-r2.mjs/audit-extra.mjs, vulnerable receipts and harness failure are preserved. Existing V5 app/source was untouched throughout. Local fabricated-state and OPEN→RESOLVED declaration caveats remain explicit non-authenticated limits, not authority bypass claims.
