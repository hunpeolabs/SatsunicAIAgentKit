import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadInstallationFiles } from '../src/assets.mjs';
import { createTask } from '../src/governed-runtime.mjs';
import { parseHostWorkInvocation, saveHostWorkResult, readHostWorkResult, runHostWorkJob } from '../src/host-work-bridge.mjs';
import { runDeliveryCheck } from '../src/delivery-evidence.mjs';
import { syncChatChanges } from '../src/chat-sync.mjs';
import { controlEvents, controlMutation } from '../src/managed-control.mjs';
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
import { startChatSession, bindChatTask, inspectChatSession, updateChatSession } from '../src/chat-session.mjs';
import { inspectChatWorkspaceCompatibility } from '../src/chat-workspace.mjs';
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

// These compatibility probes deliberately install only the two entrypoint
// scripts they execute. They exercise real Git/source CLI/hook behavior without
// copying an entire product or native runtime into every test fixture.
const sourceCli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../bin/ai-agent-kit.mjs');
const compatGit = (root, args) => {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr); return result.stdout.trim();
};
function compatibilityFixture(t, setup = () => {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aak-root-bound-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  compatGit(root, ['init', '-q']);
  put(root, '.gitignore', '.ai-agent-kit/\n');
  put(root, 'README.md', 'Existing application with root-bound product and tooling state.\n');
  put(root, 'app.py', 'print("existing application")\n');
  for (const [file, content] of loadInstallationFiles({ include: file => ['.ai/scripts/kit.mjs', '.ai/scripts/governed_action_gateway.mjs'].includes(file) })) put(root, file, content);
  setup(root);
  compatGit(root, ['add', '.']);
  compatGit(root, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture: preserve root-bound workflow']);
  startChatSession({ target: root, adapter: 'codex', sessionId: 'compatibility-chat' });
  return root;
}
function compatibilityWork(root, args, transport, sessionId = 'compatibility-chat') {
  const env = { ...process.env, CODEX_THREAD_ID: sessionId, AI_AGENT_KIT_ADAPTER: 'codex' };
  for (const key of ['AI_AGENT_KIT_TASK_ID', 'AAK_HOST_ADAPTER', 'AAK_HOST_SESSION_ID', 'AAK_HOST_WORK_BRIDGE']) delete env[key];
  const argv = ['work', ...args, '--format', 'json'];
  let result;
  if (transport === 'installed') {
    const quote = value => /^[A-Za-z0-9_./-]+$/.test(value) ? value : JSON.stringify(value);
    const command = ['node', '.ai/scripts/kit.mjs', ...argv].map(quote).join(' ');
    result = spawnSync(process.execPath, [path.join(root, '.ai/scripts/governed_action_gateway.mjs')], { cwd: root, env, input: JSON.stringify({ cwd: root, session_id: sessionId, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }), encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr);
    const hook = JSON.parse(result.stdout);
    assert.equal(hook.hookSpecificOutput?.permissionDecision, undefined, JSON.stringify(hook));
    const receipt = readHostWorkResult(root, sessionId, argv);
    assert.ok(receipt, 'installed intake creates an origin-scoped result');
    assert.equal(receipt.code, 0, receipt.lines.join('\n'));
    return JSON.parse(receipt.lines.join('\n'));
  }
  result = spawnSync(process.execPath, [sourceCli, ...argv, '--target', root], { cwd: root, env, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return JSON.parse(result.stdout);
}
function assertRootBound(root, result, id = 'ROOT-BOUND') {
  assert.equal(result.workspace, undefined, 'root-bound workflows must not silently move into a plain Git worktree');
  assert.equal(result.coordination?.mode, 'ROOT_BOUND_TASK');
  assert.equal(result.coordination?.human_required, false);
  assert.equal(fs.realpathSync.native(result.routing.target), fs.realpathSync.native(root));
  assert.equal(fs.realpathSync.native(result.routing.workspace_root), fs.realpathSync.native(root));
  assert.equal(fs.existsSync(path.join(root, `.ai-agent-kit/runtime/tasks/${id}.json`)), true);
  assert.equal(fs.existsSync(path.join(root, '.ai-agent-kit/worktrees')), false);
  assert.equal(compatGit(root, ['worktree', 'list', '--porcelain']).split('\n').filter(line => line.startsWith('worktree ')).length, 1);
  const session = inspectChatSession({ target: root, adapter: 'codex', sessionId: 'compatibility-chat' });
  assert.equal(session.task_id, id);
  assert.equal(session.execution_root, undefined);
}

test('bridge filesystem aliases preserve owned parsing and exact native receipt follow-through', t => {
  const root = compatibilityFixture(t), alias = root.toUpperCase();
  if (!fs.existsSync(alias)) { t.skip('This filesystem does not resolve case aliases.'); return; }
  const event = { tool_name: 'Bash', cwd: alias, tool_input: { command: 'node .ai/scripts/kit.mjs chats status' } };
  assert.deepEqual(parseHostWorkInvocation({ event, originRoot: root }), { root: fs.realpathSync.native(root), argv: ['chats', 'status'] });
  assert.throws(() => parseHostWorkInvocation({ event, originRoot: path.dirname(root) }), /origin or owned task workspace/);
  const argv = ['chats', 'status'], result = { code: 0, lines: ['{"status":"ALIAS_RECEIPT","workspaces":[]}'] };
  saveHostWorkResult(alias, 'compatibility-chat', argv, result);
  for (const target of [root, alias]) {
    const receipt = readHostWorkResult(target, 'compatibility-chat', argv);
    assert.equal(receipt.root, fs.realpathSync.native(root)); assert.deepEqual(receipt.lines, result.lines);
  }
  const env = { ...process.env, CODEX_THREAD_ID: 'compatibility-chat' };
  delete env.AAK_HOST_WORK_BRIDGE;
  const native = spawnSync(process.execPath, [path.join(alias, '.ai/scripts/kit.mjs'), ...argv], { cwd: alias, env, encoding: 'utf8', timeout: 10000 });
  assert.equal(native.status, 0, native.stderr); assert.equal(native.stdout.trim(), result.lines[0]);
});

test('bridge filesystem aliases admit one owned background generation and retain foreign refusal', async t => {
  const root = compatibilityFixture(t), alias = root.toUpperCase();
  if (!fs.existsSync(alias)) { t.skip('This filesystem does not resolve case aliases.'); return; }
  const created = compatibilityWork(root, ['--id', 'ALIAS-JOB', '--goal', 'Fix existing application output'], 'source');
  const execution = created.workspace.execution_root;
  const request = { root: execution.toUpperCase(), adapter: 'codex', sessionId: 'compatibility-chat', argv: ['chats', 'coordinate', '--id', 'ALIAS-JOB'] };
  const first = JSON.parse((await runHostWorkJob(request)).lines[0]);
  assert.equal(first.status, 'RUNNING');
  let observed = first;
  for (let attempt = 0; observed.status === 'RUNNING' && attempt < 100; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 50));
    observed = JSON.parse((await runHostWorkJob({ ...request, root: execution })).lines[0]);
  }
  assert.equal(observed.status, 'COMPLETED', JSON.stringify(observed)); assert.equal(observed.job_id, first.job_id);
  const saved = JSON.parse(fs.readFileSync(observed.result_path, 'utf8'));
  assert.equal(saved.code, 0); assert.equal(JSON.parse(saved.lines[0]).merge_ready, true);
  assert.equal(fs.readdirSync(path.join(root, '.git/ai-agent-kit/chat-work/jobs')).length, 1);
  await assert.rejects(runHostWorkJob({ ...request, sessionId: 'unregistered-chat' }), /registered, resumed task workspace/);
});

const rootBoundCases = [
  { label: 'explicit product discovery', args: ['--intent', 'discovery'], workflow: 'product_discovery' },
  { label: 'explicit Mendix migration workflow', transports: ['source'], args: ['--workflow', 'mendix_migrate'], workflow: 'mendix_migrate' },
  { label: 'inferred Mendix migration', goal: 'Convert this Mendix app to Next.js', workflow: 'mendix_migrate', setup: root => put(root, '.ai-agent-kit/mendix-migrate/installation.json', JSON.stringify({ schema: 1, enabled: true })) },
  { label: 'native Mendix installation metadata', setup: root => put(root, '.ai-agent-kit/mendix/installation.json', JSON.stringify({ schema: 1, project: 'App.mpr', readReady: true, identity: { version: '11.13.0' } })) },
  { label: 'Mendix migration installation metadata', setup: root => put(root, '.ai-agent-kit/mendix-migrate/installation.json', JSON.stringify({ schema: 1, enabled: true })) },
  { label: 'absolute project MCP server path', setup: root => { put(root, 'tools/server.mjs', 'process.stdin.resume();\n'); put(root, '.mcp.json', JSON.stringify({ mcpServers: { project: { command: process.execPath, args: [path.join(root, 'tools/server.mjs')] } } })); } },
  { label: 'absolute verification check argument', setup: root => { put(root, 'check.mjs', 'process.exit(0);\n'); put(root, '.ai/verification.json', JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: 'root-check', kind: 'test', command: process.execPath, args: [path.join(root, 'check.mjs')], parser: 'exit', required: true, commit: true, timeout_ms: 5000, tool_version: process.version }] })); } }
];
for (const entry of rootBoundCases) for (const transport of entry.transports ?? ['source', 'installed']) test(`root-bound compatibility: ${transport} preserves ${entry.label}`, t => {
  const root = compatibilityFixture(t, entry.setup);
  const result = compatibilityWork(root, ['--id', 'ROOT-BOUND', '--goal', entry.goal ?? 'Fix existing application behavior', '--acceptance', 'Preserve the original workflow authority', ...(entry.args ?? [])], transport);
  assertRootBound(root, result);
  if (entry.workflow) assert.equal(result.routing.workflow, entry.workflow);
  if (entry.label.includes('metadata')) assert.equal(fs.readFileSync(path.join(root, entry.label.startsWith('native') ? '.ai-agent-kit/mendix/installation.json' : '.ai-agent-kit/mendix-migrate/installation.json'), 'utf8').includes('"schema":1'), true);
});

