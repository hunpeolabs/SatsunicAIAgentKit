# Independent2.3.0 installed-consumer follow-up

No new concrete migration defect was found in this bounded follow-up. The final run passed **75 measured auditor assertions across11 cases**, using **48 migration CLI invocations plus1 CLI version check**, with zero failures. The final fixture run took10,416ms. This is a focused regression/consumer audit, not a blanket compatibility or production qualification.

Candidate tarball SHA256: `d66fa3c78cef991ac6288c1ad73612a08af81e5c3528e9c417937284fb0746f6`. Version2.3.0. The installed consumer's13 inspected migration/guidance/CLI/postinstall files match the tarball exactly; no mismatches. `summary.json` retains exact identities, counts and limitations. Previous audit under `/private/tmp/aak-migration-upgrade-independent-audit-20261206` remains untouched.

## Consumer installation and integration

A normal lifecycle-enabled install succeeded in the new owned Git project after the documented prerequisites were satisfied. Earlier attempts are preserved:

- A non-VCS directory was refused with a clear Git/SVN prerequisite before kit files were written.
- An empty Git project without a detected language was refused with instructions for foreground selection or AI_AGENT_KIT_LANGUAGES.
- Repeating actual npm install with `AI_AGENT_KIT_LANGUAGES=javascript` succeeded; native better-sqlite3 executed an in-memory query, the installed CLI reports2.3.0, governed bootstrap metadata records the owned project and explicit JavaScript selection, and the selected quality profile exists.

No global Git configuration, existing repository, business app or source was edited. The consumer lives entirely under this audit directory. Bootstrap/native dependency evidence is distinct from migration runtime qualification. Optional real Mendix reader activation/setup was not repeated on an actual source model in this follow-up; the prior independent audit and parent actual-source proof remain separate.

## Focused outcomes

| Boundary | Observed result |
|---|---|
| Count at2^53 and1e20 |Behavior report rejected; source/target stable|
| Fractional, zero, negative, string and null counts |Rejected|
| Missing declared cases |Overall completion failed even when individual reports/checks passed|
| Zero-exit process without report |Failed|
| Nonzero process with report |Failed|
| Reused report path |Refused; earlier PASS did not remain usable; fresh report paths recovered|
| Ignored coverage implementation checkpoint |Refused without mutating prior valid feature state|
| Declared source file deleted before verify |IMPLEMENTATION_FILES_MISSING; no runner executed|
| Application bytes changed by a check |targetStable=false; completion failed|
| Cited custom file outside normal model directories changed |SOURCE_EVIDENCE_CHANGED; gate refused|
| Analysis re-recorded after a PASS |Design, feature completion and verification invalidated|
| Installed CLI nodes/obligations views |Bounded rows, separate case requirements, oversized page refused|
| Correct fixture cases and fresh reports |Local CLI PASS recovered after each relevant repair|

The migration implementation delta inspected against the previous final RC is the assertion-count check changing to Number.isSafeInteger. State/analysis code and their previous checkpoint/trace fixes remain unchanged. This follow-up therefore exercised the changed counter boundary plus realistic CLI closure/recovery rather than rerunning unrelated platform suites or the entire prior1001-node matrix.

Reproduction: `audit-r2.mjs` uses the actual installed `dist/bin/ai-agent-kit.mjs` for every migration operation. Complete stdout/stderr is preserved under `run2/outputs/`, command inputs under `run2/inputs/`, and the index in `run2/command-index.json`. Result: `run2/audit-results.json`; positive proof: `run2/positive-receipt.json`.

The migration state/source are synthetic fixtures, including an explicitly non-Mendix placeholder MPR. The child Node runners execute real valid/invalid/rollback assertions and count each assertion call; behavior has4 assertion calls across3 named cases. Six category labels are fixture stand-ins, not claims of real browser/database or original Mendix equivalence. Negative tests intentionally corrupt report counts to test rejection. Those fields are not presented as true executed counts. The75 auditor assertions are counted independently by the harness and are not inflated with the child fixture counts.

## Preserved harness corrections

The first run recorded74 passing auditor checks, then Node24 rejected a boolean process.exitCode. A separate correction changed the child runner from counting3 named cases to counting all4 underlying assertion calls. A copied-path rewrite typo then failed before any assertions. The final run uses numeric exitCode, per-assertion counting and a separate output tree, and exits0. These are harness repairs, not package defects. Original logs/results remain intact; `harness-notes.json` documents them.

A no-op npm rebuild after npm had rolled back the failed language-unselected package install is also recorded. The successful recovery used actual npm install, not that no-op rebuild.

## Limits

This audit did not read parent no-kit controls, evaluator holdouts, repository tests or intended-answer artifacts. It did not mutate the earlier benchmark app/source or kit repository. It does not exercise every platform, filesystem race, malformed graph, host authority path, real model reader setup, original UI, external provider, or live release/registry. Node24/macOSarm64 only. Source graph completeness, authored unknown resolution, local retained-read provenance and whether a runner's assertions really cover its claimed semantics remain explicit non-authenticated limits, as documented in the prior audit. Passing structural counters is not proof of assertion quality or independent review.
