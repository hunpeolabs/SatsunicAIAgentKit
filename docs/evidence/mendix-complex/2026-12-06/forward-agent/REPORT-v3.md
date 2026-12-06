# Independent Lackluster Video migration forward-test

The independent rebuild is implemented in Next.js, Python and actual PostgreSQL. The frozen repaired candidate passed **144 executed local assertions, zero failures, zero skipped**, through the exact packed AI Agent Kit2.2.0 CLI, in seven checks spanning all six categories. This is local execution evidence, not a self-signed independent review or a general Mendix compatibility claim. Parent independent final assessment is pending; no evaluator/holdout source or ground truth was read by this implementation agent.

Target: `/private/tmp/aak-complex-video-target-20261206`.
Immutable repaired source: `repaired-candidate-v3/`, frozen **2026-12-06T04:15:45.432660+00:00**.
Snapshot aggregate SHA256: `90cf8ce3759b861f0decd406b59609c5daba4f2a0ae0bcb159c37ffba997ba0b` (SHA256 of sorted JSON path-to-SHA manifest). Local helper candidate fingerprint: `17707a54001566cb8538d5607197eeb2814cbde9ad77c2095b14aecdb5819988`; contract fingerprint: `a29efd51e40132ca16a9dc77d1dba335ad1802ea47d3a15f8a441138148c8031`. These hash schemes intentionally differ; both exact manifests/receipts are retained.

Elapsed to first runnable immutable candidate: **726.18 seconds**. Elapsed to final repaired immutable candidate: **3099.66 seconds (51m39.66s)**, including dependency/bootstrap work, source discovery, waiting for actual source observations, implementation, failure loops and verification. `started.txt` retains the initial epoch; both snapshot manifests retain exact timestamps. Source semantics from parent actual runtime are clearly distinguished from implementation-agent local tests.

## Raw source and selection

The app is the MIT Packt public *Building Low-Code Applications with Mendix* Chapter12 application, Mendix **8.18.1.13528**. Parent-provided pinned source commit: `f4a8d70ed8b06e6360ecf81baf88a01faafdaf72`; archive git blob `100131bfc557e117ddf82aa9175bd1baa1f6106e`; original archive SHA256 `3051608b0dde1da5688ca0a1ed65712414b9c1966d0495e23995c0d42ad34585`. Source attribution and MIT text are retained in target/evidence `THIRD_PARTY_NOTICES.md`.

The selected raw input is `/private/tmp/aak-complex-migration-20261206/dirty-source`, a separately labeled synthetic variant: **393 original files plus8 added unused files**. The original MPR SHA256 is `e6abbc004a0d7649af4bb4967a9f7821f0d0b609a6e61583fe0cd4d3af172bea`. Every recorded original393 and selected401 file hash was rechecked unchanged at final freeze. Source model writes: none. Original source and archive were not edited. Only the independent owned reader copy was configured and refreshed.

Source reader revision: `15447d6d04b68b49aa3703126ca978396be85cf3212eec481dd3e929fbc58786`. Discovery retained full module descriptions for all10 modules, business page/control details, flow bodies, events, navigation, effective security/settings, external mapping, custom Java/theme sources, references and raw association/default metadata. The installed checksum-verified read-only mxcli0.35.0 filled the typed catalog's app-security/settings gaps. `source-provenance.json` records exact tools, hashes and operations. `specification.json`, `design.json`, helper reads and checkpoint receipts preserve decisions across continuation.

`final-feature-manifest.json` records KEEP for members, phones, configuration, movies, rentals, fees, MovieDB import and actual navigation. `keep-drop-manifest.json` independently classifies all93 CommunityCommons actions: port only reachable YearsBetween calendar semantics, exclude92 unreachable utility actions. The unused phone validation/save pair is not imposed because actual PhoneNumber_NewEdit uses direct save-changes. Unreachable account/platform scaffolding is excluded with reference and effective-Security-Off evidence. All8 added files are individually DROP with hashes and rationale; no obsolete SQL/points,999 invoice formula, trimming, old dashboard/style or sample data behavior was silently migrated. No unknown runtime-required business element remains identified in this bounded analyzed app.