function configurationAlias(t, root) {
  const alias = path.join(path.dirname(root), `aak CONFIG ALIAS ${path.basename(root)}`);
  fs.symlinkSync(root, alias, process.platform === 'win32' ? 'junction' : 'dir');
  t.after(() => fs.rmSync(alias, { recursive: true, force: true }));
  assert.equal(fs.realpathSync.native(alias), fs.realpathSync.native(root));
  return alias;
}
for (const transport of ['source', 'installed']) for (const kind of ['MCP argument', 'verification argument', 'quoted command flag', 'environment assignment', 'shell directory command', 'local file URL', 'path key']) test(`root-bound aliases: ${transport} preserves an owned ${kind}`, t => {
  let config, expected;
  const root = compatibilityFixture(t, owner => {
    const alias = configurationAlias(t, owner);
    put(owner, 'tools/check.mjs', 'process.exit(0);\n');
    config = kind === 'verification argument' ? '.ai/verification.json' : '.mcp.json';
    const argument = path.join(alias, 'tools/check.mjs');
    const shell = kind === 'environment assignment' ? `PROJECT_ROOT="${alias}" node server.mjs` : `cd "${alias}"; node server.mjs`;
    expected = JSON.stringify(kind === 'verification argument'
      ? { schema_version: 1, review_required: false, checks: [{ id: 'alias-check', kind: 'test', command: process.execPath, args: [argument], parser: 'exit', required: true, commit: true, timeout_ms: 5000, tool_version: process.version }] }
      : kind === 'path key' ? { directoryBindings: { [path.join(alias, 'tools')]: 'existing project tooling' } }
      : { mcpServers: { project: kind === 'quoted command flag' ? { command: `node --cwd="${path.join(alias, 'tools')}" check.mjs` } : ['environment assignment', 'shell directory command'].includes(kind) ? { command: 'sh', args: ['-c', shell] } : { command: process.execPath, args: [kind === 'local file URL' ? pathToFileURL(argument).href : argument] } } });
    put(owner, config, expected);
  });
  assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }).reasons, [`ABSOLUTE_ORIGIN_CONFIGURATION:${config}`]);
  const result = compatibilityWork(root, ['--id', 'ROOT-BOUND', '--goal', 'Fix existing application output'], transport);
  assertRootBound(root, result);
  assert.equal(fs.readFileSync(path.join(root, config), 'utf8'), expected, 'native path resolution preserves the configured spelling and existing binding');
});
for (const transport of ['source', 'installed']) test(`root-bound aliases: ${transport} isolates a task with a foreign prefix-sibling configuration`, t => {
  let foreign, original;
  const root = compatibilityFixture(t, owner => {
    foreign = `${owner}-foreign`;
    t.after(() => fs.rmSync(foreign, { recursive: true, force: true }));
    put(foreign, 'tools/server.mjs', 'process.stdin.resume();\n');
    original = JSON.stringify({ mcpServers: { foreign: { command: process.execPath, args: [path.join(foreign, 'tools/server.mjs'), pathToFileURL(path.join(foreign, 'tools/server.mjs')).href] } }, directoryBindings: { [path.join(foreign, 'tools')]: 'foreign tooling' }, description: "A developer's notes about /usr/bin/node" });
    put(owner, '.mcp.json', original);
  });
  assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }), { isolated: true, reasons: [] });
  const result = compatibilityWork(root, ['--id', 'FOREIGN-CONFIG', '--goal', 'Fix existing application output'], transport);
  assert.ok(result.workspace?.execution_root, 'foreign configuration does not bind this task to the origin checkout');
  assert.notEqual(fs.realpathSync.native(result.workspace.execution_root), fs.realpathSync.native(root));
  assert.equal(fs.readFileSync(path.join(root, '.mcp.json'), 'utf8'), original);
  assert.equal(fs.readFileSync(path.join(foreign, 'tools/server.mjs'), 'utf8'), 'process.stdin.resume();\n');
});
test('root-bound aliases: unsupported or excessive references retain the original checkout conservatively', t => {
  const root = compatibilityFixture(t), file = '.mcp.json';
  for (const value of [
    '{broken JSON',
    JSON.stringify({ command: 'node --cwd="/unterminated command' }),
    JSON.stringify({ command: 'file://remote-server/unsupported/configuration' }),
    JSON.stringify({ args: Array.from({ length: 257 }, (_, index) => path.join(path.parse(root).root, `aak-foreign-reference-${index}`, 'server.mjs')) }),
    JSON.stringify({ command: 'x'.repeat(2 * 1024 * 1024) })
  ]) {
    put(root, file, value);
    assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }), { isolated: false, reasons: [`UNINSPECTABLE_CONFIGURATION:${file}`] });
  }
  put(root, '.mcp.json', JSON.stringify({ description: "A developer's ordinary configuration referencing /usr/bin/node" }));
  assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }), { isolated: true, reasons: [] });
});
test('root-bound aliases: ordinary multiline TOML remains isolated while owned references retain their binding', t => {
  const root = compatibilityFixture(t), alias = configurationAlias(t, root);
  for (const quotation of ["'''", '"""']) {
    put(root, '.codex/config.toml', `developer_instructions = ${quotation}\nA developer's notes about /usr/bin/node.\nKeep changes focused.\n${quotation}\n`);
    assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }), { isolated: true, reasons: [] });
    const argument = path.join(alias, 'tools');
    const escaped = quotation === '"""' ? JSON.stringify(argument).slice(1, -1) : argument;
    put(root, '.codex/config.toml', `developer_instructions = ${quotation}node --cwd="${escaped}" check.mjs${quotation}\n`);
    assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }), { isolated: false, reasons: ['ABSOLUTE_ORIGIN_CONFIGURATION:.codex/config.toml'] });
  }
});
test('root-bound aliases: PowerShell standard environment prefix capitalization preserves owned references', t => {
  const root = compatibilityFixture(t), alias = configurationAlias(t, root);
  put(root, '.mcp.json', JSON.stringify({ mcpServers: { project: { command: 'pwsh', args: ['-Command', `$Env:PROJECT_ROOT="${alias}"; node server.mjs`] } } }));
  assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }), { isolated: false, reasons: ['ABSOLUTE_ORIGIN_CONFIGURATION:.mcp.json'] });
});
test('root-bound aliases: documented commented configuration keeps external tooling isolated and owned paths bound', t => {
  const root = compatibilityFixture(t), alias = configurationAlias(t, root);
  for (const file of ['.vscode/mcp.json', '.continue/config.json', '.gemini/settings.json']) {
    const trailing = file === '.gemini/settings.json' ? '' : ',';
    const document = args => `// Project tooling\n{ "servers": { "external": { "command": "npx", /* inline comment */ "args": [${JSON.stringify(args)}${trailing}], "url": "https://example.invalid/a//b", "note": "a \\"quoted\\" value"${trailing} }${trailing} }${trailing} }\n`;
    put(root, file, document('external-tool'));
    assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }), { isolated: true, reasons: [] }, file);
    put(root, file, document(path.join(alias, 'tools/server.mjs')));
    assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }), { isolated: false, reasons: [`ABSOLUTE_ORIGIN_CONFIGURATION:${file}`] });
    for (const malformed of ['{,}', '{ "servers": [,] }', '{ "servers": {} /* missing comment end', '{ "servers": { "args": [1,,] } }']) {
      put(root, file, malformed);
      assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }), { isolated: false, reasons: [`UNINSPECTABLE_CONFIGURATION:${file}`] });
    }
    fs.unlinkSync(path.join(root, file));
  }
  put(root, '.gemini/settings.json', '// Comments are supported; trailing commas are not.\n{"servers":{},}');
  assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }), { isolated: false, reasons: ['UNINSPECTABLE_CONFIGURATION:.gemini/settings.json'] });
  fs.unlinkSync(path.join(root, '.gemini/settings.json'));
  put(root, '.claude/settings.json', '// Claude requires strict JSON.\n{"servers":{}}');
  assert.deepEqual(inspectChatWorkspaceCompatibility({ target: root }), { isolated: false, reasons: ['UNINSPECTABLE_CONFIGURATION:.claude/settings.json'] });
});

