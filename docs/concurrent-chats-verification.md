# Concurrent chat implementation evidence

**Summary:**

- New writable Git tasks use separate worktrees and branches. Overlapping work
  receives automatic comparison and combined checks, with one delivery unit and
  MR per task. See [behavior and compatibility](concurrent-chats.md).
- This report describes local source, installed-hook and packed-artifact checks.
  It is not a production deployment or a native-host certification.

**Requirements:**

- Admit independent chats, preserve staged/unstaged/untracked origin work and
  historical task ownership, and avoid asking the developer about routine overlap.
- Detect textual, function/signature and contract risks; verify the combined
  result, including three-way interactions; invalidate stale evidence.
- Preserve distinct MR diffs and scoped delivery authority, including stacked
  branches and changing/deleted peer history.
- Preserve model reasoning and useful delegation. No monthly PR quota is added.

**Solution:**

- The router prepares an owned workspace before new task edits. The active agent
  still implements and repairs behavior; the runtime checks exact snapshots and
  configured requirements at completion and delivery.
- Owned combined previews reuse current checks, recover dead jobs, and retain
  complete bounded diagnostics. Three or more changed tasks receive final
  aggregate verification rather than relying on pairwise success.

**Impact:**

- Ordinary committed Git projects can run writable tasks concurrently. Existing
  tasks, native permission prompts, approvals and specialized checkout bindings
  retain their prior authority and recovery paths.
- The first control-history checkpoint marks schema 2. New readers accept old
  stores; all chats sharing a compacted store need an upgraded runtime. Older
  readers reject the new format instead of misreading retained authority.

**Functions:**

- `prepareChatWorkspace`, `inspectChatSession` and the `work` entry route task
  ownership through hooks, context, verification and recovery.
- `analyzeChatChanges`, `syncChatChanges`, `syncChatGroup` and
  `coordinateChatTask` compare and verify current source.
- `prepareChatDelivery` and `deliverUnit` retain task-specific MR ancestry,
  verification, authorization and exact pushed commit identity.
- `runHostWorkJob` and `executeHostWorkJob` run local verification independently
  of the native hook timeout; they do not launch a model or publish remotely.

**Code:**

- Source snapshots use temporary Git indexes, immutable trees and real
  three-way merges. Custom Git hooks, merge drivers and filters do not execute
  during internal snapshot/preview operations.
- Raw task-file bytes and Git's built-in text/EOL representation are retained
  separately. Comparison uses the repository representation to avoid false
  CRLF conflicts; both identities invalidate stale evidence. Binary and `-text`
  files retain their configured representation.
- Shared history outside the MR destination requires bounded ownership evidence.
  Equality with a peer's current tip alone does not establish an independent diff.
- Retention checkpoints preserve authoritative projections and unknown event
  types, with nested event integrity checks and physical-chain validation.

**Changed Locations:**

- `src/chat-*.mjs`: ownership, analysis, previews, coordination, diagnostics and
  delivery; `src/cli.mjs`: internal agent operations.
- `src/host-work-bridge.mjs`, `src/host-work-job.mjs`,
  `src/delivery-evidence.mjs`: native receipts, verification jobs and timeouts.
- `src/team-control-store.mjs`: long-lived control history; existing context,
  hook, Mendix and delivery consumers are updated to respect execution ownership.
- `assets/enterprise-ai-agent-os/.ai/`: canonical agent guidance and hook adapters.
  `dist/src/` is regenerated from source.
- `test/chat-*.test.mjs`, `test/control-retention.test.mjs`,
  `test/workflow-integration-review.test.mjs`, `scripts/smoke-packed.mjs` and the
  harness inventory supply executable regression and installation checks.

**Business Rules:**

- One active task owner per conversation, one task branch/MR, and no implicit
  push, merge or publication authority. Same-file ownership is permitted across
  separate task worktrees.
- Technical overlap requests bounded agent repair. A material requirements or
  authority decision remains a user decision; passing local checks cannot supply it.
- Product/Mendix workflows tied to an exact checkout retain that binding.
  Starting one while another task remains active uses a separate registered chat;
  same-chat task replacement is not silently performed.

**Test Results:**

