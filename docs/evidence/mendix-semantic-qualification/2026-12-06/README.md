# Actual Video app semantic qualification

This is a new execution of a retained application through the new semantic
comparator. It is **not a fresh agent generation, controlled model comparison,
whole-app equivalence result or release qualification**.

## Result

Final [attempt 6](attempt-6/summary.json) executed **16 selected cases: 16 passed,
0 failed, 0 not run**, against the retained Next.js 16.5.0 / FastAPI app using
actual PostgreSQL on port 55436 and Google Chrome. Raw HTTP inputs/responses and
database operations are in [raw execution](attempt-6/raw-execution.json); browser
evidence includes a trace and screenshot. The script did not rebuild the retained
Next.js production build.

Two expected values are exact **historical source-runtime observations**: movie
rating `1.12345678` and edited Fee input `1.12345678` saved as `1.12`. The source
Mendix runtime was not rerun. These two values matched; the other **14 cases are
MODEL_DERIVED** and do not establish observed source-runtime parity. Source
evidence and hashes are retained beside the frozen plan/baseline.

The selected cases cover decimal API/storage precision across a backend restart,
edited and untouched Fee inputs, adjacent numeric inputs, timestamp offsets and
calendar editing, explicit zero versus unset configuration across restarts,
literal search through API and browser, full-name event effect, draft cancel,
and second-write transaction failure plus retry.

A real PostgreSQL trigger failed the **second phone insertion** after the member
and first phone were inserted in the same request. The API returned 503; direct
database queries found zero partial members/phones. Removing the scratch trigger
and retrying the same request returned 201 with one member and two phones.
This fault is confined to a fresh owned schema. It is a model-derived target
transaction check, not observed source rollback equivalence.

All extraction-domain coverage intentionally remains UNKNOWN. Therefore the
[semantic report](attempt-6/current-result.json) remains **NOT_READY** even though
the selected case counts pass. This qualification cannot close a migration or
claim enabled-security/XPath/jobs/live-provider/production-data coverage.

## Executed historical negative control

The same frozen baseline was applied to actual responses from the retained
initial backend, using another new schema. Both executed default cases failed:

| Case | Counterexample path | Expected | Initial backend |
| --- | --- | --- | --- |
| Explicit unset versus zero | `/unsetStatus` | 200 | 422 |
| Initial startup default | `/initial` | 10 | 0 |

The [negative-control report](attempt-6/historical-initial-result.json) retains
these counterexamples and **14 other cases as NOT_RUN**. This demonstrates
detection of known historical app defects. It is not a count of new bugs, a
held-out effectiveness estimate or a new agent repair experiment. No target
source was changed for the control; no synthetic application mutant was used.

## Preserved unsuccessful harness attempts

| Attempt | Actual outcome | Classification |
| --- | --- | --- |
| 1 | Loopback PostgreSQL connect refused with sandbox EPERM before app checks | Environment boundary; no scenario pass claim |
| 2 | API/DB probes ran; browser grader timed out on an incorrect `Title` label | Harness bug; corrected to the observed `Search movies` control |
| 3 | 15/16 current cases passed; database `numeric::text` became Python `b'1.12345678'`, correctly rejected by decimal comparison | Harness serialization bug under SQL_ASCII; numeric selection now serializes Decimal directly |
| 4 | 16/16 current cases passed; both historical default cases failed as expected | Successful pre-hardening qualification |
| 5 | Same case outcomes; fresh schemas, occupied-port guard and startup/end harness hashes | Executed harness qualification before the unsafe-integer correction |
| 6 | 16/16 current cases; both historical default cases fail as expected; unchanged plan, baseline and app bytes | Final requalification against comparator that rejects unsafe integer Number inputs |

Attempts were preserved rather than overwritten. Expectation values and the
16-case denominator did not change when the grader was corrected. The browser
wait was also bound to the actual search response and rendered result count.
Attempt 6 was required because comparator implementation bytes changed to reject
integer Number values outside the safe range, which can already have lost source
precision before comparison. The new runtime guard has its own regression tests;
this actual-app pass does not claim the existing Video probes independently
exercise that large-Long edge. Previous attempts and comparator identities remain
retained.

## Identity, isolation and reproduction

The [summary](attempt-6/summary.json) contains source MPR, current/initial target
file inventories and harness/comparator hashes captured before and after
execution. Those checked bytes remained stable. Hashes provide local consistency,
not authenticated extraction or runner attestation. Other source custom files
were not exhaustively rehashed by this bounded script.

The harness checks required ports are free before launching its processes and
uses unique `semantic_q_*` schemas. It never drops/truncates a schema or deletes
unrelated database rows. All created scratch schemas remain available for review.
Owned UI/API services were stopped after the run; the shared PostgreSQL instance
was left running. There is no agent/model/token/cost measurement in this execution.

Run from the implementation repository with its existing local dependencies:

```sh
node scripts/reference/mendix-semantic-qualification.mjs \
  --target /private/tmp/aak-complex-video-target-20261206 \
  --python /private/tmp/aak-complex-video-evidence-20261206/python-env/bin/python \
  --out /private/tmp/a-new-unique-evidence-directory
```

Prerequisites: the retained source/evidence paths, live unchanged source MPR,
existing target build and Playwright, existing Python FastAPI/psycopg/uvicorn,
PostgreSQL 55436, Google Chrome, and free ports 3358/8858/8859. This local reference
qualifier does not install those dependencies or claim portability to other apps.
`executed-harness.mjs` is a byte-preserved reference copy; run the repository
script because its imports are relative to the source tree.