for (const transport of ['source', 'installed']) test(`root-bound compatibility: ${transport} preserves a product contract when a read-only task becomes writable`, t => {
  const root = compatibilityFixture(t);
  const initial = compatibilityWork(root, ['--id', 'PRODUCT-TASK', '--goal', 'Read-only review existing application; do not change files', '--intent', 'review'], 'source');
  assert.equal(initial.routing.constraints.read_only, true);
  const taskFile = path.join(root, '.ai-agent-kit/runtime/tasks/PRODUCT-TASK.json');
  const task = JSON.parse(fs.readFileSync(taskFile, 'utf8'));
  const contract = { path: '.ai-agent-kit/product/contract.json', hash: 'a'.repeat(64), revision: 1 };
  task.product_contract = contract;
  put(root, contract.path, JSON.stringify({ purpose: 'root-bound fixture contract' }));
  fs.writeFileSync(taskFile, JSON.stringify(task));
  const result = compatibilityWork(root, ['--id', 'PRODUCT-TASK', '--correction', 'Implement the requested calculation fix now'], transport);
  assert.equal(result.routing.constraints.read_only, false);
  assertRootBound(root, result, 'PRODUCT-TASK');
  assert.deepEqual(JSON.parse(fs.readFileSync(taskFile, 'utf8')).product_contract, contract);
  assert.equal(fs.readFileSync(path.join(root, contract.path), 'utf8'), JSON.stringify({ purpose: 'root-bound fixture contract' }));
});

test('root-bound compatibility: an existing engineering task retains its original recovery location', t => {
  const root = compatibilityFixture(t);
  createTask({ target: root, id: 'LEGACY-TASK', goal: 'Fix existing app output', acceptanceCriteria: ['Preserve recovery'], orchestrate: false });
  const file = path.join(root, '.ai-agent-kit/runtime/tasks/LEGACY-TASK.json');
  const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  const result = compatibilityWork(root, ['--id', 'LEGACY-TASK'], 'source');
  assert.equal(result.workspace, undefined);
  assert.equal(fs.realpathSync.native(result.routing.target), fs.realpathSync.native(root));
  assert.equal(fs.existsSync(path.join(root, '.ai-agent-kit/worktrees')), false);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).goal, original.goal);
});

for (const transport of ['source', 'installed']) test(`session reuse compatibility: ${transport} drops a completed workspace when the next task is root-bound`, t => {
  const root = compatibilityFixture(t);
  const first = compatibilityWork(root, ['--id', 'ISOLATED-A', '--goal', 'Fix existing application output'], transport);
  assert.ok(first.workspace?.execution_root);
  const firstRoot = first.workspace.execution_root;
  const firstBranch = first.workspace.branch;
  const firstHead = compatGit(firstRoot, ['rev-parse', 'HEAD']);
  updateChatSession({ target: root, adapter: 'codex', sessionId: 'compatibility-chat', action: 'complete' });
  const second = compatibilityWork(root, ['--id', 'PRODUCT-B', '--goal', 'Discover the next product requirements', '--intent', 'discovery'], transport);
  assert.equal(second.workspace, undefined);
  assert.equal(second.coordination.mode, 'ROOT_BOUND_TASK');
  assert.equal(second.routing.workflow, 'product_discovery');
  assert.equal(fs.realpathSync.native(second.routing.target), fs.realpathSync.native(root));
  const session = inspectChatSession({ target: root, adapter: 'codex', sessionId: 'compatibility-chat' });
  assert.equal(session.task_id, 'PRODUCT-B');
  assert.equal(session.workspace, undefined);
  assert.equal(session.execution_root, undefined);
  assert.equal(fs.existsSync(path.join(root, '.ai-agent-kit/runtime/tasks/PRODUCT-B.json')), true);
  assert.equal(fs.existsSync(path.join(firstRoot, '.ai-agent-kit/runtime/tasks/PRODUCT-B.json')), false);
  assert.equal(fs.existsSync(path.join(firstRoot, '.ai-agent-kit/runtime/tasks/ISOLATED-A.json')), true);
  assert.equal(compatGit(firstRoot, ['branch', '--show-current']), firstBranch);
  assert.equal(compatGit(firstRoot, ['rev-parse', 'HEAD']), firstHead);
  assert.ok(controlEvents(root, 'chat.binding').some(event => event.task_id === 'ISOLATED-A' && event.session_key === session.session_key), 'historical task ownership survives session reuse');
  startChatSession({ target: root, adapter: 'codex', sessionId: 'another-chat' });
  const third = compatibilityWork(root, ['--id', 'ISOLATED-C', '--goal', 'Fix another existing application behavior'], transport, 'another-chat');
  assert.ok(third.workspace?.execution_root);
  assert.notEqual(third.workspace.execution_root, root);
  assert.notEqual(third.workspace.execution_root, firstRoot);
  assert.equal(inspectChatSession({ target: root, adapter: 'codex', sessionId: 'compatibility-chat' }).task_id, 'PRODUCT-B');
});

