import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { bootstrap } from '../src/bootstrap.mjs';
import { routeTask } from '../src/workflow-routing.mjs';
import { main } from '../src/cli.mjs';
import { compileContext } from '../src/context-compiler.mjs';
import { applyUpdate } from '../src/update.mjs';
import { runVerification, verificationDecision, installVerificationPolicy } from '../src/verification.mjs';
import { runChatStop } from '../src/chat-hooks.mjs';
import { runManagedTask } from '../src/managed-runner.mjs';
import { assertTaskWorkspaceTarget } from '../src/paths.mjs';
import { inspectLanguageSupport } from '../src/language-support.mjs';
import { startChatSession, bindChatTask } from '../src/chat-session.mjs';
const put = (root, file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
const runner = { run(command, args, options) {
  if (command !== 'git') return { code: 127, stdout: '', stderr: 'optional index unavailable' };
  const r = spawnSync(command, args, { cwd: options.cwd, encoding: 'utf8' }); return { code: r.status, stdout: r.stdout, stderr: r.stderr };
} };
async function fixture(t, agents = 'codex', delivery = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aak-integration-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  spawnSync('git', ['init', '-q'], { cwd: root });
  put(root, 'app.py', 'print("hello")\n');
  if (delivery) put(root, '.ai/verification.json', JSON.stringify({ schema_version: 1, review_required: false, runner: delivery.runner, checks: [{ id: 'regression', kind: 'test', command: process.execPath, args: ['-e', 'process.exit(0)'], parser: 'exit', required: true, commit: true, timeout_ms: 5000, tool_version: process.version }] }));
  await bootstrap({ target: root, agents }, { runner, io: { log() {} } });
  if (delivery) installVerificationPolicy({ target: root });
  return root;
}
test('component intake sees root-installed language support and refreshes on resume', async t => {
  const root = await fixture(t);
  put(root, 'worker/main.rs', 'fn main() {}');
  const args = ['work', '--target', root, '--subsystem', 'worker', '--id', 'component', '--goal', 'Fix worker output'];
  const lines = []; await main(args, { log: line => lines.push(line) });
  const route = routeTask({ target: root, stateTarget: root, id: 'component', hint: 'resume' });
  assert.equal(route.reused, true);
  assert.equal(route.language_support.status, 'REFRESH_REQUIRED');
  assert.deepEqual(route.language_support.missing, ['.ai/quality-profiles/rust.yaml']);
  assert.match(lines.join('\n'), /Language support: REFRESH_REQUIRED/);
  assert.match(lines.join('\n'), /local kit update/);
});
for (const agents of ['codex', 'claude', 'all']) test(`${agents}: installed configuration validates without requiring unselected adapters`, async t => {
  const root = await fixture(t, agents);
  const run = () => spawnSync('python3', ['-B', '.ai/scripts/validate_agent_config.py', '--quick'], { cwd: root, encoding: 'utf8', timeout: 60000 });
  let r = run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const selected = agents === 'claude' ? 'CLAUDE.md' : '.codex/config.toml';
  fs.unlinkSync(path.join(root, selected));
  r = run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /required path missing/);
  assert.doesNotMatch(r.stderr, /Traceback/);
});
test('language inspection does not inherit configuration across repositories or symlinks', async t => {
  const root = await fixture(t);
  put(root, 'nested/main.rs', 'fn main() {}');
  spawnSync('git', ['init', '-q'], { cwd: path.join(root, 'nested') });
  const route = routeTask({ target: root, subsystem: 'nested', goal: 'Fix worker output' });
  assert.equal(route.language_support.status, 'NOT_INSTALLED');
  const other = await fixture(t);
  fs.symlinkSync(other, path.join(root, 'linked'), 'dir');
  const linked = routeTask({ target: root, subsystem: 'linked', goal: 'Fix worker output' });
  assert.equal(linked.language_support.status, 'INSPECTION_FAILED');
});
test('missing language support stops a managed worker before dispatch', async t => {
  const root = await fixture(t); put(root, 'worker.rs', 'fn main() {}');
  const lines = [];
  const result = await main(['work', '--target', root, '--id', 'missing', '--goal', 'Fix worker output', '--run', '--format', 'json'], { log: line => lines.push(line) });
  assert.equal(result, 1);
  const output = JSON.parse(lines.join('\n'));
  assert.equal(output.status, 'BLOCKED');
  assert.equal(output.execution, 'ACTIVE_HOST_HANDOFF');
  assert.match(output.next_action, /local kit update/);
});
test('language guidance survives generic task wording and blocks stale setup in compiled context', async t => {
  const root = await fixture(t);
  spawnSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-qm', 'fixture'], { cwd: root });
  await main(['work', '--target', root, '--id', 'context', '--goal', 'Fix incorrect totals'], { log() {} });
  let pack = compileContext({ target: root, id: 'context', budget: 100000 }).pack;
  assert.notEqual(pack.status, 'BLOCKED', JSON.stringify({language: pack.languageSupport, exclusions: pack.exclusions.filter(e => e.reason.includes('required'))}));
  const directive = pack.items.find(item => item.path === 'task://context/language-support');
  assert.match(directive.content, /\.ai\/quality-profiles\/python.yaml/);
  assert.equal(directive.selectionReason, 'mandatory governed context');
  put(root, 'worker.rs', 'fn main() {}');
  pack = compileContext({ target: root, id: 'context', budget: 100000 }).pack;
  assert.equal(pack.status, 'BLOCKED');
  assert.equal(pack.languageSupport.status, 'REFRESH_REQUIRED');
  assert.equal(applyUpdate({ target: root }, { runner }).status, 'APPLIED');
  pack = compileContext({ target: root, id: 'context', budget: 100000 }).pack;
  assert.notEqual(pack.status, 'BLOCKED', JSON.stringify({language: pack.languageSupport, exclusions: pack.exclusions.filter(e => e.reason.includes('required'))}));
  assert.deepEqual(pack.languageSupport.profiles, ['python', 'rust']);
});
test('a direct component target binds task state and language support to its installed Git workspace', async t => {
  const root = await fixture(t); put(root, 'worker/main.rs', 'fn main() {}');
  const component = path.join(root, 'worker');
  const lines = [];
  await main(['work', '--target', component, '--id', 'direct-component', '--goal', 'Fix worker output', '--format', 'json'], { log: line => lines.push(line) });
  const output = JSON.parse(lines.join('\n'));
  assert.equal(output.routing.language_support.status, 'REFRESH_REQUIRED');
  assert.equal(fs.realpathSync.native(output.routing.workspace_root), fs.realpathSync.native(root));
  assert.equal(fs.existsSync(path.join(root, '.ai-agent-kit/runtime/tasks/direct-component.json')), true);
  assert.equal(fs.existsSync(path.join(component, '.ai-agent-kit/runtime/tasks/direct-component.json')), false);
});