## Verification and measured defects

| Evidence | Executed result | Qualification |
|---|---:|---|
| Own initial API behavior |58 assertions,1 failed case|Date round-trip defect retained in initial-behavior.json|
| Parent initial API/PostgreSQL |56/58 scenarios passed|Parent-reported, unchanged initial candidate; date and malformed-provider defects|
| Parent initial browser |12/14 scenarios passed|Parent-reported; movie/rental dates represent the same BUG001|
| Parent frozen benchmark denominator |74 scenarios|Do not infer aggregate from the72 above; parent owns source/boundary qualification and final measurement|
| Own post-hoc initial phone regressions |0/2 cases passed,5 assertions reached|Run against immutable initial app; separate from frozen74|
| Final production build |3/3 assertions|Next production build, build identity, Python compile|
| Final business/API |78/78 assertions|Actual PostgreSQL, source validation/events/types, startup/restart, filters, associations, import/errors|
| Final draft-phone API/DB |10/10 assertions|Validation retry, linked commit, injected second-child failure and complete rollback/retry|
| Final authorization boundary |5/5 assertions|Source Security Off explicitly preserved, no invented role enforcement; server integrity checked|
| Final actual browser |34/34 assertions|Chrome, responsive UI, forms, failure/recovery, staged phones and cancel without orphan|
| Final database |7/7 assertions|Backend restart persistence and injected update rollback/retry|
| Final independence |7/7 assertions|Python source HTTP sockets denied, local business flows and labeled provider stub rerun|

`verify-format-receipt.json` is the final exact packed CLI receipt, checked at **2026-12-06T04:15:01.873Z**. It reports sourceStable=true and targetStable=true. Assertion counts come from executed reports. `packed-format-readback.json` retains package/CLI/tarball hashes.

| Defect | Initial observed behavior | Repair and retained regression |
|---|---|---|
| BUG001 |Movie/rental UTC-midnight values serialized on prior local calendar day; UI sliced prefix|Normalize response timestamps UTC; API/date/browser checks|
| BUG002 |Malformed provider result `[valid,null]` returned unhandled500|Validate provider envelope/items, structured502 and atomic writes|
| BUG003 |Initial UI/API omitted original per-attribute filters|Restore all source contains/equality filters with typed parameterized queries|
| BUG004 |New configuration seeded0, actual legacy source startup produced10|Represent unset NULL separately, startup fills NULL10; explicitly saved0 remains0, including restart|
| BUG005 |Signed32 source config field accepted2147483648|Signed32 range validation and PostgreSQL integer; immutable-initial probe retained|
| BUG006 |Phone entry unavailable until new member saved|Stage drafts before save; parent+phones commit atomically; cancellation discards drafts|
| BUG007 |Movie/Fee UI ignored source DecimalPrecision2 while model supports8|Round edited UI inputs and format grids2; retain API/import/untouched model8|

The earlier configuration repair wrongly generalized empty state to all stored zero values. Parent's deeper running-source baseline caught that wrong hypothesis: explicit0 is preserved. The intermediate app `repaired-candidate-v1/`, wrong-hypothesis local PASSED receipts (`verify-pre-source-baseline-receipt.json` and `verify-intermediate-zero-hypothesis-receipt.json`) and corrected144-assertion final proof remain intact. This demonstrates why helper consistency/PASSED cannot substitute for accurate source semantics.

The phone repair is an **intentional behavior improvement**: actual source UI exposed pre-parent phone save, but parent observed persisted orphan phone rows with no association. Target drafts stay in the editor, survive failed parent validation, commit with the parent in one PostgreSQL transaction, and disappear on cancel. Existing-member direct phone save retains optional empty fields and immediate commit. Exact intermediate Mendix autocommit persistence parity is not claimed. This post-hoc scenario group does not change the parent's frozen74 denominator.

`bug-log.json` retains numbered triggers/fixes/retests. `harness-failures.json` and `HARNESS-RCA.md` separately preserve locator failures, a test wrapper import path problem, a loopback sandbox prerequisite, and evidence-file enumeration error. Parent-reported corrected runner concurrency/cache mistakes are not counted as app defects. Initial browser locator failures were not disguised as successful app assertions.