- Initial implementation evidence for branch commit `159d2ad`; the later CI
  repair and its separate verification boundary are described below.
- Environment: macOS (`darwin`, `arm64`), Node.js `v24.23.0`.
- Full regression: 1,061 tests, 1,037 passed, zero failed, 24 skipped in 747 seconds.
  The skipped native SVN cases require SVN/SVNadmin, which were unavailable.
  Native process inspection was enabled for the real orphan-cleanup cases.
- This broad run began before the last grouped-lock retention refinement. The
  final source and rebuilt runtime separately passed all 18 sync/aggregate cases,
  including receipt-write failure with a live child and successful-check cache
  recovery, with zero failures or skips. Only `src/chat-sync.mjs`, its generated
  counterpart and its regression file changed after the broad run began.
- Fourteen validation scripts passed: `lint`, `syntax`, `validate:capabilities`,
  `eval:pulse`, `eval:gate`, `eval:system-design`, `eval:team`, `eval:routing`,
  `eval:intent`, `eval:memory`, `conformance:adapters`, `evidence:verify`,
  `security:supply-chain` and `harness:inventory`. Lint (301 files) and syntax
  (285 files) passed again after the final source refinement. Inventory covers
  59 obligations and 70 test files; it is an inventory, not a native-host pass.
- Source and generated runtime bytes match. The final sorted content manifest
  for `src/`, `dist/src/`, `test/`, `assets/` and `scripts/` covers 1,559 files:
  SHA-256 `71b3f7c6ab19c7f97abbdd4f125cb4f046795214eafaaa647f4bb8590fe4d442`.
- `smoke:packed` passed on the final built runtime: cold npm installation,
  installed concurrent task branches, real combined arithmetic checks, two own
  MR diffs, preserved origin WIP, selective language expansion and npm upgrades.
  All seven nested npm-update/recovery scenarios passed using a local registry
  and synthetic archives. No package was published.

Reproduce from a clean checkout with dependencies installed for its Node ABI:

```sh
npm ci --no-audit --no-fund
npm run build
node --test --test-concurrency=4
node --test --test-concurrency=2 test/chat-sync.test.mjs test/chat-group-sync.test.mjs
npm run lint
npm run syntax
npm run smoke:packed
```

**Positive Cases:**

- Real Git tasks editing different functions in one file preserve origin WIP,
  run actual combined behavior checks, and prepare distinct MR diffs. Provider
  fixtures reconcile two separately authorized draft MR identities.
- Valid stacked delivery excludes the parent's changes. A parent remains
  deliverable when a closed child's branch and reflog have been deleted.
- Completed task cleanup permits a new task without losing the previous binding.
  Exact unchanged checks remain reusable across origin and owned chat roots.
- A thousand terminal historical workspace records retire from active coordination;
  resumed dirty work rejoins. More than 75,000 events across repeated compactions
  retain policy, ownership, in-flight authority and tamper detection.

**Negative Cases:**

- Wrong task/root, symlink, foreign repository, branch drift and unauthorized
  delivery attempts are rejected without overwriting WIP or calling a provider.
- Disjoint or pairwise-compatible changes with failing combined behavior cannot
  satisfy completion. Requirements or source drift invalidate prior checks.
- A child containing an earlier peer commit cannot publish that code as its own
  independent MR, even after the peer advances or its recorded branch is removed.
- Missing prerequisites and unavailable output remain explicit. A saved result
  cannot grant current delivery authority or justify rerunning checks just to
  recover missing output.

**Coverage:**

- Scenario coverage includes real Git, SQLite, subprocesses, installed adapters,
  native receipt protocols and npm archives. Code coverage was not measured.
- Native SVN cases, Linux/Windows execution of this patch, every host/MCP version,
  licensed Mendix behavior and live remote MR creation are not qualified here.
  Provider fixtures and source checks do not establish those results.
- The thousand-record test is historical coordination coverage, not a benchmark
  of 1,000 completed PRs per month. Throughput and defect rates remain unmeasured.

**Review Focus:**

- Independent agent reviews exercised MR-history contamination, stale delivery
  authority, archived session recovery, orphan job ownership, aggregate source
  drift and task-handoff instructions. Confirmed findings received regressions.