test('native canonical and temporary path aliases resolve the same installed workspace', async t => {
  const root = await fixture(t), canonical = fs.realpathSync.native(root);
  assert.equal(inspectLanguageSupport(canonical, { installationRoot: root }).status, 'READY');
  assert.equal(inspectLanguageSupport(root, { installationRoot: canonical }).status, 'READY');
  put(root, 'worker/main.rs', 'fn main() {}');
  for (const owner of [root, canonical]) {
    const route = routeTask({ target: path.join(owner, 'worker'), goal: 'Fix worker output' });
    assert.equal(fs.realpathSync.native(route.workspace_root), canonical);
    assert.equal(route.language_support.status, 'REFRESH_REQUIRED');
  }
});

for (const adapter of ['codex', 'claude']) test(`${adapter}: empty or misplaced hooks cannot validate as ready`, async t => {
  const root = await fixture(t, adapter);
  const file = path.join(root, adapter === 'codex' ? '.codex/hooks.json' : '.claude/settings.json');
  const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const hooks of [{}, { Stop: Object.values(original.hooks).flat() }, { SessionStart: null }]) {
    fs.writeFileSync(file, JSON.stringify({ ...original, hooks }));
    const r = spawnSync('python3', ['-B', '.ai/scripts/validate_agent_config.py', '--quick'], { cwd: root, encoding: 'utf8', timeout: 60000 });
    assert.equal(r.status, 1, `invalid hooks accepted: ${JSON.stringify(hooks)}\n${r.stdout}`);
    assert.doesNotMatch(r.stderr, /Traceback/);
    assert.match(r.stderr, /hook/i);
  }
});
test('component verification completes within its owning workspace and rejects an outside target', async t => {
  const root = await fixture(t, 'codex', true); put(root, 'worker/app.py', 'print(1)');
  // Keep boundary probes out of the candidate snapshot so this tests route ownership.
  fs.appendFileSync(path.join(root, '.gitignore'), '\nnested/\nlinked/\n');
  await main(['work', '--target', path.join(root, 'worker'), '--id', 'component-done', '--goal', 'Fix worker output'], { log() {} });
  const checked = runVerification({ target: root, id: 'component-done' });
  assert.equal(checked.status, 'PASSED', JSON.stringify(checked.blockers));
  assert.equal(verificationDecision({ target: root, id: 'component-done' }).status, 'PASSED');
  const taskFile = path.join(root, '.ai-agent-kit/runtime/tasks/component-done.json');
  const task = JSON.parse(fs.readFileSync(taskFile, 'utf8'));
  const nested = path.join(root, 'nested'); fs.mkdirSync(nested);
  spawnSync('git', ['init', '-q'], { cwd: nested });
  const linked = path.join(root, 'linked');
  for (const target of [path.dirname(root), nested, linked]) {
    if (target === linked) fs.symlinkSync(path.join(root, 'worker'), linked, 'dir');
    task.workflow_routing.target = target;
    fs.writeFileSync(taskFile, JSON.stringify(task));
    const decision = verificationDecision({ target: root, id: 'component-done' });
    assert.equal(decision.status, 'BLOCKED');
    assert.match(decision.blockers.join(' '), target === linked ? /symbolic links|Workflow target differs/ : /Workflow target differs/);
  }
});
for (const adapter of ['codex', 'claude']) test(`${adapter}: Stop blocks missing language guidance and recovers after local refresh`, async t => {
  const root = await fixture(t, adapter, true);
  const current = startChatSession({ target: root, adapter, sessionId: 'language-refresh' });
  await main(['work', '--target', root, '--id', 'language-stop', '--goal', 'Fix output'], { log() {} });
  bindChatTask({ target: root, id: 'language-stop', session: current });
  put(root, 'worker.rs', 'fn main() {}');
  const options = { target: root, adapter, event: { session_id: current.session_id, cwd: root }, env: {} };
  const blocked = runChatStop(options);
  assert.equal(blocked.status, 'BLOCKED', JSON.stringify(blocked));
  assert.match(blocked.blockers.join(' '), /language.*REFRESH_REQUIRED/i);
  const pinned = fs.readFileSync(path.join(root, '.ai/verification.json'));
  assert.equal(applyUpdate({ target: root }, { runner }).status, 'APPLIED');
  assert.deepEqual(fs.readFileSync(path.join(root, '.ai/verification.json')), pinned);
  assert.equal(runChatStop(options).status, 'PASSED');
  fs.unlinkSync(path.join(root, '.ai/quality-profiles/rust.yaml'));
  assert.equal(runChatStop(options).status, 'BLOCKED');
});