test('coordination CLI compatibility: installed changed-task intake returns compact details and native receipt follow-through', async t => {
  const root = compatibilityFixture(t);
  const created = compatibilityWork(root, ['--id', 'COORDINATE', '--goal', 'Fix existing application output'], 'source');
  const execution = created.workspace.execution_root;
  put(execution, 'app.py', 'print("changed owned application")\n');
  const argv = ['chats', 'coordinate', '--id', 'COORDINATE'];
  const env = { ...process.env, CODEX_THREAD_ID: 'compatibility-chat', AI_AGENT_KIT_ADAPTER: 'codex' };
  for (const key of ['AI_AGENT_KIT_TASK_ID', 'AAK_HOST_ADAPTER', 'AAK_HOST_SESSION_ID', 'AAK_HOST_WORK_BRIDGE']) delete env[key];
  const invoke = () => {
    const intake = spawnSync(process.execPath, [path.join(root, '.ai/scripts/governed_action_gateway.mjs')], { cwd: root, env, input: JSON.stringify({ cwd: root, session_id: 'compatibility-chat', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'node .ai/scripts/kit.mjs chats coordinate --id COORDINATE', workdir: execution } }), encoding: 'utf8', timeout: 10000 });
    assert.equal(intake.status, 0, intake.stderr);
    const hook = JSON.parse(intake.stdout);
    assert.equal(hook.hookSpecificOutput?.permissionDecision, undefined, JSON.stringify(hook));
    return readHostWorkResult(execution, 'compatibility-chat', argv);
  };
  let receipt = invoke();
  assert.equal(receipt?.code, 0, JSON.stringify(receipt));
  assert.equal(JSON.parse(receipt.lines.join('\n')).status, 'RUNNING');
  for (let attempt = 0; JSON.parse(receipt.lines.join('\n')).status === 'RUNNING' && attempt < 100; attempt++) { await new Promise(resolve => setTimeout(resolve, 100)); receipt = invoke(); }
  const observation = JSON.parse(receipt.lines.join('\n'));
  assert.equal(observation.status, 'COMPLETED');
  assert.equal(observation.observation_only, true);
  assert.equal(observation.source_revalidation_required, true);
  assert.equal(observation.merge_ready, undefined);
  const saved = JSON.parse(fs.readFileSync(observation.result_path, 'utf8'));
  const compact = JSON.parse(saved.lines.join('\n'));
  assert.equal(compact.status, 'CURRENT');
  assert.equal(compact.merge_ready, true);
  assert.equal(compact.human_required, false);
  assert.equal(compact.peers_count, 0);
  assert.ok(Buffer.byteLength(receipt.lines.join('\n')) < 8192, 'native intake stays compact');
  assert.equal(compact.details_path, path.join(execution, '.ai-agent-kit/runtime/chat-coordination/COORDINATE.json'));
  const details = JSON.parse(fs.readFileSync(compact.details_path, 'utf8'));
  assert.equal(details.merge_ready, true);
  assert.deepEqual(details.results, []);
  const eventsBefore = controlEvents(root, 'chat.coordination').length;
  const native = spawnSync(process.execPath, [path.join(execution, '.ai/scripts/kit.mjs'), ...argv], { cwd: execution, env, encoding: 'utf8', timeout: 30000 });
  assert.equal(native.status, 0, native.stderr + native.stdout);
  assert.equal(native.stdout.trim(), receipt.lines.join('\n').trim());
  assert.equal(controlEvents(root, 'chat.coordination').length, eventsBefore, 'native CLI consumes the trusted receipt without rerunning coordination');
  assert.equal(fs.readFileSync(path.join(execution, 'app.py'), 'utf8'), 'print("changed owned application")\n');
  assert.equal(fs.readFileSync(path.join(root, 'app.py'), 'utf8'), 'print("existing application")\n');
  const stateFile = path.join(path.dirname(observation.result_path), 'state.json');
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  fs.writeFileSync(stateFile, JSON.stringify({ ...state, status: 'OUTPUT_UNAVAILABLE', code: 1, summary: { reported_status: 'OUTPUT_UNAVAILABLE' } }));
  for (let attempt = 0; attempt < 2; attempt++) {
    const unavailable = invoke();
    assert.equal(unavailable.code, 1);
    const report = JSON.parse(unavailable.lines.join('\n'));
    assert.equal(report.status, 'OUTPUT_UNAVAILABLE');
    assert.equal(report.job_id, observation.job_id);
  }
  assert.equal(controlEvents(root, 'chat.coordination').length, eventsBefore, 'output recovery never automatically repeats the completed operation');
});

