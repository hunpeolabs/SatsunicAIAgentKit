import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { analyzeChatChanges, planChatMergeRequests } from "../src/chat-change-analysis.mjs";

const code = `export function calculateTotal(value) {
  const discount = 0;
  const original = value;
  const bounded = original;
  const rounded = bounded;
  const subtotal = rounded;
  const tax = 1;
  return subtotal - discount + tax;
}

export function calculateShipping(value) {
  const rate = 2;
  return value * rate;
}
`;
const git = (root, ...args) => execFileSync("git", ["--no-optional-locks", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" }, stdio: ["pipe", "pipe", "pipe"] }).trim();
function fixture(t, configuration = {}) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "aak-changes-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const root = path.join(parent, "repo"), left = path.join(parent, "left"), right = path.join(parent, "right");
  fs.mkdirSync(root); git(root, "init", "-q", "-b", "dev");
  git(root, "config", "user.name", "Harness"); git(root, "config", "user.email", "harness@invalid.local");
  for (const [key, value] of Object.entries(configuration)) git(root, "config", key, String(value));
  fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\n");
  fs.writeFileSync(path.join(root, "order.mjs"), code);
  fs.writeFileSync(path.join(root, "other.mjs"), "export function other(value) { return value + 1; }\n");
  fs.writeFileSync(path.join(root, "package.json"), '{"name":"fixture","version":"1.0.0"}\n');
  git(root, "add", "."); git(root, "commit", "-qm", "fixture");
  const base = git(root, "rev-parse", "HEAD");
  git(root, "worktree", "add", "-qb", "chat-a", left); git(root, "worktree", "add", "-qb", "chat-b", right);
  const options = { target: root, base_ref: "dev", left: { execution_root: left, base_commit: base, branch: "chat-a", task_id: "A" }, right: { execution_root: right, base_commit: base, branch: "chat-b", task_id: "B" } };
  return { root, left, right, options, edit(side, file, before, after) { const absolute = path.join(side, file); fs.writeFileSync(absolute, fs.readFileSync(absolute, "utf8").replace(before, after)); } };
}
function independentChanges(f) { f.edit(f.left, "order.mjs", "discount = 0", "discount = 3"); f.edit(f.right, "order.mjs", "rate = 2", "rate = 5"); }
function state(root) {
  const index = git(root, "rev-parse", "--path-format=absolute", "--git-path", "index");
  return { head: git(root, "rev-parse", "HEAD"), refs: git(root, "show-ref"), index: fs.readFileSync(index).toString("hex"), diff: git(root, "diff", "--binary", "HEAD"), status: git(root, "status", "--porcelain=v1", "--untracked-files=all") };
}

test("independent function edits in the same file combine without a workspace or human block", t => {
  const f = fixture(t); independentChanges(f);
  const report = analyzeChatChanges(f.options);
  assert.equal(report.status, "INDEPENDENT", JSON.stringify(report));
  assert.equal(report.merge.status, "CLEAN"); assert.equal(report.human_required, false);
  assert.deepEqual(report.files.left[0].symbols, ["calculateTotal"]);
  assert.deepEqual(report.files.right[0].symbols, ["calculateShipping"]);
  assert.deepEqual(report.overlaps[0].symbols, []);
  const combined = git(f.root, "show", `${report.merge.tree}:order.mjs`);
  assert.match(combined, /discount = 3/); assert.match(combined, /rate = 5/);
  assert.equal(report.evidence.semantic_independence_proven, false);
  assert.equal(report.evidence.requires_combined_validation, true);
});

test("committed independent edits preserve snapshot identity through filesystem case aliases", t => {
  const f = fixture(t, { "core.autocrlf": true, "core.filemode": false });
  const alias = f.left.toUpperCase();
  if (!fs.existsSync(alias)) { t.skip("This filesystem does not resolve case aliases; the case-sensitive distinction is tested separately."); return; }
  independentChanges(f);
  for (const side of [f.left, f.right]) { git(side, "add", "order.mjs"); git(side, "commit", "-qm", "independent committed behavior"); }
  const before = [f.root, f.left, f.right].map(state);
  const original = analyzeChatChanges(f.options);
  assert.equal(original.status, "INDEPENDENT", JSON.stringify(original));
  const aliased = analyzeChatChanges({ ...f.options, target: f.root.toUpperCase(), left: { ...f.options.left, execution_root: alias }, right: { ...f.options.right, execution_root: f.right.toUpperCase() } });
  assert.equal(aliased.status, "INDEPENDENT", JSON.stringify(aliased)); assert.equal(aliased.merge.status, "CLEAN");
  assert.equal(aliased.evidence.candidate_fingerprint, original.evidence.candidate_fingerprint);
  assert.equal(aliased.merge.tree, original.merge.tree);
  assert.deepEqual([f.root, f.left, f.right].map(state), before);
  const duplicate = analyzeChatChanges({ ...f.options, right: { ...f.options.left, execution_root: alias } });
  assert.equal(duplicate.status, "UNKNOWN"); assert.match(duplicate.evidence.reason, /Separate candidate worktrees/);
});

test("case-sensitive worktree names remain distinct directory identities", t => {
  const f = fixture(t), sibling = path.join(path.dirname(f.left), "LEFT");
  if (fs.existsSync(sibling)) { t.skip("This filesystem resolves the sibling name to the existing worktree."); return; }
  git(f.root, "worktree", "add", "-qb", "chat-c", sibling);
  f.edit(f.left, "order.mjs", "discount = 0", "discount = 3"); f.edit(sibling, "other.mjs", "value + 1", "value + 2");
  const result = analyzeChatChanges({ ...f.options, right: { ...f.options.right, execution_root: sibling, branch: "chat-c" } });
  assert.equal(result.status, "INDEPENDENT", JSON.stringify(result)); assert.equal(result.merge.status, "CLEAN");
});

test("built-in EOL conversion combines independent dirty CRLF edits and retains exact raw source trees", t => {
  const f = fixture(t, { "core.autocrlf": true }); independentChanges(f);
  const before = [f.root, f.left, f.right].map(state);
  const leftBytes = fs.readFileSync(path.join(f.left, "order.mjs")), rightBytes = fs.readFileSync(path.join(f.right, "order.mjs"));
  assert.ok(leftBytes.includes(Buffer.from("\r\n"))); assert.ok(rightBytes.includes(Buffer.from("\r\n")));
  const report = analyzeChatChanges(f.options);
  assert.equal(report.status, "INDEPENDENT", JSON.stringify(report)); assert.equal(report.merge.status, "CLEAN");
  for (const [snapshot, bytes] of [[report.evidence.left, leftBytes], [report.evidence.right, rightBytes]]) {
    assert.deepEqual(execFileSync("git", ["show", `${snapshot.tree}:order.mjs`], { cwd: f.root }), bytes);
    assert.notEqual(snapshot.tree, snapshot.comparison_tree);
    assert.equal(git(f.root, "rev-parse", `${snapshot.synthetic}^{tree}`), snapshot.comparison_tree);
  }
  const merged = execFileSync("git", ["show", `${report.merge.tree}:order.mjs`], { cwd: f.root });
  assert.equal(merged.includes(Buffer.from("\r\n")), false);
  assert.match(merged.toString(), /discount = 3/); assert.match(merged.toString(), /rate = 5/);
  assert.deepEqual([f.root, f.left, f.right].map(state), before);
});

test("Git-clean raw EOL drift in committed task changes invalidates the snapshot fingerprint", t => {
  const f = fixture(t, { "core.autocrlf": true }); independentChanges(f);
  for (const side of [f.left, f.right]) { git(side, "add", "order.mjs"); git(side, "commit", "-qm", "independent committed behavior"); }
  const first = analyzeChatChanges(f.options); assert.equal(first.status, "INDEPENDENT", JSON.stringify(first));
  const file = path.join(f.left, "order.mjs"), raw = fs.readFileSync(file, "utf8");
  assert.ok(raw.includes("\r\n")); fs.writeFileSync(file, raw.replaceAll("\r\n", "\n"));
  assert.equal(git(f.left, "diff", "HEAD", "--", "order.mjs"), "", "Git's repository representation ignores this EOL-only drift");
  const changed = analyzeChatChanges(f.options); assert.equal(changed.status, "INDEPENDENT", JSON.stringify(changed));
  assert.equal(changed.merge.tree, first.merge.tree); assert.equal(changed.evidence.left.comparison_tree, first.evidence.left.comparison_tree);
  assert.notEqual(changed.evidence.left.tree, first.evidence.left.tree);
  assert.notEqual(changed.evidence.candidate_fingerprint, first.evidence.candidate_fingerprint);
});

test("explicit non-text attributes preserve raw EOL content instead of silently normalizing it", t => {
  const f = fixture(t, { "core.autocrlf": true });
  fs.writeFileSync(path.join(f.root, ".gitattributes"), "*.mjs -text\n"); git(f.root, "add", ".gitattributes"); git(f.root, "commit", "-qm", "preserve source bytes");
  const base = git(f.root, "rev-parse", "HEAD");
  for (const side of [f.left, f.right]) { git(side, "reset", "--hard", base); fs.writeFileSync(path.join(side, "order.mjs"), code.replaceAll("\n", "\r\n")); }
  f.options.left.base_commit = base; f.options.right.base_commit = base; independentChanges(f);
  const result = analyzeChatChanges(f.options);
  assert.equal(result.status, "CONFLICT", JSON.stringify(result));
  for (const snapshot of [result.evidence.left, result.evidence.right]) assert.equal(snapshot.tree, snapshot.comparison_tree);
});

test("core.filemode=false preserves tracked executable modes and gives new files Git's default mode", t => {
  const f = fixture(t, { "core.filemode": false });
  git(f.root, "update-index", "--chmod=+x", "order.mjs"); git(f.root, "commit", "-qm", "preserve executable source");
  const base = git(f.root, "rev-parse", "HEAD");
  for (const side of [f.left, f.right]) { git(side, "reset", "--hard", base); fs.chmodSync(path.join(side, "order.mjs"), 0o644); }
  f.options.left.base_commit = base; f.options.right.base_commit = base; independentChanges(f);
  for (const side of [f.left, f.right]) { git(side, "add", "order.mjs"); git(side, "commit", "-qm", "independent executable behavior"); }
  const before = [f.root, f.left, f.right].map(state), result = analyzeChatChanges(f.options);
  assert.equal(result.status, "INDEPENDENT", JSON.stringify(result));
  for (const snapshot of [result.evidence.left, result.evidence.right]) for (const tree of [snapshot.tree, snapshot.comparison_tree]) assert.match(git(f.root, "ls-tree", tree, "--", "order.mjs"), /^100755 blob /);
  assert.deepEqual([f.root, f.left, f.right].map(state), before);
  fs.writeFileSync(path.join(f.left, "new.mjs"), "export function newCode() { return 1; }\n", { mode: 0o755 });
  const untracked = analyzeChatChanges(f.options);
  assert.match(git(f.root, "ls-tree", untracked.evidence.left.tree, "--", "new.mjs"), /^100644 blob /);
});
test("separate existing code files remain independent and yield exactly two independent MRs", t => {
  const f = fixture(t); f.edit(f.left, "order.mjs", "discount = 0", "discount = 3"); f.edit(f.right, "other.mjs", "value + 1", "value + 2");
  const analysis = analyzeChatChanges(f.options); assert.equal(analysis.status, "INDEPENDENT");
  const plan = planChatMergeRequests({ ...f.options, analysis });
  assert.equal(plan.mode, "INDEPENDENT"); assert.equal(plan.merge_requests.length, 2);
  assert.deepEqual(plan.merge_requests.map(item => [item.branch, item.base_ref]), [["chat-a", "dev"], ["chat-b", "dev"]]);
  assert.ok(plan.merge_requests.every(item => item.own_changes_only));
  assert.equal(plan.remote_mutated, false); assert.equal(plan.supplied_analysis_stale, false);
});
test("compatible edits within one function request automatic synchronization and separate stacked MRs", t => {
  const f = fixture(t); f.edit(f.left, "order.mjs", "discount = 0", "discount = 3"); f.edit(f.right, "order.mjs", "tax = 1", "tax = 4");
  const analysis = analyzeChatChanges(f.options);
  assert.equal(analysis.status, "SYNC_REQUIRED"); assert.equal(analysis.merge.status, "CLEAN"); assert.equal(analysis.human_required, false);
  assert.deepEqual(analysis.overlaps[0].symbols, ["calculateTotal"]);
  const plan = planChatMergeRequests({ ...f.options, analysis });
  assert.equal(plan.mode, "STACKED"); assert.deepEqual(plan.merge_requests.map(item => [item.branch, item.base_ref]), [["chat-a", "dev"], ["chat-b", "chat-a"]]);
  assert.deepEqual(plan.merge_requests[1].depends_on, ["A"]);
  assert.equal(plan.after_parent_merge.base_ref, "dev"); assert.match(plan.after_parent_merge.action, /only the dependent task commits/);
  assert.equal(plan.prepared, false); assert.equal(plan.ready_for_delivery, false);
  assert.ok(plan.merge_requests[1].preparation_required.some(step => /Replay only/.test(step)));
  assert.equal(plan.merge_requests[1].own_changes_verified, false);
});
test("actual textual conflict triggers automatic reconciliation, not an automatic human request", t => {
  const f = fixture(t); f.edit(f.left, "order.mjs", "discount = 0", "discount = 3"); f.edit(f.right, "order.mjs", "discount = 0", "discount = 7");
  const report = analyzeChatChanges(f.options);
  assert.equal(report.status, "CONFLICT", JSON.stringify(report)); assert.equal(report.merge.status, "CONFLICT");
  assert.ok(report.merge.conflicts.includes("order.mjs")); assert.equal(report.human_required, false);
  assert.match(report.next_action, /Automatically reconcile/);
});
test("contract and signature changes synchronize even when the textual merge is clean", t => {
  const f = fixture(t); f.edit(f.left, "package.json", "1.0.0", "2.0.0"); f.edit(f.right, "other.mjs", "other(value)", "other(value, delta)");
  const report = analyzeChatChanges(f.options);
  assert.equal(report.merge.status, "CLEAN"); assert.equal(report.status, "SYNC_REQUIRED");
  assert.ok(report.dependency_risks.some(risk => risk.kind === "SHARED_CONTRACT"));
  assert.ok(report.dependency_risks.some(risk => risk.kind === "SIGNATURE_CHANGE"));
});
test("cross-file caller references are advisory synchronization risks", t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.root, "other.mjs"), "import { calculateTotal } from './order.mjs';\nexport function other(value) { return calculateTotal(value) + 1; }\n");
  git(f.root, "add", "."); git(f.root, "commit", "-qm", "caller");
  const base = git(f.root, "rev-parse", "HEAD");
  for (const side of [f.left, f.right]) git(side, "reset", "--hard", base);
  f.options.left.base_commit = base; f.options.right.base_commit = base;
  f.edit(f.left, "order.mjs", "discount = 0", "discount = 3"); f.edit(f.right, "other.mjs", "+ 1", "+ 2");
  const report = analyzeChatChanges(f.options);
  assert.equal(report.status, "SYNC_REQUIRED");
  assert.ok(report.dependency_risks.some(risk => risk.kind === "SYMBOL_REFERENCE" && risk.advisory));
  assert.ok(report.dependency_risks.some(risk => risk.kind === "IMPORT_REFERENCE" && risk.advisory));
});
test("snapshots include branch commits, staged changes, dirty changes and untracked files", t => {
  const f = fixture(t); f.edit(f.left, "order.mjs", "discount = 0", "discount = 3"); git(f.left, "add", "order.mjs"); git(f.left, "commit", "-qm", "left committed");
  f.edit(f.left, "other.mjs", "value + 1", "value + 4"); git(f.left, "add", "other.mjs");
  f.edit(f.left, "other.mjs", "value + 4", "value + 9"); fs.writeFileSync(path.join(f.left, "new.mjs"), "export function created() { return true; }\n");
  f.edit(f.right, "order.mjs", "rate = 2", "rate = 5");
  const report = analyzeChatChanges(f.options);
  assert.equal(report.status, "UNKNOWN", JSON.stringify(report));
  assert.deepEqual(report.files.left.map(item => item.path), ["new.mjs", "order.mjs", "other.mjs"]);
  assert.match(git(f.root, "show", `${report.evidence.left.tree}:other.mjs`), /value \+ 9/);
  assert.match(git(f.root, "show", `${report.evidence.left.tree}:new.mjs`), /created/);
});
test("inspection never changes user indexes, files, branches or refs", t => {
  const f = fixture(t); independentChanges(f); git(f.left, "add", "order.mjs");
  fs.writeFileSync(path.join(f.left, "untracked.txt"), "retain exact bytes\n");
  const before = [f.root, f.left, f.right].map(state);
  analyzeChatChanges(f.options); planChatMergeRequests(f.options);
  const after = [f.root, f.left, f.right].map(state);
  assert.deepEqual(after, before); assert.equal(fs.readFileSync(path.join(f.left, "untracked.txt"), "utf8"), "retain exact bytes\n");
});
test("MR planning always refreshes analysis when a dirty candidate changes", t => {
  const f = fixture(t); independentChanges(f); const analysis = analyzeChatChanges(f.options);
  f.edit(f.right, "order.mjs", "discount = 0", "discount = 7");
  const plan = planChatMergeRequests({ ...f.options, analysis });
  assert.equal(plan.supplied_analysis_stale, true); assert.equal(plan.analysis_status, "CONFLICT"); assert.equal(plan.mode, "STACKED");
});
test("symlink dirty files and execution roots fail closed without following external content", t => {
  const f = fixture(t); const external = path.join(path.dirname(f.root), "private-value"); fs.writeFileSync(external, "secret bytes");
  fs.symlinkSync(external, path.join(f.left, "linked.mjs"));
  const report = analyzeChatChanges(f.options);
  assert.equal(report.status, "UNKNOWN"); assert.equal(report.human_required, false); assert.match(report.evidence.reason, /Symlink/);
  assert.doesNotMatch(JSON.stringify(report), /secret bytes/);
  const linkRoot = path.join(path.dirname(f.root), "link-root"); fs.symlinkSync(f.right, linkRoot);
  assert.equal(analyzeChatChanges({ ...f.options, right: { ...f.options.right, execution_root: linkRoot } }).status, "UNKNOWN");
});
test("unsafe Git refs and path control characters are rejected without executing commands", t => {
  const f = fixture(t);
  assert.equal(analyzeChatChanges({ ...f.options, left: { ...f.options.left, base_commit: "--help" } }).status, "UNKNOWN");
  assert.throws(() => planChatMergeRequests({ ...f.options, left: { ...f.options.left, branch: "--help" } }), /valid separate branch/);
  assert.throws(() => planChatMergeRequests({ ...f.options, right: { ...f.options.right, branch: "chat-a" } }), /distinct delivery branches/);
  const invalidRoot = analyzeChatChanges({ ...f.options, left: { ...f.options.left, execution_root: `${f.left}\nchild` } });
  assert.equal(invalidRoot.status, "UNKNOWN"); assert.match(invalidRoot.evidence.reason, /Unsafe execution root path/);
  // Git trees can contain names the Windows filesystem cannot materialize.
  // Exercise that real untrusted input without failing in fixture creation.
  const unsafeName = "evil\nname.mjs", blob = git(f.left, "rev-parse", "HEAD:order.mjs");
  const listing = execFileSync("git", ["--no-optional-locks", "ls-tree", "-z", "HEAD"], { cwd: f.left });
  const tree = execFileSync("git", ["--no-optional-locks", "mktree", "-z"], { cwd: f.left, input: Buffer.concat([listing, Buffer.from(`100644 blob ${blob}\t${unsafeName}\0`)]), encoding: "utf8" }).trim();
  const candidate = git(f.left, "commit-tree", tree, "-p", "HEAD", "-m", "fixture: unsafe Git tree path");
  git(f.left, "update-ref", "refs/heads/chat-a", candidate);
  assert.equal(fs.existsSync(path.join(f.left, unsafeName)), false);
  const report = analyzeChatChanges(f.options);
  assert.equal(report.status, "UNKNOWN"); assert.equal(report.human_required, false);
  assert.match(report.evidence.reason, /unsafe.*path|invalid path/i);
});
test("binary, deleted and new surfaces stay honestly unknown without prompting the user", t => {
  for (const change of ["binary", "delete", "new"]) {
    const f = fixture(t);
    if (change === "binary") fs.writeFileSync(path.join(f.left, "order.mjs"), Buffer.from([0, 1, 2]));
    if (change === "delete") fs.unlinkSync(path.join(f.left, "order.mjs"));
    if (change === "new") fs.writeFileSync(path.join(f.left, "new.mjs"), code);
    f.edit(f.right, "other.mjs", "value + 1", "value + 2");
    const report = analyzeChatChanges(f.options);
    assert.equal(report.status, "UNKNOWN", `${change}: ${JSON.stringify(report)}`); assert.equal(report.human_required, false);
  }
});
test("analysis budgets large dirty input and refuses indistinguishable same-worktree ownership", t => {
  const f = fixture(t); fs.writeFileSync(path.join(f.left, "large.mjs"), "x".repeat(1024 * 1024 + 1));
  assert.match(analyzeChatChanges(f.options).evidence.reason, /budget/);
  assert.match(analyzeChatChanges({ ...f.options, right: { ...f.options.right, execution_root: f.left, branch: "chat-a" } }).evidence.reason, /Separate candidate worktrees/);
});