- The final focused review confirmed closure of the receipt-persistence lock
  exception; it found no further material issue in the inspected paths.
- The review is local engineering evidence. It does not substitute for a signed
  repository-trusted production review, release qualification or deployment checks.

**Risks / Follow-up:**

- Symbol/dependency scans are advisory; arbitrary semantic equivalence is not
  proven. Project checks and review must cover the behavior being changed.
- Native permissions and OS process isolation remain host responsibilities.
  Arbitrary detached daemons, external tool behavior and all platform process-tree
  semantics are outside the local qualification claim.
- Upgrade all chats sharing a store before checkpoint compaction; do not erase
  the store to downgrade. No package version, dependency or release is changed.

**CI repair follow-up:**

- Run `47742972753` tested merge commit `374be338` with the same source tree as
  branch commit `159d2ad`. Windows Node 22/24 failed the installed comparison
  assertion (`UNKNOWN`); its old assertion omitted the reason. Node 24 Linux's
  full test command reached its 600-second limit while tests were still
  progressing. Node 20/22 canonical checks and release reference workloads passed;
  subsequent canceled jobs and gate failures are not independent source failures.
- Real filesystem-alias regressions reproduce incorrect root rejection, preview
  ownership collisions and hook/session lookup failures. Native filesystem
  identity fixes these without changing existing session keys or selecting an
  ambiguous binding. Completed workspace archival also preserves aliased origin
  history after its owned worktree is removed. Foreign roots and unsafe paths
  remain rejected.
- Real CRLF fixtures reproduce false merge conflicts and protected-input mismatch
  after Git checkout conversion. Separate raw/comparison snapshots retain exact
  byte drift, while new owned checkouts restore only LF/CRLF-equivalent inputs
  from their exact trusted hashes. Changed check behavior is never restored or
  repinned. Git executable modes remain intact when `core.filemode=false`.
- The installed-package fixture now compares dirty CRLF edits before committing,
  then runs real combined checks and verifies two distinct MR diffs. Failures
  include the complete comparison reason. CI's complementary full-test partitions
  preserve all test discovery and the original per-command limits; see
  [CI policy](ci-pipeline.md).
- An exploratory suite overlapped implementation edits and produced two process
  lock failures: its loaded parent and new worker used different fingerprint
  formats. Both cases passed when rerun on the same source. Only verification
  performed after source freeze is suitable for the final repair handoff.
- A subsequent frozen canonical run passed packed installation and every other
  check, but exposed two additional failures in its first test partition. A real
  receipt race captured the clock before a concurrent hook published its result;
  legitimate atomic replacement could also collide with inode inspection. Read
  retries are bounded to safe atomic replacements, and receipt freshness is
  checked after reading without extending the existing 30-second lifetime.
  Malformed timestamps, unsafe links and mismatched identities remain rejected.
- The other frozen-run failure was fixture cleanup: it signaled a numeric process
  group again after explicitly proving that group no longer existed. Cleanup now
  skips only that already-confirmed case; active cleanup errors still fail.
  The two test partitions completed in about 315 and 313 seconds, below their
  unchanged 600-second command limits. These diagnostics alone are not a passing
  final qualification; rerun all required checks after the repair.
- The repair inventory maps 71 test files to the same 59 obligations. Receipt
  race regressions also passed on local Node 20, 22 and 24; these local runtime
  checks do not substitute for native Linux or Windows execution.
- Run `47754721048` at repair commit `8d141c7` passed all three Linux canonical
  jobs, six installed-package smokes, three frozen-archive smokes, reference
  workloads and both native SVN jobs. macOS/Node 22's full suite passed;
  macOS/Node 24's full suite had one cleanup failure among 1,095 tests, with
  1,069 passed and 25 skipped. Four matrix cancellations and two downstream
  gate failures followed; those are not six additional source failures.