test('async bridge compatibility: unbound conversations cannot launch verification jobs for another task', t => {
  const root = compatibilityFixture(t);
  const env = { ...process.env, CODEX_THREAD_ID: 'compatibility-chat', AI_AGENT_KIT_ADAPTER: 'codex' };
  for (const key of ['AI_AGENT_KIT_TASK_ID', 'AAK_HOST_ADAPTER', 'AAK_HOST_SESSION_ID', 'AAK_HOST_WORK_BRIDGE']) delete env[key];
  const result = spawnSync(process.execPath, [path.join(root, '.ai/scripts/governed_action_gateway.mjs')], { cwd: root, env, input: JSON.stringify({ cwd: root, session_id: 'compatibility-chat', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'node .ai/scripts/kit.mjs chats coordinate --id ANOTHER-TASK' } }), encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(output.hookSpecificOutput.permissionDecisionReason, /registered, resumed task/);
  const common = compatGit(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  assert.equal(fs.existsSync(path.join(common, 'ai-agent-kit/chat-work/jobs')), false);
});

test('async bridge compatibility: checks outlive the hook timeout and supervisor death without duplicate execution', async t => {
  const root = compatibilityFixture(t, owner => {
    const starts = path.join(owner, '.ai-agent-kit/check-starts.log');
    const pid = path.join(owner, '.ai-agent-kit/check-pid.json');
    const spawns = path.join(owner, '.ai-agent-kit/check-spawns.jsonl');
    put(owner, 'slow-check.mjs', `import fs from 'node:fs';const spawned_at=Date.now();const record={pid:process.pid,nonce:process.env.AAK_HOST_COORDINATION_JOB_NONCE,spawned_at};fs.appendFileSync(${JSON.stringify(spawns)},JSON.stringify(record)+'\\n');fs.writeFileSync(${JSON.stringify(pid)},JSON.stringify(record));setTimeout(()=>fs.appendFileSync(${JSON.stringify(starts)},'started\\n'),Math.max(0,11000-(Date.now()-spawned_at)));setTimeout(()=>{fs.appendFileSync(${JSON.stringify(starts)},'finished\\n');process.exit(0);},Math.max(0,31000-(Date.now()-spawned_at)));\n`);
    put(owner, '.ai/verification.json', JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: 'slow-regression', kind: 'test', command: process.execPath, args: ['slow-check.mjs'], parser: 'exit', required: true, commit: true, timeout_ms: 45000, tool_version: process.version }] }));
  });
  installVerificationPolicy({ target: root });
  const left = compatibilityWork(root, ['--id', 'ASYNC-A', '--goal', 'Fix existing output'], 'source').workspace.execution_root;
  startChatSession({ target: root, adapter: 'codex', sessionId: 'async-peer' });
  const right = compatibilityWork(root, ['--id', 'ASYNC-B', '--goal', 'Fix existing documentation'], 'source', 'async-peer').workspace.execution_root;
  put(left, 'app.py', 'print("changed application")\n'); put(right, 'README.md', 'Changed documentation.\n');
  const argv = ['chats', 'sync', '--left', 'ASYNC-A', '--right', 'ASYNC-B'];
  const env = { ...process.env, CODEX_THREAD_ID: 'compatibility-chat', AI_AGENT_KIT_ADAPTER: 'codex' };
  for (const key of ['AI_AGENT_KIT_TASK_ID', 'AAK_HOST_ADAPTER', 'AAK_HOST_SESSION_ID', 'AAK_HOST_WORK_BRIDGE']) delete env[key];
  const input = JSON.stringify({ cwd: root, session_id: 'compatibility-chat', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'node .ai/scripts/kit.mjs chats sync --left ASYNC-A --right ASYNC-B', workdir: left } });
  const invoke = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, '.ai/scripts/governed_action_gateway.mjs')], { cwd: root, env, stdio: ['pipe', 'pipe', 'pipe'], timeout: 10000 });
    let stdout = '', stderr = '';
    child.stdout.on('data', value => { stdout += value; }); child.stderr.on('data', value => { stderr += value; }); child.on('error', reject);
    child.on('close', code => { try {
      assert.equal(code, 0, stderr); assert.equal(JSON.parse(stdout).hookSpecificOutput?.permissionDecision, undefined, stdout);
      const receipt = readHostWorkResult(left, 'compatibility-chat', argv);
      assert.ok(receipt, `The concurrent native hook must publish its receipt; stdout=${stdout}; stderr=${stderr}`);
      resolve(receipt);
    } catch (error) { reject(error); } });
    child.stdin.end(input);
  });
  const common = compatGit(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const jobs = path.join(common, 'ai-agent-kit/chat-work/jobs');
  const stateFile = () => fs.readdirSync(jobs).map(name => path.join(jobs, name, 'state.json')).find(file => JSON.parse(fs.readFileSync(file, 'utf8')).identity.argv[1] === 'sync');
  const stopOwned = () => {
    const stopped = [];
    if (!fs.existsSync(jobs)) return stopped;
    for (const name of fs.readdirSync(jobs)) {
      const file = path.join(jobs, name, 'state.json'); if (!fs.existsSync(file)) continue;
      const state = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (state.status !== 'RUNNING') continue;
      // Close the supervisor first so it cannot publish a result for the
      // deliberately terminated executor. Windows also closes its child job.
      for (const pid of [state.pid, state.worker_pid]) if (Number.isSafeInteger(pid)) { stopped.push(pid); try { process.kill(process.platform === 'win32' ? pid : -pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } }
    }
    return stopped;
  };
  const assertProcessesGone = async pids => {
    const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { if (error.code !== 'ESRCH') throw error; return false; } };
    for (let attempt = 0; pids.some(alive) && attempt < 100; attempt++) await new Promise(resolve => setTimeout(resolve, 50));
    for (const pid of pids) assert.equal(alive(pid), false, `previous owned process ${pid} must be gone before retry`);
  };
  const marker = path.join(root, '.ai-agent-kit/check-starts.log'), pidFile = path.join(root, '.ai-agent-kit/check-pid.json');
  const spawnRecords = () => fs.readFileSync(path.join(root, '.ai-agent-kit/check-spawns.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const observeGeneration = nonce => {
    const file = stateFile(), directory = path.dirname(file);
    const requestFile = path.join(directory, `${nonce}.request.json`), resultFile = path.join(directory, `${nonce}.result.json`), logFile = path.join(directory, `${nonce}.log.json`);
    const read = name => {
      try {
        const stat = fs.statSync(name);
        if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return { error: 'unexpected fixture observation size or type' };
        return JSON.parse(fs.readFileSync(name, 'utf8'));
      } catch (error) { return { error: error.code ?? error.message }; }
    };
    const request = read(requestFile);
    const live = pid => {
      if (!Number.isSafeInteger(pid) || pid < 1) return false;
      try { process.kill(pid, 0); return true; } catch (error) { if (error.code === 'ESRCH') return false; if (error.code === 'EPERM') return true; throw error; }
    };
    const fail = (reason, state) => {
      let spawns; try { spawns = spawnRecords(); } catch (error) { spawns = { error: error.code ?? error.message }; }
      assert.fail(JSON.stringify({ reason, expected_nonce: nonce, state, request, result: read(resultFile), log: read(logFile), check_process: read(pidFile), spawn_records: spawns, marker: fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : null, process_liveness: { supervisor: live(state?.pid), executor: live(state?.worker_pid) } }, null, 2));
    };
    if (!/^[a-f0-9-]{36}$/.test(nonce) || request.schema_version !== 1 || request.nonce !== nonce || request.key !== path.basename(directory) || request.identity?.adapter !== 'codex' || request.identity?.sessionId !== 'compatibility-chat' || JSON.stringify(request.identity?.argv) !== JSON.stringify(argv) || !Number.isSafeInteger(request.requested_at) || request.requested_at > Date.now() || request.timeout_ms !== 165000 || fs.realpathSync.native(request.identity.root) !== fs.realpathSync.native(left)) fail('unexpected recorded verification request or fixture budget', read(file));
    const deadline = request.requested_at + request.timeout_ms;
    const current = () => {
      const state = read(file);
      if (state.nonce !== nonce || state.key !== request.key || state.requested_at !== request.requested_at) fail('the observed job changed generation without another invocation', state);
      return state;
    };
    const wait = async (stage, condition, terminalAllowed = false) => {
      for (;;) {
        const state = current();
        if (Date.now() >= deadline) fail(`recorded job deadline elapsed before ${stage}`, state);
        if (!terminalAllowed && state.status === 'RUNNING' && !live(state.pid) && !live(state.worker_pid)) fail(`both job owners died before ${stage}`, state);
        if (condition(state)) return state;
        if (!terminalAllowed && state.status !== 'RUNNING') fail(`job became terminal before ${stage}`, state);
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    };
    return {
      async started(expectedMarker) {
        const state = await wait('the pinned check start marker', observed => {
          if (observed.status !== 'RUNNING') return false;
          const value = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : '';
          if (value !== expectedMarker) {
            if (!expectedMarker.startsWith(value)) fail('unexpected pinned check execution count before startup', observed);
            return false;
          }
          const check = read(pidFile);
          if (check.nonce !== nonce || !Number.isSafeInteger(check.pid) || !Number.isSafeInteger(check.spawned_at) || !live(check.pid)) fail('the start marker does not belong to this live check generation', observed);
          if (Date.now() - check.spawned_at < 10000) fail('the controlled check marker did not exercise readiness beyond ten seconds', observed);
          return true;
        });
        return { state, check: read(pidFile) };
      },
      ready: () => wait('successful verification completion', state => state.status === 'READY' && state.code === 0),
      exited: () => wait('owned verification process exit', state => {
        if (live(state.pid) || live(state.worker_pid)) return false;
        if (process.platform !== 'win32' && Number.isSafeInteger(state.worker_pid)) {
          try { process.kill(-state.worker_pid, 0); return false; } catch (error) { if (error.code === 'EPERM') return false; if (error.code !== 'ESRCH') throw error; }
        }
        if (state.status !== 'READY' || state.code !== 0) fail('the final supervisor state did not preserve successful completion', state);
        return true;
      }, true)
    };
  };
  try {
    const began = Date.now();
    const initial = await Promise.all([invoke(), invoke()]);
    assert.ok(Date.now() - began < 10000, 'both native hooks return before their 30 second timeout');
    const running = initial.map(receipt => JSON.parse(receipt.lines.join('\n')));
    assert.ok(running.every(value => value.status === 'RUNNING'));
    assert.equal(running[0].job_id, running[1].job_id, 'concurrent first hooks share one owned verification job');
    const native = spawnSync(process.execPath, [path.join(left, '.ai/scripts/kit.mjs'), ...argv], { cwd: left, env, encoding: 'utf8', timeout: 5000 });
    assert.equal(native.status, 0, native.stderr); assert.equal(JSON.parse(native.stdout).status, 'RUNNING');
    let observation = observeGeneration(running[0].job_id.split(':')[1]);
    const started = await observation.started('started\n');
    const active = started.state;
    assert.ok(active.worker_pid);
    const checkPid = started.check.pid;
    assert.ok(Number.isSafeInteger(checkPid));
    const expectedSpawns = [started.check];
    assert.deepEqual(spawnRecords(), expectedSpawns, 'the first generation starts exactly one actual pinned check, before any delayed marker');
    process.kill(active.pid, 'SIGKILL');
    if (process.platform === 'win32') await assertProcessesGone([active.pid, active.worker_pid, checkPid]);
    else { process.kill(active.worker_pid, 0); process.kill(checkPid, 0); }
    const orphanPoll = JSON.parse((await invoke()).lines.join('\n'));
    assert.equal(orphanPoll.status, 'RUNNING');
    if (process.platform === 'win32') assert.notEqual(orphanPoll.job_id, running[0].job_id, 'Windows retries only after the supervisor-owned child job has terminated');
    else assert.equal(orphanPoll.job_id, running[0].job_id, 'a live check survives its supervisor without a duplicate launch');
    const expectedJobId = orphanPoll.job_id;
    if (process.platform === 'win32') {
      observation = observeGeneration(expectedJobId.split(':')[1]);
      const replacement = await observation.started('started\nstarted\n');
      assert.notEqual(replacement.check.nonce, started.check.nonce, 'the replacement check belongs to the exact new generation after prior process death');
      assert.ok(replacement.check.spawned_at > started.check.spawned_at);
      expectedSpawns.push(replacement.check);
      assert.deepEqual(spawnRecords(), expectedSpawns, 'Windows starts exactly one replacement check after its confirmed dead first generation');
    }
    let ready = await observation.ready();
    assert.equal(ready?.status, 'READY', JSON.stringify(ready));
    assert.ok(Date.now() - began >= 30000, 'real pinned verification ran beyond the native hook budget');
    assert.equal(fs.readFileSync(marker, 'utf8'), process.platform === 'win32' ? 'started\nstarted\nfinished\n' : 'started\nfinished\n', 'only one live pinned check runs; Windows replaces its confirmed dead child once');
    assert.deepEqual(spawnRecords(), expectedSpawns, 'a duplicate check cannot hide by dying before its delayed readiness marker');
    // READY can precede the supervisor's final state publication and exit.
    // Observe their actual exit before editing the receipt or asking for a
    // fresh generation; an unread result never authorizes overlapping work.
    ready = await observation.exited();
    assert.equal(ready.status, 'READY', JSON.stringify(ready)); assert.equal(ready.code, 0, JSON.stringify(ready));
    // Even an unread old result remains retrievable once, as an observation.
    ready.completed_at = Date.now() - 60000;
    fs.writeFileSync(stateFile(), JSON.stringify(ready));
    put(left, 'app.py', 'print("new source after verification")\n');
    const completedReceipt = await invoke();
    const completed = JSON.parse(completedReceipt.lines.join('\n'));
    assert.equal(completed.status, 'COMPLETED');
    assert.equal(completed.job_id, expectedJobId);
    assert.equal(completed.observation_only, true); assert.equal(completed.source_revalidation_required, true);
    assert.equal(completed.merge_ready, undefined, 'historical completion never grants current merge readiness');
    const result = JSON.parse(fs.readFileSync(completed.result_path, 'utf8'));
    assert.equal(JSON.parse(result.lines[0]).status, 'SYNCED');
    const fresh = JSON.parse((await invoke()).lines.join('\n'));
    assert.equal(fresh.status, 'RUNNING');
    assert.notEqual(fresh.job_id, completed.job_id, 'the next request evaluates a fresh generation');
    const stopped = stopOwned();
    if (process.platform === 'win32') await assertProcessesGone(stopped);
    else await new Promise(resolve => setTimeout(resolve, 200));
    const recovered = JSON.parse((await invoke()).lines.join('\n'));
    assert.equal(recovered.status, 'RUNNING');
    assert.notEqual(recovered.job_id, fresh.job_id, 'confirmed dead work is automatically restarted');
  } finally { stopOwned(); await new Promise(resolve => setTimeout(resolve, 100)); }
});

test('async bridge compatibility: a surviving check group prevents retry after both job owners die', { skip: process.platform === 'win32' }, async t => {
  const root = compatibilityFixture(t, owner => {
    const starts = path.join(owner, '.ai-agent-kit/orphan-check-starts.log');
    put(owner, 'orphan-check.mjs', `import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(starts)},process.pid+'\\n');setInterval(()=>{},1000);\n`);
    put(owner, '.ai/verification.json', JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: 'orphan-regression', kind: 'test', command: process.execPath, args: ['orphan-check.mjs'], parser: 'exit', required: true, commit: true, timeout_ms: 20000, tool_version: process.version }] }));
  });
  installVerificationPolicy({ target: root });
  const leftWorkspace = compatibilityWork(root, ['--id', 'ORPHAN-A', '--goal', 'Fix existing output'], 'source').workspace;
  const left = leftWorkspace.execution_root;
  startChatSession({ target: root, adapter: 'codex', sessionId: 'orphan-peer' });
  const rightWorkspace = compatibilityWork(root, ['--id', 'ORPHAN-B', '--goal', 'Fix existing documentation'], 'source', 'orphan-peer').workspace;
  const right = rightWorkspace.execution_root;
  put(left, 'app.py', 'print("changed application")\n'); put(right, 'README.md', 'Changed documentation.\n');
  const request = { root: left, adapter: 'codex', sessionId: 'compatibility-chat', argv: ['chats', 'sync', '--left', 'ORPHAN-A', '--right', 'ORPHAN-B'] };
  const jobs = path.join(compatGit(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']), 'ai-agent-kit/chat-work/jobs');
  const marker = path.join(root, '.ai-agent-kit/orphan-check-starts.log');
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  let active;
  try {
    const first = JSON.parse((await runHostWorkJob(request)).lines[0]);
    const file = path.join(jobs, fs.readdirSync(jobs)[0], 'state.json');
    for (let attempt = 0; !fs.existsSync(marker) && attempt < 150; attempt++) await sleep(100);
    active = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(fs.existsSync(marker), `the pinned check starts: ${JSON.stringify(active)}`);
    const checkPid = Number(fs.readFileSync(marker, 'utf8').trim());
    assert.ok(Number.isSafeInteger(active.worker_pid));
    process.kill(active.pid, 'SIGKILL');
    await sleep(100);
    process.kill(active.worker_pid, 'SIGKILL');
    // The group leader and supervisor are gone; their check process remains.
    for (let attempt = 0; attempt < 50; attempt++) {
      let ownersAlive = false;
      for (const pid of [active.pid, active.worker_pid]) try { process.kill(pid, 0); ownersAlive = true; } catch (error) { if (error.code !== 'ESRCH') throw error; }
      if (!ownersAlive) break;
      await sleep(50);
    }
    for (const pid of [active.pid, active.worker_pid]) assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
    process.kill(checkPid, 0); process.kill(-active.worker_pid, 0);
    const competingSync = syncChatChanges({ target: left, left: leftWorkspace, right: rightWorkspace });
    assert.equal(competingSync.status, 'RUNNING', 'another coordination invocation cannot steal the orphan check group preview lock');
    for (let attempt = 0; attempt < 3; attempt++) {
      const polled = JSON.parse((await runHostWorkJob(request)).lines[0]);
      assert.equal(polled.status, 'RUNNING'); assert.equal(polled.job_id, first.job_id, 'the orphaned check retains its original generation');
      await sleep(150);
    }
    assert.equal(fs.readFileSync(marker, 'utf8'), `${checkPid}\n`, 'polling never launches a second pinned check while the original group survives');
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).nonce, active.nonce);
  } finally {
    // Kill only this fixture's recorded detached groups, including surviving
    // checks whose group leaders have already exited.
    if (fs.existsSync(jobs)) for (const name of fs.readdirSync(jobs)) {
      const file = path.join(jobs, name, 'state.json');
      if (!fs.existsSync(file)) continue;
      const state = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const pid of [state.worker_pid, state.pid]) if (Number.isSafeInteger(pid)) try { process.kill(-pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
    await sleep(100);
  }
});