test("hundreds of identical installed scaffold additions do not invent cross-chat conflicts", t => {
  const f = fixture(t); independentChanges(f);
  for (const root of [f.left, f.right]) {
    fs.mkdirSync(path.join(root, ".ai", "scaffold"), { recursive: true });
    for (let index = 0; index < 300; index++) fs.writeFileSync(path.join(root, ".ai", "scaffold", `${index}.mjs`), `export function bootstrap${index}() { return true; }\n`);
  }
  const analysis = analyzeChatChanges(f.options);
  assert.equal(analysis.status, "INDEPENDENT", JSON.stringify(analysis.evidence));
  assert.equal(analysis.evidence.identical_shared_additions.length, 300);
  assert.equal(analysis.files.left.length, 301);
  f.edit(f.right, ".ai/scaffold/0.mjs", "return true", "return false");
  const drift = analyzeChatChanges(f.options);
  assert.equal(drift.status, "CONFLICT"); assert.equal(drift.evidence.identical_shared_additions.length, 299);
});

test("custom Git merge drivers and clean filters are never executed by analysis", t => {
  const f = fixture(t); const marker = path.join(path.dirname(f.root), "unsafe-driver-ran");
  fs.writeFileSync(path.join(f.root, ".gitattributes"), "order.mjs merge=unsafe filter=unsafe\n");
  git(f.root, "add", ".gitattributes"); git(f.root, "commit", "-qm", "attributes");
  const base = git(f.root, "rev-parse", "HEAD");
  for (const side of [f.left, f.right]) git(side, "reset", "--hard", base);
  f.options.left.base_commit = base; f.options.right.base_commit = base;
  git(f.root, "config", "merge.unsafe.driver", `touch '${marker}'`);
  git(f.root, "config", "filter.unsafe.clean", `touch '${marker}'`);
  git(f.root, "config", "filter.unsafe.required", "true");
  f.edit(f.left, "order.mjs", "discount = 0", "discount = 3"); f.edit(f.right, "order.mjs", "discount = 0", "discount = 7");
  const analysis = analyzeChatChanges(f.options);
  assert.equal(analysis.status, "CONFLICT", JSON.stringify(analysis)); assert.equal(fs.existsSync(marker), false);
});

