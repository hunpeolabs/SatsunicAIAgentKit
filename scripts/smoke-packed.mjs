import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { MENDIX_SKILLS, MENDIX_RULES } from "../src/mendix/guidance.mjs";
import { pathToFileURL } from "node:url";
import { runSmokeCommand, NPM_UPDATE_SUITE_TIMEOUT_MS } from "./harness/smoke-command.mjs";

const workspace = process.cwd();
const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ai-agent-kit-packed-"));
const packageData = JSON.parse(fs.readFileSync(path.join(workspace, "package.json"), "utf8"));
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

function execute(command, args, cwd, options = {}) {
  return runSmokeCommand(command, args, cwd, {
    ...options,
    env: {
      ...process.env,
      npm_config_cache: path.join(temporaryRoot, "npm-cache"),
      npm_config_logs_dir: path.join(temporaryRoot, "npm-logs"),
      ...(options.env ?? {})
    }
  });
}

try {
  const packOutput = execute(npmCommand, ["pack", "--json", "--pack-destination", temporaryRoot], workspace).stdout;
  const jsonStart = Math.max(0, packOutput.lastIndexOf("\n[") + 1);
  const packResult = JSON.parse(packOutput.slice(jsonStart));
  const packedPaths = packResult[0].files.map((entry) => entry.path);
  const forbiddenPackageState = packedPaths.filter((entry) =>
    entry.includes("/.ai/local/")
    || entry.includes("/.codegraph/")
    || entry.includes("/.cocoindex_code/")
    || entry.includes("/__pycache__/")
    || entry.startsWith(".ai-agent-kit/")
    || entry.startsWith("docs/approvals/")
    || /\.py[co]$/.test(entry)
  );
  assert.deepEqual(forbiddenPackageState, [], `package contains local or generated state: ${forbiddenPackageState.join(", ")}`);
  for (const file of ["dist/src/mendix/read-context.mjs", "dist/src/mendix/intent.mjs", "dist/src/mendix/diagnostics.mjs", "dist/src/mendix/setup.mjs", "dist/src/mendix/bridge.mjs", "dist/src/mendix/install-io.mjs", "dist/src/mendix/binding-template.mjs", "dist/src/mendix/toolchain.json", "assets/mendix/mendix-development/SKILL.md"]) assert.ok(packedPaths.includes(file), `Missing opt-in asset: ${file}`);
  for (const file of ["dist/src/language-pipelines.mjs", "dist/src/language-support.mjs", "dist/src/language-picker.mjs", "docs/language-support.md", "assets/enterprise-ai-agent-os/.ai/guides/language-verification.md", "assets/enterprise-ai-agent-os/.ai/scripts/check_mendix_model.mjs", ...["rust", "c-cpp", "dart", "swift", "mendix"].map(name => `assets/enterprise-ai-agent-os/.ai/quality-profiles/${name}.yaml`)]) assert.ok(packedPaths.includes(file), `Missing language support asset: ${file}`);
  for (const file of ["dist/src/quality-gates.mjs", "dist/src/quality-source.mjs", "dist/src/quality-python.py", "assets/enterprise-ai-agent-os/.ai/guides/reuse-configuration.md"]) assert.ok(packedPaths.includes(file), `Missing quality asset: ${file}`);
  for (const file of ["chat-workspace.mjs", "chat-change-analysis.mjs", "chat-sync.mjs", "chat-group-sync.mjs", "chat-coordination.mjs", "chat-coordination-report.mjs", "chat-tool-routing.mjs", "chat-delivery.mjs", "host-work-job.mjs"]) assert.ok(packedPaths.includes(`dist/src/${file}`), `Missing concurrent chat runtime: ${file}`);
  const tarball = path.join(temporaryRoot, packResult[0].filename);
  for (const [skill, resources] of Object.entries(MENDIX_SKILLS)) for (const rel of resources) assert.ok(packedPaths.includes(`assets/mendix/${skill}/${rel}`), `Missing Mendix guidance: ${skill}/${rel}`);
  for (const name of MENDIX_RULES) assert.ok(packedPaths.includes(`assets/mendix/${name}`), `Missing Mendix rule: ${name}`);
  assert.ok(packedPaths.includes("dist/src/mendix/guidance.mjs"));
  const packedCliRoot = path.join(temporaryRoot, "packed-cli");
  fs.mkdirSync(packedCliRoot);
  execute("git", ["init"], packedCliRoot);
  fs.writeFileSync(path.join(packedCliRoot, "package.json"), `${JSON.stringify({ name: "packed-cli-runner", private: true })}\n`);
  execute(npmCommand, ["install", tarball], packedCliRoot, { env: { AI_AGENT_KIT_LANGUAGES: "python" } });
  const packedCli = path.join(packedCliRoot, "node_modules", "@hunpeolabs", "ai-agent-kit", "dist", "bin", "ai-agent-kit.mjs");
  const executePacked = (args, cwd, options) => execute(process.execPath, [packedCli, ...args], cwd, options);
  const contextFixture = path.join(temporaryRoot, "context output fixture");
  fs.mkdirSync(contextFixture);
  execute("git", ["init"], contextFixture);
  executePacked(["runtime", "task", "create", "--id", "OUTPUT-SMOKE", "--goal", "Preserve packaged output",
    "--acceptance", "Recover complete failure log", "--approval-hash", "smoke-local", "--tool", "read", "--path", "src/**"], contextFixture);
  const chatModule = path.join(packedCliRoot, "node_modules", "@hunpeolabs", "ai-agent-kit", "dist/src/chat-session.mjs");
  // Release the packed native SQLite module before the later reinstall and
  // cleanup: Windows keeps a loaded .node library locked for the process lifetime.
  execute(process.execPath, ["--input-type=module", "-e", `
    import { startChatSession, bindChatTask } from ${JSON.stringify(pathToFileURL(chatModule).href)};
    const target = process.cwd();
    const session = startChatSession({ target, adapter: "codex", sessionId: "packed-output" });
    bindChatTask({ target, id: "OUTPUT-SMOKE", session });
  `], contextFixture);
  const contextCall = (args, input) => JSON.parse(executePacked(["context", ...args, "--id", "OUTPUT-SMOKE"], contextFixture,
    { input, env: { AAK_HOST_ADAPTER: "codex", AAK_HOST_SESSION_ID: "packed-output" } }).stdout);
  const log = "Tiếng Việt 🐈\n".repeat(1200) + "FAILED: packed sentinel\n";
  const output = contextCall(["store", "--stdin", "--exit-code", "2"], log);
  assert.equal(output.exit_code, 2);
  assert.equal(output.is_error, true);
  assert.match(contextCall(["search", "--ref", output.ref, "--query", "sentinel"]).hits[0].text, /FAILED/);
  let outputOffset = 0, outputText = "";
  do {
    const page = contextCall(["read", "--ref", output.ref, "--offset", String(outputOffset)]);
    outputText += page.text; outputOffset = page.next_offset;
  } while (outputOffset !== null);
  assert.equal(outputText, log);
  assert.equal(contextCall(["resume"]).verification.status, "BLOCKED");
  assert.ok(contextCall(["stats"]).retrieval_calls >= 3);

  // Verify concurrent ownership from the installed tarball itself. All module
  // imports run in short-lived children so native SQLite remains unloadable on
  // Windows before the later package reinstall and cleanup.
  const concurrent = path.join(temporaryRoot, "packed concurrent app"); fs.mkdirSync(concurrent);
  execute("git", ["init", "-q", "-b", "dev"], concurrent);
  execute("git", ["config", "user.name", "Packed smoke"], concurrent);
  execute("git", ["config", "user.email", "smoke@example.invalid"], concurrent);
  execute("git", ["config", "core.autocrlf", "true"], concurrent);
  execute("git", ["config", "core.filemode", "false"], concurrent);
  const arithmetic = "export function add(a, b) {\n  return a + b;\n}\n\n// Independent arithmetic operations share one source file.\n// Separate task commits must retain their own changes.\n// Combined verification checks both omitted and signed inputs.\n\nexport function multiply(a, b) {\n  return a * b;\n}\n";
  fs.writeFileSync(path.join(concurrent, ".gitignore"), ".ai-agent-kit/\n");
  fs.writeFileSync(path.join(concurrent, "README.md"), "Existing arithmetic application.\n");
  fs.writeFileSync(path.join(concurrent, "app.mjs"), arithmetic);
  fs.writeFileSync(path.join(concurrent, "check.mjs"), "import assert from 'node:assert/strict';import fs from 'node:fs';import {add,multiply} from './app.mjs';assert.equal(add(2,3),5);assert.equal(add(-2,2),0);assert.equal(add(),0);assert.equal(multiply(2,3),6);assert.equal(multiply(-2,3),-6);assert.equal(multiply(3),3);fs.appendFileSync('.ai-agent-kit/check-runs.log',JSON.stringify({cwd:process.cwd(),sum:add(),product:multiply(3)})+'\\n');\n");
  fs.mkdirSync(path.join(concurrent, ".ai"));
  fs.writeFileSync(path.join(concurrent, ".ai/verification.json"), JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: "arithmetic", kind: "test", command: process.execPath, args: ["check.mjs"], parser: "exit", required: true, commit: true, timeout_ms: 10000, tool_version: process.version }] }));
  execute("git", ["add", "."], concurrent); execute("git", ["commit", "-qm", "test(smoke): pin concurrent arithmetic fixture"], concurrent);
  const verificationModule = path.join(packedCliRoot, "node_modules/@hunpeolabs/ai-agent-kit/dist/src/verification.mjs");
  execute(process.execPath, ["--input-type=module", "-e", `import {startChatSession} from ${JSON.stringify(pathToFileURL(chatModule).href)};import {installVerificationPolicy} from ${JSON.stringify(pathToFileURL(verificationModule).href)};const target=process.cwd();installVerificationPolicy({target});for(const sessionId of ['packed-chat-a','packed-chat-b'])startChatSession({target,adapter:'codex',sessionId});`], concurrent);
  fs.writeFileSync(path.join(concurrent, "staged.txt"), "Preserve staged origin work.\n"); execute("git", ["add", "staged.txt"], concurrent);
  fs.appendFileSync(path.join(concurrent, "README.md"), "Preserve unstaged origin notes.\n");
  const originStatus = execute("git", ["status", "--porcelain=v1"], concurrent).stdout;
  const originStaged = execute("git", ["diff", "--cached", "--binary"], concurrent).stdout;
  const originUnstaged = execute("git", ["diff", "--binary"], concurrent).stdout;
  const chatEnv = sessionId => ({ AAK_HOST_ADAPTER: "codex", AAK_HOST_SESSION_ID: sessionId, CODEX_THREAD_ID: "", AAK_HOST_WORK_BRIDGE: "1" });
  const startPackedWork = (id, sessionId) => JSON.parse(executePacked(["work", "--target", concurrent, "--id", id, "--goal", "Fix existing arithmetic behavior", "--acceptance", "Preserve signed inputs and handle omitted operands", "--format", "json"], concurrent, { env: chatEnv(sessionId) }).stdout);
  const firstChat = startPackedWork("PACKED-CHAT-A", "packed-chat-a"), secondChat = startPackedWork("PACKED-CHAT-B", "packed-chat-b");
  const left = firstChat.workspace.execution_root, right = secondChat.workspace.execution_root;
  assert.notEqual(left, right); assert.notEqual(left, concurrent); assert.notEqual(right, concurrent);
  assert.notEqual(firstChat.workspace.branch, secondChat.workspace.branch);
  fs.writeFileSync(path.join(left, "app.mjs"), arithmetic.replace("return a + b;", "return (a ?? 0) + (b ?? 0);").replaceAll("\n", "\r\n"));
  fs.writeFileSync(path.join(right, "app.mjs"), arithmetic.replace("return a * b;", "return a * (b ?? 1);").replaceAll("\n", "\r\n"));
  const compareArgs = ["--left", "PACKED-CHAT-A", "--right", "PACKED-CHAT-B"];
  const dirtyComparison = JSON.parse(executePacked(["chats", "compare", ...compareArgs], concurrent, { env: chatEnv("packed-chat-a") }).stdout);
  assert.equal(dirtyComparison.status, "INDEPENDENT", JSON.stringify(dirtyComparison)); assert.equal(dirtyComparison.merge.status, "CLEAN", JSON.stringify(dirtyComparison));
  for (const [root, message] of [[left, "fix(smoke): handle omitted addition inputs"], [right, "fix(smoke): handle omitted multiplication input"]]) { execute("git", ["add", "app.mjs"], root); execute("git", ["commit", "-qm", message], root); }
  const comparison = JSON.parse(executePacked(["chats", "compare", ...compareArgs], concurrent, { env: chatEnv("packed-chat-a") }).stdout);
  assert.equal(comparison.status, "INDEPENDENT", JSON.stringify(comparison)); assert.equal(comparison.merge.status, "CLEAN", JSON.stringify(comparison));
  const combined = JSON.parse(executePacked(["chats", "sync", ...compareArgs], concurrent, { env: chatEnv("packed-chat-a") }).stdout);
  assert.equal(combined.status, "SYNCED", JSON.stringify(combined.local_checks));
  assert.ok(combined.local_checks.checks.some(check => check.id === "arithmetic" && check.status === "PASSED"));
  const checked = JSON.parse(fs.readFileSync(path.join(combined.preview_root, ".ai-agent-kit/check-runs.log"), "utf8").trim());
  assert.equal(fs.realpathSync(checked.cwd), fs.realpathSync(combined.preview_root)); assert.equal(checked.sum, 0); assert.equal(checked.product, 3);
  const mergeRequests = JSON.parse(executePacked(["chats", "mrs", ...compareArgs], concurrent, { env: chatEnv("packed-chat-a") }).stdout).merge_requests;
  assert.equal(mergeRequests.length, 2); assert.deepEqual(mergeRequests.map(mr => mr.branch), [firstChat.workspace.branch, secondChat.workspace.branch]);
  assert.ok(mergeRequests.every(mr => mr.own_changes_only));
  const firstDiff = execute("git", ["diff", `${firstChat.workspace.base_commit}...${firstChat.workspace.branch}`, "--", "app.mjs"], concurrent).stdout;
  const secondDiff = execute("git", ["diff", `${secondChat.workspace.base_commit}...${secondChat.workspace.branch}`, "--", "app.mjs"], concurrent).stdout;
  assert.match(firstDiff, /\+  return \(a \?\? 0\) \+ \(b \?\? 0\);/); assert.doesNotMatch(firstDiff, /\+  return a \* \(b \?\? 1\);/);
  assert.match(secondDiff, /\+  return a \* \(b \?\? 1\);/); assert.doesNotMatch(secondDiff, /\+  return \(a \?\? 0\) \+ \(b \?\? 0\);/);
  assert.equal(execute("git", ["status", "--porcelain=v1"], concurrent).stdout, originStatus);
  assert.equal(execute("git", ["diff", "--cached", "--binary"], concurrent).stdout, originStaged);
  assert.equal(execute("git", ["diff", "--binary"], concurrent).stdout, originUnstaged);
  assert.equal(fs.readFileSync(path.join(concurrent, "app.mjs"), "utf8"), arithmetic);
  assert.equal(execute("git", ["remote"], concurrent).stdout.trim(), "");
  fs.rmSync(concurrent, { recursive: true, force: true });
  console.log("packed concurrent chats passed: isolated branches, preserved WIP, real combined checks and two own MR diffs");
  const fixture = path.join(temporaryRoot, "fixture");
  fs.mkdirSync(fixture);
  execute("git", ["init"], fixture);

  const versionResult = executePacked(["--version"], fixture);
  const versionOutput = `${versionResult.stdout}${versionResult.stderr}`;
  assert.match(versionOutput, new RegExp(packageData.version.replaceAll(".", "\\.")));

  const activationResult = executePacked([], fixture);
  const activationOutput = `${activationResult.stdout}${activationResult.stderr}`;
  assert.match(activationOutput, /Choose how to import the kit into this project/);
  assert.match(activationOutput, /Interactive input is unavailable/);
  assert.equal(fs.existsSync(path.join(fixture, ".ai-agent-kit")), false);

  const dryRunResult = executePacked(
    ["bootstrap", "--dry-run"],
    fixture
  );
  const dryRunOutput = `${dryRunResult.stdout}${dryRunResult.stderr}`;
  assert.match(dryRunOutput, /AI Agent Kit Bootstrap: DRY RUN/);
  assert.equal(fs.existsSync(path.join(fixture, ".ai-agent-kit")), false);

  fs.writeFileSync(path.join(fixture, "App.mpr"), "discovery-only fixture");
  const mendixDry = executePacked(["bootstrap", "--agents", "codex", "--dry-run", "--mendix"], fixture);
  assert.match(mendixDry.stdout, /PLANNED/);
  assert.equal(fs.existsSync(path.join(fixture, ".ai-agent-kit/mendix")), false);
  fs.rmSync(path.join(fixture, "App.mpr"));

  // Exercise selective language installation from the packed CLI, then add a
  // second language using the installed, offline-bound update entrypoint.
  const selective = path.join(temporaryRoot, "python selective");
  fs.mkdirSync(selective); execute("git", ["init"], selective);
  fs.writeFileSync(path.join(selective, "pyproject.toml"), '[project]\nname="sample"\nversion="0.1.0"\n');
  fs.writeFileSync(path.join(selective, "test_app.py"), "def test_app(): assert 1+1 == 2\n");
  executePacked(["bootstrap", "--agents", "codex,claude"], selective);
  assert.equal(fs.existsSync(path.join(selective, ".ai/quality-profiles/python.yaml")), true);
  assert.equal(fs.existsSync(path.join(selective, ".ai/quality-profiles/rust.yaml")), false);
  assert.equal(fs.existsSync(path.join(selective, ".ai/scripts/check_mendix_model.mjs")), false);
  const verificationBefore = fs.readFileSync(path.join(selective, ".ai/verification.json"), "utf8");
  fs.writeFileSync(path.join(selective, "Cargo.toml"), '[package]\nname="worker"\n');
  execute(process.execPath, [path.join(selective, ".ai/scripts/kit.mjs"), "update", "--apply"], selective);
  assert.equal(fs.existsSync(path.join(selective, ".ai/quality-profiles/rust.yaml")), true);
  assert.equal(fs.readFileSync(path.join(selective, ".ai/verification.json"), "utf8"), verificationBefore);
  console.log("packed selective language installation and local expansion passed");

  // npx runs the package outside the application dependency tree. Exercise the
  // installed hook files themselves, with no local package.json/node_modules.
  const externalFixture = path.join(temporaryRoot, "external bootstrap with spaces");
  fs.mkdirSync(externalFixture);
  execute("git", ["init"], externalFixture);
  executePacked(["bootstrap", "--agents", "codex,claude", "--languages", "python"], externalFixture);
  assert.equal(fs.existsSync(path.join(externalFixture, "package.json")), false);
  assert.equal(fs.existsSync(path.join(externalFixture, "node_modules")), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(externalFixture, ".ai/verification.json"))).quality_gates.version, 1);
  assert.ok(fs.existsSync(path.join(externalFixture, ".ai/guides/reuse-configuration.md")));
  const qualityModule = path.join(packedCliRoot, "node_modules/@hunpeolabs/ai-agent-kit/dist/src/quality-gates.mjs");
  fs.writeFileSync(path.join(externalFixture, "app.py"), 'SERVICE_URL = "https://production.example.invalid"\ndef total(a, b): return a+b\n');
  const qualityResult = execute(process.execPath, ["--input-type=module", "-e", `import {assessQualityRequirements} from ${JSON.stringify(pathToFileURL(qualityModule).href)}; console.log(JSON.stringify(assessQualityRequirements(process.cwd(), {quality_gates:{version:1}}, {changed_paths:["app.py"], affected_paths:["app.py"], unknown:false})))`], externalFixture);
  const packedQuality = JSON.parse(qualityResult.stdout);
  assert.equal(packedQuality.scan.status, "COMPLETE");
  assert.ok(packedQuality.required_profiles.includes("configuration"));
  assert.ok(packedQuality.scan.findings.some(f => f.type === "configuration-literal"));
  fs.rmSync(path.join(externalFixture, "app.py"));

  for (const adapter of ["codex", "claude"]) {
    const invoke = (script, event) => JSON.parse(execute(process.execPath,
      [path.join(externalFixture, `.ai/scripts/${script}.mjs`)], externalFixture, {
        env: { AI_AGENT_KIT_ADAPTER: adapter, AI_AGENT_KIT_TASK_ID: "", CLAUDE_ENV_FILE: "" },
        input: JSON.stringify({ session_id: `packed-${adapter}`, ...event })
      }).stdout);
    assert.match(invoke("chat_session", { hook_event_name: "SessionStart" }).hookSpecificOutput?.additionalContext ?? "", /binding is ready/);
    assert.deepEqual(invoke("governed_action_gateway", { tool_name: "Read" }), {});
    assert.deepEqual(invoke("final_task_report", { hook_event_name: "Stop" }), {});
  }

  const runtimeCreate = executePacked(
    [
      "runtime", "task", "create",
      "--id", "SMOKE-001", "--goal", "Verify packaged runtime",
      "--acceptance", "Task state persists", "--approval-hash", "smoke-approval",
      "--tool", "read", "--path", "src/**"
    ],
    fixture
  );
  assert.match(runtimeCreate.stdout, /"state": "DISCOVER"/);
  const runtimeStatus = executePacked(
    ["runtime", "task", "status", "--id", "SMOKE-001"],
    fixture, { expectedStatus: 1 }
  );
  const status = JSON.parse(runtimeStatus.stdout);
  assert.equal(status.task_id, "SMOKE-001");
  assert.equal(status.status, "BLOCKED");
  assert.match(status.next_action, /policy/i);
  assert.equal(status.routing.effective_request, "Verify packaged runtime");
  assert.ok(fs.existsSync(path.join(fixture, ".ai-agent-kit", "runtime", "tasks", "SMOKE-001.json")));
  fs.writeFileSync(path.join(fixture, ".ai-agent-kit", "runtime", "smoke-evidence.txt"), "packed runtime evidence\n");

  const teamPlan = executePacked(["team", "plan", "--id", "SMOKE-001"], fixture);
  assert.match(teamPlan.stdout, /"team_type": "SOLO"/);
  const teamStart = executePacked(["team", "start", "--id", "SMOKE-001", "--adapter", "other"], fixture);
  assert.match(teamStart.stdout, /"execution_mode": "SERIAL_PERSONAS"/);
  const completeAssignment = (assignment, agent, evidenceHash) => {
    const context = JSON.parse(executePacked(["team", "context", "--id", "SMOKE-001"], fixture).stdout);
    const claim = JSON.parse(executePacked(["team", "claim", "--id", "SMOKE-001", "--assignment", assignment, "--agent", agent, "--expected-revision", String(context.revision)], fixture).stdout);
    const handoffFile = `.ai-agent-kit/runtime/${assignment}-handoff-input.json`;
    fs.writeFileSync(path.join(fixture, handoffFile), `${JSON.stringify({ brief_hash: context.brief_hash, facts: [`${assignment} completed`], evidence: [{ path: ".ai-agent-kit/runtime/smoke-evidence.txt", line_start: 1, line_end: 1 }], status: "COMPLETED" })}\n`);
    const handoff = JSON.parse(executePacked(["team", "handoff", "--id", "SMOKE-001", "--claim", claim.claim.claim_id, "--agent", agent, "--expected-revision", String(claim.revision), "--file", handoffFile], fixture).stdout);
    executePacked(["team", "record", "--id", "SMOKE-001", "--assignment", assignment, "--status", "COMPLETED", "--handoff-hash", handoff.handoff_hash, "--evidence-hash", evidenceHash, "--tokens", "100", "--actions", "1", "--duration-seconds", "10"], fixture);
  };
  completeAssignment("implementation-engineer", "smoke-implementer", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  completeAssignment("independent-reviewer", "smoke-reviewer", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
  const teamReport = executePacked(["team", "report", "--id", "SMOKE-001"], fixture);
  assert.match(teamReport.stdout, /"status": "READY"/);

  const simulation = executePacked(
    ["policy", "simulate", "--id", "SMOKE-001", "--tool", "read", "--path", "src/example.mjs"],
    fixture
  );
  assert.match(simulation.stdout, /"mode": "SIMULATION"/);
  assert.match(simulation.stdout, /"executed": false/);

  const evalResult = executePacked(
    ["eval", "replay", "--fixture", path.join(workspace, "test/fixtures/v070/eval-pass.json")],
    fixture
  );
  assert.match(evalResult.stdout, /"status": "PASSED"/);

  const systemDesignPrompt = executePacked(
    ["prompt", "design-system"],
    fixture
  );
  assert.match(systemDesignPrompt.stdout, /design-scalable-systems/);
  assert.match(systemDesignPrompt.stdout, /READY_FOR_REVIEW/);

  const demoResult = executePacked(
    ["demo", "--otlp"],
    fixture
  );
  assert.match(demoResult.stdout, /"status": "GENERATED"/);
  for (const relPath of ["index.html", "proof.json", "proof-card.md", "trust-badge.svg", "proof.otlp.json"]) {
    assert.ok(fs.existsSync(path.join(fixture, ".ai-agent-kit", "demo", relPath)), `packed demo missing ${relPath}`);
  }

  execute("git", ["config", "user.email", "smoke@example.invalid"], fixture);
  execute("git", ["config", "user.name", "Smoke"], fixture);
  fs.mkdirSync(path.join(fixture, "src"), { recursive: true });
  fs.writeFileSync(path.join(fixture, "src/smoke.mjs"), "export const smoke = 1;\n");
  execute("git", ["add", "src/smoke.mjs"], fixture);
  execute("git", ["commit", "-m", "smoke base"], fixture);
  const traceLab = executePacked(["tracelab", "run", "--scenario", "production-bug"], fixture);
  assert.match(traceLab.stdout, /"status": "RECOVERED"/);
  const pluginPreview = executePacked(["plugin", "init", "--plugin-id", "packed-review"], fixture);
  assert.match(pluginPreview.stdout, /"status": "PREVIEW"/);
  assert.equal(fs.existsSync(path.join(fixture, "plugins/packed-review")), false);
  const pluginCreated = executePacked(["plugin", "init", "--plugin-id", "packed-review", "--apply"], fixture);
  assert.match(pluginCreated.stdout, /"status": "CREATED"/);
  assert.ok(fs.existsSync(path.join(fixture, "plugins/packed-review/plugin.json")));
  execute("git", ["add", "plugins/packed-review"], fixture);
  execute("git", ["commit", "-m", "add packed plugin fixture"], fixture);
  executePacked(["decision", "record", "--decision-id", "PACKED-DEC", "--event-id", "packed-dec-1", "--actor", "smoke", "--question", "Why trace?", "--choice", "recoverable", "--rationale", "portable evidence", "--artifact", "src/smoke.mjs"], fixture);
  executePacked(["decision", "transition", "--decision-id", "PACKED-DEC", "--event-id", "packed-dec-2", "--action", "approve", "--actor", "smoke", "--rationale", "fixture approval"], fixture);
  executePacked(["run", "record", "--run-id", "PACKED-RUN", "--event-id", "packed-run-1", "--phase", "start", "--actor", "smoke", "--decision-id", "PACKED-DEC"], fixture);
  const why = executePacked(["why", "src/smoke.mjs"], fixture);
  assert.match(why.stdout, /"status": "EXPLAINED"/);
  executePacked(["run", "export", "--run-id", "PACKED-RUN", "--output", ".ai-agent-kit/exports/PACKED-RUN.aakrun"], fixture);
  const bundle = executePacked(["run", "verify", "--file", ".ai-agent-kit/exports/PACKED-RUN.aakrun"], fixture);
  assert.match(bundle.stdout, /"status": "VERIFIED"/);
  const control = executePacked(["control", "view"], fixture, { expectedStatus: 1 });
  assert.match(control.stdout, /"status": "ATTENTION"/);
  const controlSnapshot = JSON.parse(fs.readFileSync(JSON.parse(control.stdout).files.json, "utf8"));
  assert.ok(controlSnapshot.pipelines.some(task => task.status === "BLOCKED" && task.blocker_count > 0));
  const pulseScan = executePacked(["pulse", "scan", "--task-id", "PULSE-SMOKE", "--format", "text"], fixture);
  assert.match(pulseScan.stdout, /Architecture Pulse: COMPLETE/);
  assert.ok(fs.existsSync(path.join(fixture, ".ai-agent-kit/pulse/tasks/PULSE-SMOKE.json")));
  const pulseDoctor = executePacked(["pulse", "doctor"], fixture);
  assert.match(pulseDoctor.stdout, /"status": "READY"/);
  const pulseDiff = executePacked(["pulse", "diff", "--base", "HEAD", "--head", "working-tree", "--format", "text"], fixture);
  assert.match(pulseDiff.stdout, /Architecture Pulse diff/);
  const pulseSarif = executePacked(["pulse", "sarif", "--file", ".ai-agent-kit/pulse/tasks/PULSE-SMOKE.json", "--output", ".ai-agent-kit/pulse/results/packed.sarif"], fixture);
  assert.match(pulseSarif.stdout, /"status": "CREATED"/);
  const pulseTrend = executePacked(["pulse", "trend", "record", "--file", ".ai-agent-kit/pulse/tasks/PULSE-SMOKE.json"], fixture);
  assert.match(pulseTrend.stdout, /"status": "RECORDED"/);
  const localEnvironment = { CI: "false", GITHUB_ACTIONS: "false", GITLAB_CI: "false", BUILDKITE: "false", CIRCLECI: "false", JENKINS_URL: "false", TF_BUILD: "false" };
  const pulseBaseline = executePacked(["pulse", "baseline", "create", "--name", "packed"], fixture, { env: localEnvironment });
  assert.match(pulseBaseline.stdout, /"status": "CREATED"/);
  const pulseInspect = executePacked(["pulse", "baseline", "inspect", "--baseline", ".ai-agent-kit/pulse/baselines/packed.json"], fixture);
  assert.match(pulseInspect.stdout, /"status": "VERIFIED"/);
  const pulseVerify = executePacked(["pulse", "baseline", "verify", "--baseline", ".ai-agent-kit/pulse/baselines/packed.json"], fixture);
  assert.match(pulseVerify.stdout, /"status": "VERIFIED"/);
  const pulseCheck = executePacked(["pulse", "check", "--baseline", ".ai-agent-kit/pulse/baselines/packed.json", "--format", "text"], fixture);
  assert.match(pulseCheck.stdout, /Architecture Pulse comparison: STABLE/);
  executePacked(
    ["runtime", "task", "create", "--id", "MEM-SMOKE", "--goal", "Verify packed shared memory"],
    fixture
  );
  const memoryProposal = JSON.parse(executePacked(
    ["runtime", "memory", "propose", "--id", "MEM-SMOKE", "--title", "Packed memory rule", "--content", "Packed shared memory uses a transactional local store.", "--source", "src/smoke.mjs", "--created-by", "smoke-agent"],
    fixture
  ).stdout);
  assert.equal(memoryProposal.schema_version, 3);
  const memoryApproval = JSON.parse(executePacked(
    ["runtime", "memory", "approve", "--memory-id", memoryProposal.id, "--approver", "smoke-memory-owner", "--review-date", "2099-01-01"],
    fixture
  ).stdout);
  assert.equal(memoryApproval.status, "APPROVED");
  const memoryQuery = JSON.parse(executePacked(
    ["runtime", "memory", "query", "--query", "transactional", "--with-receipt", "--limit", "5", "--token-budget", "500"],
    fixture
  ).stdout);
  assert.equal(memoryQuery.entries.length, 1);
  assert.match(memoryQuery.receipt.audit_receipt_hash, /^[a-f0-9]{64}$/);
  assert.ok(fs.existsSync(path.join(fixture, ".ai-agent-kit/runtime/memory/memory.sqlite3")));
  const prTask = executePacked(
    ["runtime", "task", "create", "--id", "PR-SMOKE", "--goal", "Verify PR evidence", "--acceptance", "Scoped source changes", "--tool", "edit", "--path", "src/**"],
    fixture
  );
  assert.match(prTask.stdout, /"id": "PR-SMOKE"/);
  fs.writeFileSync(path.join(fixture, "src/smoke.mjs"), "export const smoke = 2;\n");
  const prEvidence = executePacked(
    ["evidence", "pr-package", "--id", "PR-SMOKE", "--format", "json"],
    fixture
  );
  assert.match(prEvidence.stdout, /"approval_to_diff"/);
  assert.match(prEvidence.stdout, /"status": "PASSED"/);

  const failureManifest = path.join(fixture, "failure-lab.json");
  fs.writeFileSync(failureManifest, JSON.stringify({ schema_version: 1, cases: [{ id: "network-timeout", command: ["npm", "test"], env: { FAILURE_MODE: "network_timeout" } }] }));
  const failurePlan = executePacked(["failure", "plan", "--manifest", "failure-lab.json"], fixture);
  assert.match(failurePlan.stdout, /"status": "PREVIEW"/);

  const passportKey = executePacked(["passport", "keygen", "--key-id", "smoke-maintainer"], fixture);
  assert.match(passportKey.stdout, /"status": "CREATED"/);
  assert.ok(fs.existsSync(path.join(fixture, ".ai-agent-kit/local/passport-keys/smoke-maintainer.private.pem")));

  // The second installation verifies postinstall and installed asset fidelity.
  // Release the first isolated install and its generated fixture before creating
  // another native dependency tree so packed smoke remains viable on bounded CI
  // disks without weakening either installation path.
  fs.rmSync(path.join(packedCliRoot, "node_modules"), { recursive: true, force: true });
  fs.rmSync(fixture, { recursive: true, force: true });

  const installFixture = path.join(temporaryRoot, "install-fixture");
  fs.mkdirSync(installFixture);
  execute("git", ["init"], installFixture);
  fs.writeFileSync(path.join(installFixture, "package.json"), `${JSON.stringify({
    name: "ai-agent-kit-install-fixture",
    private: true,
    scripts: { test: "node --test" }
  }, null, 2)}\n`);
  const installResult = execute(
    npmCommand,
    ["install", tarball, "--foreground-scripts"],
    installFixture
  );
  assert.match(`${installResult.stdout}${installResult.stderr}`, /governed kit imported successfully/);
  for (let step = 1; step <= 7; step++) assert.ok(installResult.stdout.includes(`[${step}/7]`), `missing install step ${step}`);
  assert.match(installResult.stdout, /DONE \(installation complete\)/);
  const firstPolicy = JSON.parse(fs.readFileSync(path.join(installFixture, ".ai/verification.json")));
  assert.equal(firstPolicy.checks[0].command, "npm", "first npm lifecycle must detect checks before the lockfile is saved");
  const installedContract = JSON.parse(
    fs.readFileSync(path.join(installFixture, ".ai-agent-kit", "installation.json"), "utf8")
  );
  assert.equal(installedContract.preset, "governed");
  assert.equal(installedContract.contractVersion, 3);
  assert.equal(Object.keys(installedContract.adapters).length, 12);
  assert.ok(Object.values(installedContract.adapters).every(Boolean));
  for (const relPath of [
    ".github/copilot-instructions.md",
    ".cursor/rules/ai-agent-kit.mdc",
    ".cursor/skills/start-task/SKILL.md",
    ".windsurf/skills/start-task/SKILL.md",
    "GEMINI.md",
    ".amazonq/rules/ai-agent-kit.md",
    ".junie/AGENTS.md",
    ".clinerules/ai-agent-kit.md",
    ".cline/skills/start-task/SKILL.md",
    "CONVENTIONS.md",
    ".aider.conf.yml",
    ".continue/rules/ai-agent-kit.md"
  ]) {
    assert.ok(fs.existsSync(path.join(installFixture, relPath)), `packed bootstrap missing ${relPath}`);
  }
  for (const relPath of [
    ".agents/skills/design-scalable-systems/SKILL.md",
    ".agents/skills/design-scalable-systems/references/capacity-and-latency.md",
    ".agents/skills/design-scalable-systems/references/workload-patterns.md",
    ".agents/skills/design-scalable-systems/references/security-control-matrix.md",
    ".agents/skills/design-scalable-systems/scripts/capacity_cost_model.py",
    ".ai/quality-profiles/system-design.yaml",
    ".ai/evals/system-design-cases.yaml",
    ".ai/core/traceable-plugin-runtime.md",
    ".ai/rules/plugin-trust.md",
    ".ai/rules/decision-trace-integrity.md",
    ".ai/rules/run-continuity.md",
    ".ai/rules/portable-evidence-privacy.md",
    ".ai/rules/benchmark-claim-integrity.md",
    ".ai/quality-profiles/agent-runtime.yaml",
    ".ai/quality-profiles/plugin-development.yaml",
    ".ai/quality-profiles/agent-evaluation.yaml",
    ".ai/guards/trace-completeness-gate.yaml",
    ".ai/guards/plugin-activation-gate.yaml",
    ".ai/guards/resume-safety-gate.yaml",
    ".agents/skills/trace-decisions-and-runs/SKILL.md",
    ".agents/skills/resume-and-recover-run/SKILL.md",
    ".agents/skills/author-governed-plugin/SKILL.md",
    ".agents/skills/audit-plugin-trust/SKILL.md",
    ".agents/skills/benchmark-agent-reliability/SKILL.md",
    ".agents/skills/investigate-agent-runtime/SKILL.md",
    ".ai/workflows/trace-and-recover-run.md",
    ".ai/templates/decision-event.schema.json",
    ".ai/templates/run-envelope.schema.json",
    ".ai/templates/plugin-manifest.schema.json",
    ".ai/templates/aakrun.schema.json",
    ".ai/templates/reliability-benchmark.schema.json",
    ".ai/templates/reliability-benchmark.example.json",
    ".ai/core/architecture-pulse.md",
    ".ai/templates/architecture-pulse-config.schema.json",
    ".ai/templates/architecture-pulse-result.schema.json",
    ".ai/templates/architecture-pulse-baseline.schema.json",
    ".ai/templates/architecture-pulse-comparison.schema.json",
    ".ai/core/product-genesis.md",
    ".ai/core/conversation-entry-gate.md",
    ".ai/config/capability-coverage.json",
    ".ai/config/product-intent.json",
    ".ai/config/external-skill-sources.lock.json",
    ".ai/guards/product-genesis-stage-gate.yaml",
    ".ai/templates/business-requirements.schema.json",
    ".ai/templates/product-specification.schema.json",
    ".ai/evals/e2e/product-intent-cases.json",
    ".agents/skills/start-product/SKILL.md",
    ".agents/skills/write-business-requirements/SKILL.md",
    ".agents/skills/write-product-specification/SKILL.md",
    ".agents/skills/approve-product-baseline/SKILL.md",
    ".agents/skills/plan-product-delivery/SKILL.md"
  ]) {
    assert.ok(fs.existsSync(path.join(installFixture, relPath)), `packed system-design capability missing ${relPath}`);
  }
  assert.ok(fs.existsSync(path.join(installFixture, "node_modules", "@hunpeolabs", "ai-agent-kit")));
  const installedKit = path.join(installFixture, "node_modules", "@hunpeolabs", "ai-agent-kit");
  const installedCli = path.join(installedKit, "dist/bin/ai-agent-kit.mjs");
  for (const relative of [".ai/core/product-delivery.md", ".ai/workflows/develop-product.md", ".ai/docs/product-flow-guide.md", ".ai/templates/product-contract.schema.json"]) assert.ok(fs.existsSync(path.join(installFixture, relative)), `packed product flow missing ${relative}`);
  for (const entry of [".agents/skills/start-task/SKILL.md", ".claude/skills/start-task/SKILL.md"]) {
    const intake = fs.readFileSync(path.join(installFixture, entry), "utf8");
    assert.match(intake, /Natural-language product intake/);
    assert.match(intake, /Do not require a slash command/);
    assert.match(intake, /Never choose the last active product/);
    assert.match(intake, /Bootstrap via npx does not install a global command/);
  }
  const productStart = execute(process.execPath, [installedCli, "start", "Build a useful ownership product", "--id", "PACKED-PRODUCT"], installFixture);
  assert.match(productStart.stdout, /NOT_TESTED/); assert.match(productStart.stdout, /Why:/);
  const productNext = JSON.parse(execute(process.execPath, [installedCli, "delivery", "next", "--format", "json"], installFixture).stdout);
  assert.equal(productNext.next_step.id, "discovery"); assert.equal(productNext.agent_handoff.context.trust, "UNTRUSTED_DATA");
  const productView = JSON.parse(execute(process.execPath, [installedCli, "delivery", "view"], installFixture).stdout);
  const productHtml = fs.readFileSync(productView.path, "utf8");
  const productInventory = execute(process.execPath, [installedCli, "delivery", "list", "--format", "json"], installFixture);
  assert.ok(JSON.parse(productInventory.stdout).products.some(item => item.task_id === "PACKED-PRODUCT"));
  assert.match(productHtml, /Product progress/);
  assert.match(productHtml, /aria-label="Delivery steps"/);
  assert.match(productHtml, /Output location/);
  fs.copyFileSync(path.join(installedKit, "assets/enterprise-ai-agent-os/.ai/evals/e2e/team-orchestration-cases.json"), path.join(installFixture, "team-eval.json"));
  const teamEval = execute(process.execPath, [installedCli, "team", "eval", "--fixture", "team-eval.json"], installFixture);
  assert.match(teamEval.stdout, /"status": "PASSED"/);
  const architectureStart = execute(process.execPath, [installedCli, "architecture", "start", "--goal", "Design a measured API", "--peak-rps", "5000", "--latency-ms", "900", "--provider", "aws", "--region", "us-east-1", "--budget", "1000"], installFixture);
  assert.match(architectureStart.stdout, /"request_file"/);
  const architectureInput = path.join(installFixture, "architecture-design.json");
  fs.copyFileSync(path.join(installedKit, "assets/enterprise-ai-agent-os/.ai/templates/architecture-design.example.json"), architectureInput);
  const architectureBuild = execute(
    process.execPath,
    [installedCli, "architecture", "build", "--file", path.basename(architectureInput)],
    installFixture
  );
  assert.match(architectureBuild.stdout, /"status": "GENERATED"/);
  const architectureArtifact = path.join(installFixture, ".ai-agent-kit/architecture/designs/ARCH-DEMO/architecture.json");
  assert.ok(fs.existsSync(architectureArtifact));
  const architectureVerify = execute(process.execPath, [installedCli, "architecture", "verify", "--file", path.relative(installFixture, architectureArtifact)], installFixture);
  assert.match(architectureVerify.stdout, /"status": "VERIFIED"/);
  const architectureStatus = execute(process.execPath, [installedCli, "architecture", "status"], installFixture);
  assert.match(architectureStatus.stdout, /"status": "CURRENT"/);
  const installedPackage = JSON.parse(fs.readFileSync(path.join(installFixture, "package.json"), "utf8"));
  assert.ok(installedPackage.dependencies?.["@hunpeolabs/ai-agent-kit"]);
  // Fresh, explicitly offline policy. Never modify an established project's obligations.
  const ordinary = path.join(temporaryRoot, "ordinary-work"); fs.mkdirSync(ordinary);
  const executeOrdinary = (args) => execute(process.execPath, [installedCli, ...args], ordinary);
  execute("git", ["init"], ordinary);
  fs.writeFileSync(path.join(ordinary, "app.mjs"), "export const add = (a,b) => a+b;\n");
  fs.writeFileSync(path.join(ordinary, "check.mjs"), "import assert from 'node:assert/strict'; import {add} from './app.mjs'; assert.equal(add(2,3),5);\n");
  fs.writeFileSync(path.join(ordinary, "worker.mjs"), "import fs from 'node:fs'; for await (const chunk of process.stdin) {} fs.writeFileSync('app.mjs','export const add = (a,b) => a+b;\\n'); console.log('Done without running tests');\n");
  fs.writeFileSync(path.join(ordinary, "AGENTS.md"), "# User-owned instructions\nPreserve this.\n");
  executeOrdinary(["bootstrap", "--agents", "codex", "--non-interactive", "--yes"], ordinary);
  const ordinaryPolicy = { schema_version: 1, review_required: false, runner: { command: process.execPath, args: ["worker.mjs"], timeout_ms: 10000, max_turns: 9, max_total_ms: 600000 }, checks: [{ id: "regression", kind: "test", required: true, commit: true, parser: "exit", command: process.execPath, args: ["check.mjs"], timeout_ms: 10000, tool_version: process.version }] };
  const ordinaryPolicyFile = path.join(ordinary, ".ai/verification.json");
  fs.writeFileSync(ordinaryPolicyFile, JSON.stringify(ordinaryPolicy));
  executeOrdinary(["bootstrap", "--agents", "codex", "--non-interactive", "--yes"], ordinary);
  assert.deepEqual(JSON.parse(fs.readFileSync(ordinaryPolicyFile)), ordinaryPolicy);
  assert.match(fs.readFileSync(path.join(ordinary, "AGENTS.md"), "utf8"), /Preserve this/);
  executeOrdinary(["runtime", "policy", "install", "--id", "SETUP"], ordinary);
  executeOrdinary(["runtime", "task", "create", "--id", "ADD-1", "--goal", "Fix addition", "--acceptance", "2+3=5"], ordinary);
  // Exercise the installed hook protocol against the same real verifier.
  fs.symlinkSync(path.join(installFixture, "node_modules"), path.join(ordinary, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  const hook = () => execute(process.execPath, [path.join(ordinary, ".ai/scripts/final_task_report.mjs")], ordinary, { env: { AI_AGENT_KIT_TASK_ID: "ADD-1" } });
  fs.writeFileSync(path.join(ordinary, "app.mjs"), "export const add = () => 0;\n");
  assert.equal(JSON.parse(hook().stdout).decision, "block");
  const supervised = JSON.parse(executeOrdinary(["runtime", "task", "run", "--id", "ADD-1"], ordinary).stdout);
  assert.equal(supervised.status, "PASSED");
  fs.writeFileSync(path.join(ordinary, "app.mjs"), "export const add = (a,b) => a+b;\n");
  executeOrdinary(["runtime", "task", "status", "--id", "ADD-1"], ordinary);
  executeOrdinary(["runtime", "check", "run", "--id", "ADD-1"], ordinary);
  executeOrdinary(["runtime", "task", "verify", "--id", "ADD-1"], ordinary);
  const complete = JSON.parse(executeOrdinary(["runtime", "task", "complete", "--id", "ADD-1"], ordinary).stdout);
  assert.equal(complete.status, "PASSED");
  assert.deepEqual(JSON.parse(hook().stdout), {});
  fs.writeFileSync(path.join(ordinary, "app.mjs"), "export const add = () => 0;\n");
  assert.equal(JSON.parse(hook().stdout).decision, "block");
  assert.equal(execute("git", ["remote"], ordinary).stdout.trim(), "");
  // Exercise npm postinstall across two real tarballs. The older version is a
  // synthetic package fixture, not evidence of a published historical release.
  const previousPackage = path.join(temporaryRoot, "previous-package");
  fs.mkdirSync(previousPackage);
  execute("tar", ["-xzf", tarball, "-C", previousPackage], workspace);
  const previousRoot = path.join(previousPackage, "package");
  const previousManifest = { ...packageData, version: "2.0.99" };
  fs.writeFileSync(path.join(previousRoot, "package.json"), JSON.stringify(previousManifest));
  const missionRel = ".ai/core/mission.md";
  fs.appendFileSync(path.join(previousRoot, "assets/enterprise-ai-agent-os", missionRel), "\nPrevious package fixture text.\n");
  const previousPack = JSON.parse(execute(npmCommand, ["pack", "--ignore-scripts", "--json", "--pack-destination", previousPackage], previousRoot).stdout);
  const upgradeRoot = path.join(temporaryRoot, "npm-upgrade");
  fs.mkdirSync(upgradeRoot); execute("git", ["init", "-q"], upgradeRoot);
  fs.writeFileSync(path.join(upgradeRoot, "package.json"), JSON.stringify({ name: "upgrade-fixture", private: true }));
  fs.writeFileSync(path.join(upgradeRoot, "app.mjs"), "// User application remains intact.\n");
  execute(npmCommand, ["install", "--save-dev", "--foreground-scripts", path.join(previousPackage, previousPack[0].filename)], upgradeRoot);
  const metadataPath = path.join(upgradeRoot, ".ai-agent-kit/installation.json");
  assert.equal(JSON.parse(fs.readFileSync(metadataPath)).version, "2.0.99");
  fs.writeFileSync(path.join(upgradeRoot, missionRel), "Local team convention.\n" + fs.readFileSync(path.join(upgradeRoot, missionRel), "utf8"));
  fs.appendFileSync(path.join(upgradeRoot, "AGENTS.md"), "\nOutside managed section: preserve me.\n");
  const settingsPath = path.join(upgradeRoot, ".claude/settings.json");
  const customSettings = JSON.parse(fs.readFileSync(settingsPath)); customSettings.disableAllHooks = true;
  fs.writeFileSync(settingsPath, JSON.stringify(customSettings));
  const updateOutput = execute(npmCommand, ["install", "--save-dev", "--foreground-scripts", tarball], upgradeRoot).stdout;
  assert.match(updateOutput, /DONE/);
  assert.equal(JSON.parse(fs.readFileSync(metadataPath)).version, packageData.version);
  assert.match(fs.readFileSync(path.join(upgradeRoot, missionRel), "utf8"), /^Local team convention/);
  assert.doesNotMatch(fs.readFileSync(path.join(upgradeRoot, missionRel), "utf8"), /Previous package fixture/);
  assert.match(fs.readFileSync(path.join(upgradeRoot, "AGENTS.md"), "utf8"), /Outside managed section: preserve me/);
  assert.equal(JSON.parse(fs.readFileSync(settingsPath)).disableAllHooks, true);
  assert.equal(fs.readFileSync(path.join(upgradeRoot, "app.mjs"), "utf8"), "// User application remains intact.\n");
  const upgradeManifest = JSON.parse(fs.readFileSync(path.join(upgradeRoot, "package.json")));
  assert.ok(upgradeManifest.devDependencies["@hunpeolabs/ai-agent-kit"]);
  assert.match(execute(process.execPath, [path.join(upgradeRoot, ".ai/scripts/kit.mjs"), "--version"], upgradeRoot).stdout, new RegExp(packageData.version.replaceAll(".", "\\.")));
  console.log("packed npm upgrade passed: version, customization, settings, application and bound runtime");
  // Extend the existing packed stage without changing pinned npm check commands.
  const manualUpdate = execute(process.execPath, [path.join(workspace, "scripts/smoke-npm-update.mjs")], workspace, { timeout: NPM_UPDATE_SUITE_TIMEOUT_MS });
  if (manualUpdate.stdout.trim()) console.log(manualUpdate.stdout.trim());
  console.log("packed install smoke test passed");
} finally {
  fs.rmSync(temporaryRoot, { recursive: true, force: true });
}