- A native Darwin reproduction confirmed that a zombie-only group can report
  `EPERM` before reaping, then `ESRCH` afterward. Apple's pinned
  [XNU implementation](https://github.com/apple-oss-distributions/xnu/blob/f6217f891ac0bb64f3d375211650a4c1ff8ca1ea/bsd/kern/kern_sig.c#L1607-L1621)
  explains this behavior. The fixture now waits within its existing bound after
  one successful termination, accepts only `ESRCH` as disappearance, and retains
  both body and cleanup failures. Runtime ownership remains conservative on
  `EPERM`. The old cleanup masked the original assertion, so that CI log alone
  cannot establish its exact first failing line.
- The test-only follow-up passed all 16 chat-sync cases, four simultaneous
  successful-group fixture copies, and the transient/persistent `EPERM`
  regression on local Node 20, 22 and 24. Lint, syntax and inventory passed.
  Runtime and generated runtime bytes remain unchanged from `8d141c7`; the
  native full matrix must qualify the final follow-up commit separately.
- Run `47759847053` passed all three macOS full suites, including the repaired
  Darwin fixture, and all six platform package smokes. Linux/Node 24 timed out
  both test partitions at 600 seconds while their tails still showed passing
  cases; its other 18 canonical checks passed. No assertion failure or actual
  CPU-capacity measurement is present in that timeout log. An initial frozen
  two-worker candidate passed all 20 local canonical checks, but its partitions
  took 508.631 and 583.738 seconds, leaving only 16.262 seconds in the latter.
  Four complementary built-in partitions now retain two-file concurrency and
  require all four current receipts. Discovery, assertions, each 600-second
  command limit and the complete 25-minute deadline remain unchanged. Capacity
  diagnostics record the actual runner. Four partitions reduce per-command
  exposure, not total work; their complete measured qualification is separate.
- The same run's Windows/Node 22 full suite completed 1,096 tests in 2,534
  seconds: 1,044 passed, 35 failed and 17 skipped. Two other Windows matrix jobs
  were canceled afterward. The failures include real runtime portability gaps
  as well as invalid fixture assumptions; they are not a GitHub service outage.
- A real `core.autocrlf=true` fixture reproduced Git reporting exact restored
  pinned LF bytes as dirty, although their canonical blob was unchanged. Owned
  setup/preview recovery now invalidates only existing index-entry stat data
  under Git's index lock. It requires identical staged blobs, modes, visible
  flags and cached diffs before publication, preserving intent-to-add and
  concurrent staged work. Origin indexes, configuration, attributes and normal
  registered-task resumes are not modified.
- Configuration inspection compares verified filesystem ancestry for absolute
  paths, including aliases embedded in command arguments. Prefix lookalikes
  remain independent. Ordinary multiline TOML and the hosts' supported JSONC
  forms stay usable without rewriting their configuration; unsupported or
  over-budget references retain the existing root instead of silently changing
  execution context.
- Receipt and coordination-state writers retain the old file while retrying
  Windows sharing errors for at most one second. They never unlink the target;
  exhausted publication and cleanup errors remain observable. Microsoft's
  [file replacement guidance](https://learn.microsoft.com/en-us/windows/win32/fileio/moving-and-replacing-files)
  describes the sharing constraints on open destination files.
- Fixture portability repairs preserve their failure assertions: unsafe newline
  names enter an immutable Git tree without requiring an invalid Windows file;
  native path spellings and original checkout bytes are compared correctly;
  installed Claude Stop uses its configured timeout; Windows supervisor death
  requires proof that the old executor and check are gone before a replacement
  generation is accepted. These repairs require final frozen and native checks.
- Native Windows descendant process-tree cleanup remains outside this local
  qualification. POSIX group cleanup tests do not establish Windows Job Object
  semantics or safe cleanup after every parent/descendant failure pattern.
- Run `47775863977` at `427f7f2` passed all three Linux canonical jobs (22
  required checks each), all three macOS full suites, six platform package
  smokes and all three frozen-archive smokes. Windows/Node 22 passed 1,103
  tests with 17 platform skips and one failure; all earlier Windows failure
  clusters passed. Its remaining failure occurred before supervisor termination:
  the fixture read a missing check-start marker after an arbitrary ten-second
  wait. A `RUNNING` receipt includes preparation and does not promise that the
  check body has started. That log contains no saved job-state diagnosis, so it
  cannot distinguish slow preparation from an early runtime prerequisite error.
  Two Windows cancellations and two downstream gate failures were consequences
  of this one failure, not additional independent defects.
- The follow-up fixture observes the exact recorded generation through its
  existing policy-derived deadline. Premature terminal states and dead owners
  fail with request, state, result and log diagnostics. A controlled eleven-second
  readiness delay runs within the original 31-second check lifetime, exercising
  the old ten-second assumption without extending its 45-second command budget.
  Immediate append-only spawn records retain the no-duplicate assertion even
  before readiness. Windows replacement still requires confirmed old process
  death, a new nonce and a live replacement check. Completion uses the final
  owner-exit state so a later output failure cannot be overwritten as success.
  This is a test synchronization repair; runtime behavior and job budgets are
  unchanged and require qualification on the final native matrix.
- Run `47786909811` at `002ab05` passed all 22 canonical checks on Linux/Node
  20 and 22. Linux/Node 24 failed its aggregate 1,500-second deadline, rather
  than an assertion or an individual 600-second command limit. Its first three
  required test partitions passed in 350.227, 530.362 and 420.774 seconds; the
  fourth received only 188.378 seconds before the remaining budget expired.
  The runner reported four available/logical CPUs and the pinned two workers.
  The diagnostic cannot claim the unexecuted checks passed.
- The CI-only follow-up gives canonical handoff 40 minutes and aligns its Linux
  job and harness handoff wrapper at 45 minutes. It preserves all four required
  receipts, discovery, assertions, two workers, individual limits and execution
  order. Reference wrappers remain at 30 minutes. Shared bounded constants,
  execution metadata and job-specific containment guards prevent a shorter
  outer limit from silently replacing the aggregate deadline. This adds measured
  headroom, not a guarantee that every check can consume its individual maximum;
  expiry still blocks incomplete work. Generic verification/model policies and
  user authority are unchanged. The final candidate needs its own qualification.
- The same run's macOS/Node 24 full suite passed the delayed-readiness observer
  but failed another fixture's final cleanup with `kill EPERM`. Its finalizer
  signaled recorded worker/supervisor groups again and could replace an earlier
  body failure. The log therefore does not establish whether the descendant's
  startup or exit assertions completed. Windows suites were canceled by the
  platform matrix before reaching the async lifecycle cases, so those canceled
  logs do not qualify the Windows replacement branch.
- The workflow fixtures now retain a ledger per owned generation and process
  target. Only `ESRCH` proves exit; transient `EPERM` remains pending within the
  bounded wait, persistent denial fails, and retired identities receive no more
  probes or signals. Cleanup deduplicates state snapshots and preserves both an
  assertion failure and a cleanup failure. The descendant-specific cases prepare
  their immutable preview before job admission, then observe the exact recorded
  12-second deadline with diagnostics instead of unrelated startup polls. Their
  real 1.5-second timeout, live-child proof, strict exit proof and no-duplicate
  assertions remain. The preceding 31-second case still exercises cold preview
  creation. None of these fixture changes modifies runtime cleanup authority.
- Run `47796631801` at `b740089` completed all 1,125 macOS/Node 24 tests:
  1,099 passed, 25 were platform skips, and one publication-fixture test failed.
  All ten selected cleanup/async cases passed, including both descendant cases.
  The failing fixture copied the workflow contract without its new budget
  module; a local reproduction confirmed `ERR_MODULE_NOT_FOUND` before any
  publication assertion ran. The follow-up copies the complete dependency,
  reports subprocess diagnostics, and requires every weakened-publication
  mutation to fail through an assertion. It changes no publication authority
  or runtime behavior. The final commit still requires its own native matrix.
- Run `47799802335` at `74cc4de` passed all three Linux canonical jobs, all
  three macOS full suites, all six platform packed smokes, all three frozen
  archive smokes, references and SVN. Each Windows platform job was canceled
  at its 60-minute outer limit. Packed smoke consumed 11.2–13.4 minutes, leaving
  only 45–49 minutes for the still unfinished source suites. Their logs contain
  no assertion failure or completed workflow async-lifecycle result, so those
  branches remain unqualified. The last completed `product-flow` test does not
  establish a hang: an earlier eight-minute, eighteen-second output gap was
  followed by further passing output, and Git warning activity continued in
  the canceled run.
- Across 287 matching tests longer than one second in an earlier Windows run,
  median current/earlier duration ratios were about 1.6 on each runtime. The
  same-Node-22 comparison used Node 22.23.5, npm 10.9.9 and image
  `20261129.381.1`; hardware capacity was not logged. Scaling the earlier
  completed 40.093-minute suite by its 1.617 ratio suggests about 65 minutes
  for the full suite, or roughly 77–78 minutes including packed smoke and setup.
  This is an extrapolation from matched tests, not a completed current suite
  or proof that host contention caused the slowdown.
- The follow-up changes only full platform containment from 60 to 90 minutes;
  focused development remains at 25 minutes. Shared CI constants and the exact
  platform-job guard reject missing, old, shorter, longer or altered-focused
  limits without borrowing another job's budget. An inline builtin diagnostic
  logs Node/libuv, OS, architecture, available parallelism and logical CPUs
  before smoke. `npm test`, its default scheduling, individual check budgets,
  all six packed smokes, archive gates and runtime/model authority remain
  unchanged. Ninety minutes is bounded measured headroom, not proof that the
  Windows suites or their lifecycle branches complete; the final head still
  requires its own native qualification.
- Run `47812060757` at `1ab02a1` completed the Windows/Node 24 source suite:
  1,108 passed, 18 were platform skips and one fixture after-hook failed among
  1,127 tests. The main delayed-readiness, supervisor-death and replacement
  case passed. The alias background-job fixture instead reached its temporary
  directory removal with `EPERM`; Windows/Node 20 independently reported
  `EBUSY` removing the same fixture's owned worktree before matrix cancellation.
  These errors do not establish a runtime coordination failure. The fixture
  accepted `COMPLETED` without observing owner exit, although that result is
  intentionally available before executor and supervisor termination.
- The two affected compatibility fixtures now retain the exact full job key,
  nonce, saved request identity and process ledger. Successful bodies require
  natural strict `ESRCH` before directory teardown, or before the installed
  receipt test rewrites its synthetic unavailable-output state. Failure paths
  clean only their recorded owners and preserve primary and cleanup errors.
  No filesystem error is ignored or retried into success. An IPC-controlled
  real worker exposes completion while still holding its working directory;
  a handshake proves the exit observer remains pending until release. A second
  real-worker case checks cleanup after a preserved assertion failure. These
  are fixture lifecycle repairs; runtime observation semantics, process
  authority and CI budgets remain unchanged. Local native checks do not replace
  qualification of this final change on Windows.
- Run `47840246943` at `ca45976` completed the Windows/Node 20 source suite:
  1,110 passed, 18 were platform skips and one of 1,129 tests failed. Both
  repaired compatibility fixtures and the main replacement case passed. The
  new forced-termination regression reached strict numeric `ESRCH`, then
  immediately failed its own working-directory removal with `EBUSY`. It had
  not awaited the owned `ChildProcess` resource boundary. The log does not
  identify the exact remaining lock holder. Node distinguishes
  [`close` from process exit](https://nodejs.org/api/child_process.html#event-close),
  and Microsoft's
  [termination contract](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-terminateprocess)
  describes asynchronous termination, pending I/O and retained process handles.
- The held-child fixture now captures close/error events immediately at spawn,
  caches early events without an unhandled rejected promise, and starts a
  bounded five-second resource wait only when observed. An early error remains
  pending until close; a missing-close deadline retains that error too. Natural
  and forced paths retain strict numeric exit proof and additionally require actual close
  and disconnected IPC before removal. Natural exit must report zero; forced
  termination requires one owned signal attempt and platform-aware exit evidence
  that rejects the worker's watchdog exit. Final cleanup
  preserves primary and close failures together. Controlled-emitter tests keep
  cleanup pending after numeric absence and an `exit` event until `close`, and
  check a missing-close deadline, early errors and primary-error preservation.
  The filesystem removal remains a real assertion without retries or ignored
  errors. This closes a fixture resource-lifecycle gap, not a demonstrated
  runtime coordination defect; the final Windows qualification remains required.
