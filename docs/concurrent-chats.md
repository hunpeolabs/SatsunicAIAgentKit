# Concurrent chats and separate merge requests

Describe work normally in each conversation. For a new writable chat task in a
Git repository with an initial commit, the work router automatically prepares a
private branch and linked worktree under `.ai-agent-kit/worktrees/`. Other chats
can continue, including when they change the same file. Existing tasks keep their
original workspace, recovery history and uncommitted work.

The returned execution directory is the task's working directory for edits,
commands, context and verification. Installed hooks resolve the conversation to
that directory. A file tool aimed at the original checkout receives an internal
retry instruction with the correct path. The agent handles that retry; the user
does not need to coordinate chats or select a workspace. Native host permissions
and existing approval guards remain in force. This routing is not an operating
system sandbox for arbitrary shell programs or third-party tools.

## Compare actual changes

The runtime compares exact Git snapshots, including staged, unstaged and
untracked changes, using temporary indexes. It does not stage or overwrite the
user's files. A real three-way merge checks whether the changes can be combined.
Git's built-in text and line-ending conversion supplies the comparison tree;
the original task-file bytes are also retained in the candidate fingerprint.
This allows independent CRLF edits to combine while detecting later byte changes.
Custom filters and merge drivers remain disabled. Native filesystem identity
recognizes equivalent case/short-name paths without treating distinct directories
on a case-sensitive filesystem as the same workspace.
Function names, signature changes, import/caller relationships and protected
contracts identify additional synchronization risks. Different function names
alone never prove semantic independence; unsupported source or missing dependency
coverage remains explicit in the result.

The agent uses these internal operations through the installed runtime:

```sh
node .ai/scripts/kit.mjs chats status
node .ai/scripts/kit.mjs chats compare --left TASK_A --right TASK_B
node .ai/scripts/kit.mjs chats sync --left TASK_A --right TASK_B
node .ai/scripts/kit.mjs chats coordinate --id TASK_A
node .ai/scripts/kit.mjs chats mrs --left TASK_A --right TASK_B
node .ai/scripts/kit.mjs chats delivery --id TASK_A
```

`sync` prepares a separate combined preview for compatible snapshots and runs
configured verification. Task branches remain separate. A textual conflict or
failed combined check requests bounded repair by the active agent. It does not
automatically ask the developer. Updated source invalidates the comparison and
verification; compare and check again after a repair.

With three or more active changes, completion checks the cumulative combination
once. Passing every pair alone is insufficient. Completed tasks retire from
coordination only when their exact clean branch is integrated or recorded as
delivered; resumed edits rejoin coordination.

Stop hooks have a time budget so coordination cannot hold a conversation
indefinitely. If that budget expires, the agent uses `chats coordinate` to finish
the full aggregate outside the hook budget, reusing exact cached previews and
checks. This command saves the complete report and returns a compact summary.
In Codex, expensive sync/coordination/delivery preparation runs as an owned local
verification job. The tool returns `RUNNING` immediately; the agent polls the
same operation while continuing independent work. The job runs the existing
runtime and pinned checks, never another model or a remote delivery operation.
Results are observations of that run; publishing still revalidates current
source and authority. Dead processes recover without stealing a live checker.
Reports above the ordinary JSON file limit use bounded Unicode-safe pages with
byte counts and SHA-256 hashes; the returned manifest explains reconstruction.
There is no monthly PR quota or fixed twenty-chat limit. Actual throughput still
depends on model/tool capacity, project checks and integration requirements;
1,000 PRs per month is a capacity target, not a measured guarantee.

Ask the user only when requirements contradict each other, a repair needs
authority beyond the task, or bounded repair cannot determine the correct
behavior. Continue unrelated work while a material decision is pending. Present
the actual conflict, a recommended choice and its consequence in one request.

## Keep one task per MR

Each task owns its branch, commits, verification and MR. Independent branches
target the original integration branch. If B needs A, the MR plan uses A's branch
as B's review base so B's diff contains its own increment. B waits for A; it is
not merged into A. After A merges, move only B's commits onto the updated target,
retarget B's MR, recheck its diff and rerun affected verification. Account for the
repository's merge strategy, including squash merges.

The comparison/MR plan never authorizes a push, PR/MR creation, merge, publication
or deployment. Use existing scoped delivery authorization and provider checks.
`chats delivery` adopts the task's existing clean, verified branch as a delivery
unit, including when another task changed the same file. It checks fresh
coordination before remote delivery. Its returned internal authorization and
publish operations use the existing `units` provider; the agent carries them out
only under the user's granted push/MR scope. Each task has its own stable unit,
branch, authorization and reconciled PR identity. A stacked task specifies its
prepared parent branch with `--base`; ancestry and the actual review diff must
match before adoption. No overlapping task code is automatically staged.
Creating two independent MRs from a shared dirty index is not supported: use the
prepared task worktrees so changes do not need to be guessed apart later.

## Recovery and limitations

Repeated intake/resume reuses the same owned workspace. An unowned existing
directory, changed branch, symlink, foreign repository or another session's task
is rejected with the relevant recovery action. Provisioning does not clear WIP,
copy unrelated local files or inherit a local approval record. Application dependencies
remain project-managed; missing dependencies are reported by real checks.

After a task completes and its exact delivery unit is recorded as merged or
closed, removing its worktree does not strand the conversation. The next task
starts with a new workspace while the previous binding and delivery history
remain available. Missing active workspaces, replacement paths and resumed
branches with new commits still require recovery; cleanup is never assumed.

Unborn repositories have no committed baseline to isolate. Existing single-chat
work continues there; create the ordinary initial project snapshot before
parallel writable tasks. Read-only help does not provision a workspace or start
verification. Source/installed-hook harness evidence does not certify every
native host version or arbitrary MCP integration.

Root-bound workflows retain their existing checkout and writer guard: Mendix
native models/migrations, product discovery or bound product contracts, and
configuration or verification commands containing absolute origin paths.
The router reports `ROOT_BOUND_TASK` with a reason instead of moving state or
running checks against the wrong code. Their approvals, recovery data and
existing workflow remain in place. Parallel isolated execution is available
when those workflow/tool bindings support the returned execution directory.

If an active isolated task receives a correction to use product discovery or
Mendix migration, `ROOT_BOUND_HANDOFF_REQUIRED` preserves its current routing and
work. Each chat retains one active task. A separate host-registered chat can
start the specialized task in the original checkout while the isolated task
continues. To reuse the same chat, complete its current task through normal
verification before starting the specialized task. The handoff message does not
switch conversations, complete a task or move its authority and recovery state.

Long-lived repositories retain authoritative policy, task ownership, delivery,
decision and execution records across control-history compaction. The first
checkpoint atomically marks the store as schema 2; earlier runtimes cannot safely
read it and reject it. Upgrade/restart all chats sharing that store before using
the checkpoint format. New runtimes read existing schema-1 stores directly;
there is no checkout or task reset. A downgrade after compaction needs a runtime
that understands these checkpoints, rather than deleting the control store.

See [implementation evidence](concurrent-chats-verification.md) for executed
scenarios, reproducible checks and qualification limits.