for (const adapter of ['codex', 'claude']) test(`${adapter}: a routed component binds to its real host session and completes`, async t => {
  const root = await fixture(t, adapter, true); put(root, 'worker/app.py', 'print(1)');
  const current = startChatSession({ target: root, adapter, sessionId: 'component-host' });
  await main(['work', '--target', path.join(root, 'worker'), '--id', 'bound-component', '--goal', 'Fix worker output'], { log() {} });
  const bound = bindChatTask({ target: root, id: 'bound-component', session: current });
  assert.equal(bound.task_id, 'bound-component');
  const result = runChatStop({ target: root, adapter, event: { session_id: current.session_id, cwd: root }, env: {} });
  assert.equal(result.status, 'PASSED', JSON.stringify(result.blockers));
});
test('lost installation metadata cannot turn missing language guidance into a verified handoff', async t => {
  const root = await fixture(t, 'codex', true);
  await main(['work', '--target', root, '--id', 'lost-metadata', '--goal', 'Fix output'], { log() {} });
  const metadata = path.join(root, '.ai-agent-kit/installation.json');
  const saved = fs.readFileSync(metadata);
  put(root, 'worker.rs', 'fn main() {}');
  fs.unlinkSync(metadata);
  assert.equal(inspectLanguageSupport(path.join(root, 'future-module'), { installationRoot: root }).status, 'INSPECTION_FAILED');
  const checked = runVerification({ target: root, id: 'lost-metadata' });
  assert.equal(checked.status, 'BLOCKED', JSON.stringify(checked));
  assert.match(checked.blockers.join(' '), /Language support: INSPECTION_FAILED/);
  const route = routeTask({ target: root, id: 'lost-metadata', hint: 'resume' });
  assert.equal(route.language_support.status, 'INSPECTION_FAILED');
  fs.writeFileSync(metadata, saved);
  assert.equal(applyUpdate({ target: root }, { runner }).status, 'APPLIED');
  assert.equal(runVerification({ target: root, id: 'lost-metadata' }).status, 'PASSED');
});