test("a changed branch identity cannot reuse a previous candidate decision", t => {
  const f = fixture(t); independentChanges(f);
  const analysis = analyzeChatChanges(f.options); assert.equal(analysis.status, "INDEPENDENT");
  git(f.right, "switch", "-c", "replacement");
  const report = analyzeChatChanges(f.options);
  assert.equal(report.status, "UNKNOWN"); assert.match(report.evidence.reason, /branch no longer matches/);
});

test("MR plans accept a detached destination commit and require destination resolution before remote delivery", t => {
  const f = fixture(t); independentChanges(f); git(f.root, "checkout", "--detach");
  const options = { ...f.options }; delete options.base_ref;
  const plan = planChatMergeRequests(options);
  assert.equal(plan.status, "PLANNED"); assert.equal(plan.destination_branch_required, true);
  assert.equal(plan.merge_requests[0].base_ref, f.options.left.base_commit);
  assert.equal(plan.ready_for_delivery, false); assert.equal(plan.remote_mutated, false);
});

test("Git snapshots preserve portable filenames containing spaces and apostrophes", t => {
  const f = fixture(t); const name = "a space and 'apostrophe'.mjs";
  fs.writeFileSync(path.join(f.left, name), "export function quoted() { return 1; }\n");
  const report = analyzeChatChanges(f.options);
  assert.equal(report.status, "UNKNOWN"); assert.equal(report.files.left[0].path, name);
  assert.match(git(f.root, "show", `${report.evidence.left.tree}:${name}`), /quoted/);
});

test("Git snapshots preserve POSIX double-quote filenames", { skip: process.platform === "win32" }, t => {
  const f = fixture(t); const name = 'a space and "quote".mjs';
  fs.writeFileSync(path.join(f.left, name), "export function quoted() { return 1; }\n");
  const report = analyzeChatChanges(f.options);
  assert.equal(report.status, "UNKNOWN"); assert.equal(report.files.left[0].path, name);
  assert.match(git(f.root, "show", `${report.evidence.left.tree}:${name}`), /quoted/);
});

test("destination HEAD drift invalidates an earlier comparison fingerprint", t => {
  const f = fixture(t); independentChanges(f); const before = analyzeChatChanges(f.options);
  fs.writeFileSync(path.join(f.root, "third.mjs"), "export function third() { return 3; }\n"); git(f.root, "add", "."); git(f.root, "commit", "-qm", "another integrated task");
  const plan = planChatMergeRequests({ ...f.options, analysis: before });
  assert.equal(plan.supplied_analysis_stale, true);
  assert.notEqual(plan.base_commit, before.evidence.target_head);
});