## Runtime and reproducibility

Target README supplies clean install/build/launch and all tests. `API-CONTRACT.md` supplies requests/responses and launch ports. Python uses pinned dependencies; Next uses the lockfile. Real native PostgreSQL14.18 runs in the owned evidence directory on loopback55436, with independent random test schemas; existing host PostgreSQL5432 was not modified. `DATABASE_URL`, `DB_SCHEMA`, `API_ORIGIN` and explicit optional `APP_TODAY` are configurable. No SQLite substitution or external coding worker was used. No commit, push, production account, publication or external message occurred.

MovieDB uses the source GET endpoint/query semantics, exact-title database dedup before pending batch commit, and only source-mapped title/overview/rating fields. Source API key is empty. Tests use an explicitly labeled local contract/failure stub; no key was invented and no live-provider acceptance is claimed. Fees remain independently entered values, rentals have optional associations and no invented date-order/availability rules, and full name derives literal first+space+last preserving whitespace.

## Skill/helper findings and qualification

The durable source helper supported start, refresh, read receipts, specification, design, checkpoints and final content-addressed verification. The documented checksum-verified read-only mxcli fallback was needed and worked for source security/settings/raw details absent from the typed catalog. Initial bootstrap needed VCS metadata in the owned copy; start correctly refused a nonempty target, so the Python venv was moved outside before starting. Neither limitation required changing original source/core.

Automatic platform tooling did not supply the legacy8 native build layout; parent independently obtained and ran exact-version source using native ARM Mono/JDK11. Implementation continued from raw source and retained runtime uncertainty until actual source observations arrived. Two particularly valuable future discovery prompts are legacy unset-vs-zero numeric semantics and unsaved parent/child save lifecycle. Local assertion reports cannot automatically establish that their expected values match the source; no validator should claim otherwise.

**Generic managed completion: NOT_RUN**. No explicit source governed host task/session link was supplied; none was invented. Independent parent final review is separate and pending. Excluded qualifications remain original UI visual parity, live external-provider acceptance, production authentication/security/deployment/cutover, and arbitrary Mendix compatibility. Source effective Security Off is preserved and disclosed. Python socket isolation proves the scoped HTTP boundary, not a universal OS network sandbox; PostgreSQL remains the required database dependency.

## Decimal source/UI follow-up and preserved intermediate

Parent exact source UI observation showed Fee input1.12345678 persists1.12, while direct source client writes retain8 digits. Independently re-read all ten relevant raw widgets in source-decimal-widget-format.json: Movie.Rating editor/grid and each of four Fee editor/grid fields use DecimalPrecision2, GroupDigitsfalse. Parent observed HalfUp ties1.125→1.13, -1.125→-1.13, ±0.005→±0.01. Target uses string/BigInt decimal formatting to avoid binary floating point rounding. Only edited input fields round on blur/save; an untouched precise API/import value displays2 but retains its stored8 on save. PostgreSQL/API/import scale is unchanged.

BUG007 initial actual-browser posthoc probe (initial-format-posthoc.json) failed1/1 assertion against exactly the initial11 manifest source files in a separate clean working build: expected1.12, actual1.12345678. The first repair exposed a real blur-following-field stale state overwrite, retained in format-browser.json; functional updates repaired it. A later DB probe read before Save completed, corrected by waiting for the editor to close (harness-only, retained). Final format3-browser and packed-format browser each pass34 actual assertions.

V2 immutable app/manifest, its134-assertion PASSED receipt, REPORT-v2.md and summary-v2.json remain intact. Parent reported V2 API58/58 and browser14/14 under the previous model-based precision expectation; these are explicitly pre-format-assessment results. Parent is rerunning unchanged initial and V3 against the same frozen denominator with corrected source-derived formatting expectations. Final independent rates remain pending here until the parent supplies them. Parent separately reports actual source core44/44 and localTLS provider9/9; neither is target assertion count or live-provider evidence.