test('large read-only host receipts preserve complete status and real analysis through native readback', async t => {
  const names = Array.from({ length: 1000 }, (_, index) => `feature_${String(index).padStart(5, '0')}_${'x'.repeat(110)}`);
  const render = side => names.map((name, index) => `export function ${name}() {\n  return ${side === 'left' && index % 2 === 0 ? 1 : side === 'right' && index % 2 === 1 ? 2 : 0};\n}\n`).join('\n');
  const root = compatibilityFixture(t, owner => put(owner, 'large.mjs', render('base')));
  const base = compatGit(root, ['rev-parse', 'HEAD']);
  const history = Array.from({ length: 1000 }, (_, index) => ({ schema_version: 1, task_id: `HISTORY-${index}`, session_key: index.toString(16).padStart(64, '0'), origin_root: root, execution_root: path.join(root, '.ai-agent-kit/worktrees', `history-${index}`), branch: `hunpeolabs/history-${index}`, base_ref: 'main', base_commit: base, common_git_dir: path.join(root, '.git'), scaffold_warnings: Array.from({ length: 12 }, (_, warning) => `Preserved existing scaffold: .agents/skills/${'Kiểm-tra-🚀-'.repeat(8)}/${warning}.md`) }));
  controlMutation(root, (_, append) => { for (const workspace of history) append('chat.workspace', { task_id: workspace.task_id, session_key: workspace.session_key, workspace }); });
  const { createHash } = await import('node:crypto');
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const restore = summary => {
    let body;
    if (summary.details_format === 'json') body = fs.readFileSync(summary.details_path);
    else {
      assert.equal(summary.details_format, 'paged-json');
      const manifest = JSON.parse(fs.readFileSync(summary.details_path, 'utf8'));
      body = Buffer.concat(manifest.parts.map(part => {
        const data = Buffer.from(JSON.parse(fs.readFileSync(path.join(path.dirname(summary.details_path), part.file), 'utf8')).data);
        assert.equal(data.length, part.bytes); assert.equal(hash(data), part.sha256); return data;
      }));
      assert.equal(body.length, manifest.bytes); assert.equal(hash(body), manifest.sha256);
    }
    assert.equal(body.length, summary.bytes); assert.equal(hash(body), summary.sha256);
    return JSON.parse(body);
  };
  const env = { ...process.env, CODEX_THREAD_ID: 'compatibility-chat', AI_AGENT_KIT_ADAPTER: 'codex' };
  for (const key of ['AI_AGENT_KIT_TASK_ID', 'AAK_HOST_ADAPTER', 'AAK_HOST_SESSION_ID', 'AAK_HOST_WORK_BRIDGE']) delete env[key];
  const inspect = argv => {
    const command = ['node', '.ai/scripts/kit.mjs', ...argv].join(' ');
    const hook = spawnSync(process.execPath, [path.join(root, '.ai/scripts/governed_action_gateway.mjs')], { cwd: root, env, input: JSON.stringify({ cwd: root, session_id: 'compatibility-chat', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }), encoding: 'utf8', timeout: 30000 });
    assert.equal(hook.status, 0, hook.stderr);
    assert.equal(JSON.parse(hook.stdout).hookSpecificOutput?.permissionDecision, undefined, hook.stdout);
    const receipt = readHostWorkResult(root, 'compatibility-chat', argv);
    assert.equal(receipt.code, 0); assert.ok(Buffer.byteLength(JSON.stringify(receipt)) <= 65536);
    const summary = JSON.parse(receipt.lines.join('\n'));
    assert.equal(summary.observation_only, true); assert.equal(summary.details_content, 'host-work-result');
    const sessions = controlEvents(root, 'chat.session').length;
    const native = spawnSync(process.execPath, [path.join(root, '.ai/scripts/kit.mjs'), ...argv], { cwd: root, env, encoding: 'utf8', timeout: 5000 });
    assert.equal(native.status, 0, native.stderr); assert.equal(native.stdout.trim(), receipt.lines.join('\n'));
    assert.equal(controlEvents(root, 'chat.session').length, sessions, 'native receipt readback does not rerun the trusted operation');
    const original = restore(summary);
    assert.equal(original.code, receipt.code); assert.equal(original.lines.length, 1);
    return { summary, original: JSON.parse(original.lines[0]) };
  };
  const status = inspect(['chats', 'status']);
  assert.equal(status.summary.workspaces_count, 1000); assert.equal(status.summary.details_format, 'paged-json');
  assert.deepEqual(status.original, { workspaces: history, human_required: false }, 'every historical workspace and Unicode diagnostic survives reconstruction');
  const left = compatibilityWork(root, ['--id', 'CAPACITY-A', '--goal', 'Fix existing calculation behavior'], 'source').workspace.execution_root;
  startChatSession({ target: root, adapter: 'codex', sessionId: 'analysis-peer' });
  const right = compatibilityWork(root, ['--id', 'CAPACITY-B', '--goal', 'Fix another calculation behavior'], 'source', 'analysis-peer').workspace.execution_root;
  put(left, 'large.mjs', render('left')); put(right, 'large.mjs', render('right'));
  const before = [compatGit(left, ['status', '--porcelain=v1']), compatGit(right, ['status', '--porcelain=v1'])];
  const analysis = inspect(['chats', 'compare', '--left', 'CAPACITY-A', '--right', 'CAPACITY-B']);
  assert.equal(analysis.summary.status, 'INDEPENDENT'); assert.deepEqual(analysis.summary.changed_files_count, { left: 1, right: 1 });
  assert.equal(analysis.original.merge.status, 'CLEAN');
  assert.equal(analysis.original.files.left[0].symbols.length, 500); assert.equal(analysis.original.files.right[0].symbols.length, 500);
  assert.deepEqual(new Set([...analysis.original.files.left[0].symbols, ...analysis.original.files.right[0].symbols]), new Set(names), 'real function analysis remains complete above the receipt byte limit');
  assert.deepEqual([compatGit(left, ['status', '--porcelain=v1']), compatGit(right, ['status', '--porcelain=v1'])], before);
});

