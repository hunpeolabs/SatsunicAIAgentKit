# Independent Lackluster Video migration forward-test

The independent rebuild is implemented in Next.js, Python and actual PostgreSQL. The frozen repaired candidate passed **194 executed local assertions, zero failures, zero skipped**, through the exact packed AI Agent Kit2.2.0 CLI, in eight checks spanning all six categories. This is local execution evidence, not a self-signed independent review or a general Mendix compatibility claim. Parent independent final assessment is pending; no evaluator/holdout source or ground truth was read by this implementation agent.

Target: `/private/tmp/aak-complex-video-target-20261206`.
Immutable repaired source: `repaired-candidate-v5/`, frozen **2026-12-06T04:36:41.444113+00:00**.
Snapshot aggregate SHA256: `aed3bd021eeff924e16add49fab0d76ebec4a7fe56881293ae08ded50ba8447a` (SHA256 of sorted JSON path-to-SHA manifest). Local helper candidate fingerprint: `32f4e7a861447981e0edddd254c7fde2e631342802c0cee5b6eeba983ff542c5`; contract fingerprint: `189fa1296d2fd4283a41c003955c573ab487ee716c40a233c1fc9fd6dc665122`. These hash schemes intentionally differ; both exact manifests/receipts are retained.

Elapsed to first runnable immutable candidate: **726.18 seconds**. Elapsed to final repaired immutable candidate: **4355.67 seconds (72m35.67s)**, including dependency/bootstrap work, source discovery, waiting for actual source observations, implementation, failure loops and verification. `started.txt` retains the initial epoch; both snapshot manifests retain exact timestamps. Source semantics from parent actual runtime are clearly distinguished from implementation-agent local tests.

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
| Final literal-search boundary |39/39 assertions|Source literal percent/underscore/backslash across all Contains columns and generic searches; typed SQL and combined filters|
| Final draft-phone API/DB |10/10 assertions|Validation retry, linked commit, injected second-child failure and complete rollback/retry|
| Final authorization boundary |5/5 assertions|Source Security Off explicitly preserved, no invented role enforcement; server integrity checked|
| Final actual browser |45/45 assertions|Chrome, responsive UI, forms, failure/recovery, staged phones and cancel without orphan|
| Final database |7/7 assertions|Backend restart persistence and injected update rollback/retry|
| Final independence |7/7 assertions|Python source HTTP sockets denied, local business flows and labeled provider stub rerun|

`verify-mobile-final-receipt.json` is the final exact packed CLI receipt, checked at **2026-12-06T04:36:12.318Z**. It reports sourceStable=true and targetStable=true. Assertion counts come from executed reports. `packed-mobile-final-readback.json` retains package/CLI/tarball hashes.

| Defect | Initial observed behavior | Repair and retained regression |
|---|---|---|
| BUG001 |Movie/rental UTC-midnight values serialized on prior local calendar day; UI sliced prefix|Normalize response timestamps UTC; API/date/browser checks|
| BUG002 |Malformed provider result `[valid,null]` returned unhandled500|Validate provider envelope/items, structured502 and atomic writes|
| BUG003 |Initial UI/API omitted original per-attribute filters|Restore all source contains/equality filters with typed parameterized queries|
| BUG004 |New configuration seeded0, actual legacy source startup produced10|Represent unset NULL separately, startup fills NULL10; explicitly saved0 remains0, including restart|
| BUG005 |Signed32 source config field accepted2147483648|Signed32 range validation and PostgreSQL integer; immutable-initial probe retained|
| BUG006 |Phone entry unavailable until new member saved|Stage drafts before save; parent+phones commit atomically; cancellation discards drafts|
| BUG007 |Movie/Fee UI ignored source DecimalPrecision2 while model supports8|Round edited UI inputs and format grids2; retain API/import/untouched model8|
| BUG008 |SQL ILIKE treated source literal percent/underscore as wildcards|Escape backslash/percent/underscore in all Contains and generic search pattern bindings|
| BUG009 |Mobile table compressed titles into3-5character strips|Readable column minimums inside labeled keyboard-scrollable container; reach Edit/Delete|
| BUG010 |Missing default favicon produced browser404|Local LV SVG app icon loads; unexpected console errors remain failures|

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

