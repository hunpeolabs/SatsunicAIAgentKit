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
- Native Windows descendant process-tree cleanup remains outside this local
  qualification. POSIX group cleanup tests do not establish Windows Job Object
  semantics or safe cleanup after every parent/descendant failure pattern.