test('async bridge compatibility: pinned check timeout kills a SIGTERM-resistant command', t => {
  const root = compatibilityFixture(t, owner => {
    put(owner, 'resistant-check.mjs', "import fs from 'node:fs';process.on('SIGTERM',()=>{});fs.writeFileSync('.ai-agent-kit/resistant-ready','ready');setTimeout(()=>{fs.writeFileSync('.ai-agent-kit/resistant-finished','finished');process.exit(0);},6000);\n");
    put(owner, '.ai/verification.json', JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: 'resistant', kind: 'test', command: process.execPath, args: ['resistant-check.mjs'], parser: 'exit', required: true, commit: true, timeout_ms: 1000, tool_version: process.version }] }));
  });
  createTask({ target: root, id: 'HARD-TIMEOUT', goal: 'Verify bounded check termination', acceptanceCriteria: ['A command cannot ignore its pinned timeout'], orchestrate: false });
  installVerificationPolicy({ target: root });
  const began = Date.now();
  const receipt = runDeliveryCheck({ target: root, id: 'HARD-TIMEOUT', check: 'resistant', command: process.execPath, args: ['resistant-check.mjs'], timeoutMs: 1000, authorized: true });
  assert.ok(Date.now() - began < 4000, 'the command cannot defer its one-second timeout to its six-second self-exit');
  assert.equal(fs.readFileSync(path.join(root, '.ai-agent-kit/resistant-ready'), 'utf8'), 'ready', 'the SIGTERM handler was installed before timeout');
  assert.equal(fs.existsSync(path.join(root, '.ai-agent-kit/resistant-finished')), false);
  assert.equal(receipt.status, 'TOOL_ERROR'); assert.equal(receipt.error_code, 'ETIMEDOUT');
  if (process.platform !== 'win32') assert.equal(receipt.signal, 'SIGKILL');
});