## Literal Contains follow-up and current frozen candidate

After V3/144 local assertions passed, the parent actual source runtime proved literal percent and underscore Contains matching, while immutable targetV2 treated them as SQL wildcards. Initial and V3 shared the same unescaped bindings. BUG008 now escapes backslash, percent and underscore before parameterized ILIKE; typed equality filters remain unchanged. Parameterization prevents SQL injection but by itself does not preserve Contains literal semantics.

Own initial-literals-posthoc.json fails at the13th executed assertion against unchanged initial app bytes: literal percent on movie title returns too many rows. Final literal-search.json executes39 passing assertions across every original member/movie string Contains column, member/movie/phone generic search, each special character, case behavior, SQL punctuation and combined filters. This is a post-hoc boundary family outside frozen74. V3 manifest/app, its144-assertion local PASSED receipt, REPORT-v3.md and summary-v3.json remain intact. Final packed verify-literal-receipt.json passes183 assertions across eight checks and all six categories; parent independent final assessment of V4 remains pending.

Skill-discovery improvements identified by this independent test are concrete: distinguish legacy numeric unset from stored zero; inspect UI widget formatting separately from model precision; translate literal Contains rather than blindly using SQL patterns; inspect unsaved parent/child lifecycle and record intentional fixes to observed source bugs; qualify exact-version source runtime/provider stubs separately from target checks. These are findings for the parent to consider, not changes made to the shared skill/core by this agent.

## V5 mobile qualification and owned preview reset

Parent independently reported V4 API58/58 and browser14/14 passing, then visual mobile inspection identified BUG009. Own extra probe against unchanged V4 styles failed readability at35 executed assertions; before screenshot shows titles broken into character strips. V5 gives movie title at least240px, sensible column minimums, contained horizontal scrolling, a visible mobile hint and labeled focusable region. Phone grids are contained too. At390x844 actual Chrome verifies ArrowRight scroll, both Edit/Delete within the scrolled container viewport, and Edit opens the correct movie. At1440x1000 the full movie table fits; desktop and mobile page widths remain contained.

Expanded console QA exposed BUG010: a default favicon404. The first full mobile packed attempt honestly reports NOT_READY with193 assertions and one console failure (verify-mobile-receipt.json). Diagnostic logs and read-only old-preview favicon404 are retained. A local SVG app icon fixes the asset; final45 browser assertions check icon200, page identity, meaningful content, visible screenshots, interactions, no page errors, and console messages limited to deliberately exercised422 validation/502 provider failures. Final packed mobile verification passes194 assertions across all six categories. No failed result was overwritten.

Browser plugin not available; existing Playwright1.58.2/installed Chrome used under the frontend-testing-debugging skill. Mobile-qa.md records the QA matrix, interaction path, commands and screenshot gallery. Screenshots were actually inspected at both viewports. V4 app/manifest and183-assertion receipt remain unchanged; V5 independent parent assessment is separate and pending.

Parent disclosed that its first V4 browser launch omitted runtime API_ORIGIN and hit the owned preview8858, contaminating only video_preview_final. With explicit parent authorization, only that schema's six named tables were reset, without CASCADE: prior member1/phone1/movie2/rental1/fee1 became0, singleton configuration10 retained. No evaluator schema was touched. preview-reset-receipt.json and PARENT-HARNESS-008 preserve the error/correction. Runtime API_ORIGIN must be set explicitly for isolated assessments.

Parent actual source case probe also confirms the retained case-insensitive matching: wildprobe/WILDPROBE/WildProbe all match mixed-case titles; literal percent/underscore only their literal records. No case behavior app change was needed. Elapsed V5 wall time includes the parent independent assessment waits and this later UX follow-up; it is not active coding time. V4 business implementation froze after3287.57 seconds, V5 after4355.67 seconds.