test('shared target guard permits new modules and aliases but rejects linked and foreign ownership', async t => {
  const root = await fixture(t); const canonical = fs.realpathSync(root);
  for (const target of [root, path.join(root, 'new-module'), path.join(canonical, 'new-module')]) assert.doesNotThrow(() => assertTaskWorkspaceTarget(canonical, { target, workspace_root: root }));
  fs.symlinkSync(root, path.join(root, 'linked'), 'dir');
  for (const target of [path.dirname(root), path.join(root, 'linked'), path.join(root, 'linked/new-module')]) assert.throws(() => assertTaskWorkspaceTarget(canonical, { target, workspace_root: root }), /Workflow target differs/);
  assert.throws(() => assertTaskWorkspaceTarget(canonical, { target: root, workspace_root: path.dirname(root) }), /Workflow target differs/);
});
test('language inspection reports missing owners and broken metadata links without crashing', async t => {
  const root = await fixture(t);
  assert.equal(inspectLanguageSupport(root, { installationRoot: path.join(root, 'missing-owner') }).status, 'INSPECTION_FAILED');
  const metadata = path.join(root, '.ai-agent-kit/installation.json'); fs.unlinkSync(metadata);
  fs.symlinkSync(path.join(root, 'absent.json'), metadata);
  assert.equal(inspectLanguageSupport(root).status, 'INSPECTION_FAILED');
});

test('direct managed execution cannot dispatch a worker with missing language guidance', async t => {
  const runnerPolicy = { command: process.execPath, args: ['-e', "process.stdin.resume();process.stdin.on('end',()=>require('fs').writeFileSync('.ai-agent-kit/worker-ran','yes'))"], timeout_ms: 5000, max_turns: 1, max_total_ms: 30000 };
  const root = await fixture(t, 'codex', { runner: runnerPolicy });
  await main(['work', '--target', root, '--id', 'direct-runner', '--goal', 'Fix output'], { log() {} });
  put(root, 'worker.rs', 'fn main() {}');
  const result = await runManagedTask({ target: root, id: 'direct-runner' });
  assert.equal(result.status, 'BLOCKED');
  assert.equal(fs.existsSync(path.join(root, '.ai-agent-kit/worker-ran')), false, 'worker must not start before language readiness');
  assert.match(result.blockers.join(' '), /language.*REFRESH_REQUIRED/i);
  assert.equal(applyUpdate({ target: root }, { runner }).status, 'APPLIED');
  const recovered = await runManagedTask({ target: root, id: 'direct-runner' });
  assert.equal(recovered.status, 'PASSED', JSON.stringify(recovered.blockers));
  assert.equal(fs.readFileSync(path.join(root, '.ai-agent-kit/worker-ran'), 'utf8'), 'yes');
});