test('async bridge compatibility: an expired recorded job never kills an unmarked reused process group', { skip: process.platform === 'win32' }, async t => {
  const root = compatibilityFixture(t);
  const workspace = compatibilityWork(root, ['--id', 'UNMARKED-GROUP', '--goal', 'Fix existing output'], 'source').workspace;
  const request = { root: workspace.execution_root, adapter: 'codex', sessionId: 'compatibility-chat', argv: ['chats', 'coordinate', '--id', 'UNMARKED-GROUP'] };
  const jobs = path.join(compatGit(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']), 'ai-agent-kit/chat-work/jobs');
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  let original, unrelated;
  try {
    const initial = JSON.parse((await runHostWorkJob(request)).lines[0]);
    const file = path.join(jobs, fs.readdirSync(jobs)[0], 'state.json');
    original = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const pid of [original.worker_pid, original.pid]) if (Number.isSafeInteger(pid)) try { process.kill(-pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    await sleep(100);
    const env = { ...process.env }; delete env.AAK_HOST_COORDINATION_JOB_NONCE;
    unrelated = spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { env, detached: true, stdio: 'ignore' }); unrelated.unref();
    const requestedAt = Date.now() - 2000;
    const requestFile = path.join(path.dirname(file), `${original.nonce}.request.json`);
    const expired = JSON.parse(fs.readFileSync(requestFile, 'utf8'));
    fs.writeFileSync(requestFile, JSON.stringify({ ...expired, requested_at: requestedAt, timeout_ms: 1000 }));
    // Simulate a retained numeric group identifier now naming an unrelated
    // process. Its lack of this job's inherited nonce forbids termination.
    fs.writeFileSync(file, JSON.stringify({ ...original, status: 'CONSUMED', pid: null, worker_pid: unrelated.pid, requested_at: requestedAt }));
    const polled = JSON.parse((await runHostWorkJob(request)).lines[0]);
    assert.equal(polled.status, 'RUNNING'); assert.equal(polled.job_id, initial.job_id);
    assert.equal(polled.reason_code, 'GROUP_OWNERSHIP_UNVERIFIED'); assert.equal(polled.human_required, false); assert.equal(polled.poll_after_ms, null);
    assert.match(polled.next_action, /Inspect and recover the existing local job/);
    const again = JSON.parse((await runHostWorkJob(request)).lines[0]);
    assert.equal(again.job_id, initial.job_id); assert.equal(again.reason_code, 'GROUP_OWNERSHIP_UNVERIFIED');
    process.kill(unrelated.pid, 0);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).group_cleanup_requested_at, undefined, 'unmarked or uninspectable groups are never killed on the strength of an old PID');
  } finally {
    for (const pid of [unrelated?.pid, original?.worker_pid, original?.pid]) if (Number.isSafeInteger(pid)) try { process.kill(-pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    await sleep(100);
  }
});

for (const orphanSupervisor of [false, true]) test(`async bridge compatibility: inherited check children are cleaned ${orphanSupervisor ? 'after orphan deadline without concurrent retry' : 'after the executor returns'}`, { skip: process.platform === 'win32' }, async t => {
  if (orphanSupervisor) {
    const probe = spawnSync('/bin/ps', ['-p', String(process.pid), '-o', 'pid='], { encoding: 'utf8', timeout: 1000 });
    if (probe.error || probe.status !== 0) { t.skip('Native process ownership inspection is unavailable in this sandbox; orphan cleanup must remain RUNNING.'); return; }
  }
  const root = compatibilityFixture(t, owner => {
    const starts = path.join(owner, '.ai-agent-kit/descendant-check-starts.log'), childPid = path.join(owner, '.ai-agent-kit/descendant-check.pid');
    const descendant = `const fs=require('node:fs');process.on('SIGTERM',()=>{});fs.writeFileSync(${JSON.stringify(childPid)},String(process.pid));setTimeout(()=>process.exit(0),30000);`;
    put(owner, 'descendant-check.mjs', `import fs from 'node:fs';import{spawn}from'node:child_process';fs.appendFileSync(${JSON.stringify(starts)},'started\\n');process.on('SIGTERM',()=>{});spawn(process.execPath,['-e',${JSON.stringify(descendant)}],{stdio:'inherit'});setInterval(()=>{},1000);\n`);
    put(owner, '.ai/verification.json', JSON.stringify({ schema_version: 1, review_required: false, runner: { command: process.execPath, args: ['-e', 'process.exit(0)'], max_turns: 1, timeout_ms: 1000, max_total_ms: 12000 }, checks: [{ id: 'descendants', kind: 'test', command: process.execPath, args: ['descendant-check.mjs'], parser: 'exit', required: true, commit: true, timeout_ms: 1500, tool_version: process.version }] }));
  });
  installVerificationPolicy({ target: root });
  const leftWorkspace = compatibilityWork(root, ['--id', 'DESCENDANT-A', '--goal', 'Fix existing output'], 'source').workspace;
  startChatSession({ target: root, adapter: 'codex', sessionId: 'descendant-peer' });
  const rightWorkspace = compatibilityWork(root, ['--id', 'DESCENDANT-B', '--goal', 'Fix existing documentation'], 'source', 'descendant-peer').workspace;
  put(leftWorkspace.execution_root, 'app.py', 'print("changed application")\n'); put(rightWorkspace.execution_root, 'README.md', 'Changed documentation.\n');
  const request = { root: leftWorkspace.execution_root, adapter: 'codex', sessionId: 'compatibility-chat', argv: ['chats', 'sync', '--left', 'DESCENDANT-A', '--right', 'DESCENDANT-B'] };
  const jobs = path.join(compatGit(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']), 'ai-agent-kit/chat-work/jobs');
  const starts = path.join(root, '.ai-agent-kit/descendant-check-starts.log'), childPidFile = path.join(root, '.ai-agent-kit/descendant-check.pid');
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const exists = pid => { try { process.kill(pid, 0); return true; } catch (error) { if (error.code === 'ESRCH') return false; throw error; } };
  let active, file;
  try {
    const initial = JSON.parse((await runHostWorkJob(request)).lines[0]);
    file = path.join(jobs, fs.readdirSync(jobs)[0], 'state.json');
    for (let attempt = 0; !fs.existsSync(childPidFile) && attempt < 150; attempt++) await sleep(50);
    active = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(fs.existsSync(childPidFile), `the inherited pinned child starts: ${JSON.stringify(active)}`);
    const childPid = Number(fs.readFileSync(childPidFile, 'utf8'));
    assert.equal(exists(childPid), true);
    if (orphanSupervisor) process.kill(active.pid, 'SIGKILL');
    let ready;
    for (let attempt = 0; attempt < 100; attempt++) {
      ready = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (ready.status === 'READY') break;
      await sleep(100);
    }
    assert.equal(ready.status, 'READY', JSON.stringify(ready));
    if (orphanSupervisor) {
      assert.equal(exists(childPid), true, 'the timeout kills its direct command, leaving an inherited child for group recovery');
      const completed = JSON.parse((await runHostWorkJob(request)).lines[0]);
      assert.equal(completed.status, 'COMPLETED'); assert.equal(completed.job_id, initial.job_id);
      const waiting = JSON.parse((await runHostWorkJob(request)).lines[0]);
      assert.equal(waiting.status, 'RUNNING'); assert.equal(waiting.job_id, initial.job_id, 'consuming READY cannot launch a concurrent generation');
      const competing = syncChatChanges({ target: root, left: leftWorkspace, right: rightWorkspace });
      assert.equal(competing.status, 'RUNNING', 'a competing sync retains the timed-out executor group preview lock');
      assert.equal(fs.readFileSync(starts, 'utf8'), 'started\n');
      let cleanup;
      for (let attempt = 0; attempt < 40; attempt++) {
        cleanup = JSON.parse((await runHostWorkJob(request)).lines[0]);
        if (cleanup.result_summary?.reported_status === 'TIME_BUDGET_EXHAUSTED') break;
        await sleep(200);
      }
      assert.equal(cleanup.result_summary?.reported_status, 'TIME_BUDGET_EXHAUSTED');
      assert.equal(cleanup.observation_only, true); assert.equal(cleanup.source_revalidation_required, true);
    }
    for (let attempt = 0; exists(childPid) && attempt < 100; attempt++) await sleep(20);
    assert.equal(exists(childPid), false, 'the existing supervisor or bounded orphan poll cleans the inherited process group');
    assert.equal(fs.readFileSync(starts, 'utf8'), 'started\n', 'cleanup does not execute the check again');
    const recorded = JSON.parse(fs.readFileSync(file, 'utf8'));
    const budget = JSON.parse(fs.readFileSync(path.join(path.dirname(file), `${recorded.nonce}.request.json`), 'utf8'));
    assert.equal(budget.timeout_ms, 12000, 'cleanup uses the validated project wall budget');
  } finally {
    const states = [active];
    if (file && fs.existsSync(file)) states.push(JSON.parse(fs.readFileSync(file, 'utf8')));
    for (const state of states.filter(Boolean)) for (const pid of [state.worker_pid, state.pid]) if (Number.isSafeInteger(pid)) try { process.kill(-pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    await sleep(100);
  }
});
