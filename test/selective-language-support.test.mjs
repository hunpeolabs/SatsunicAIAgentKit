import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import test from "node:test";
import { spawnSync, execFileSync } from "node:child_process";
import { bootstrap } from "../src/bootstrap.mjs";
import { detectProfile } from "../src/detect.mjs";
import { detectProjectPipeline } from "../src/pipeline-policy.mjs";
import { loadInstallationFiles } from "../src/assets.mjs";
import { selectLanguageSupport, filterLanguageAssets, inspectLanguageSupport, LANGUAGE_ASSETS } from "../src/language-support.mjs";
import { applyUpdate, planUpdate } from "../src/update.mjs";
import { verifyContract } from "../src/contract.mjs";
import { main } from "../src/cli.mjs";
import { runPostinstall } from "../src/postinstall.mjs";
import { routeTask } from "../src/workflow-routing.mjs";

const put = (root, file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
const read = (root, file) => fs.readFileSync(path.join(root, file), "utf8");
function fixture(t, files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-selective-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  for (const [file, text] of Object.entries(files)) put(root, file, text);
  t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root;
}
const runner = { run(command, args, options) {
  assert.ok(["git", "codegraph", "ccc"].includes(command), `Unexpected SDK/network command: ${command}`);
  if (command !== "git") return { code: 127, stdout: "", stderr: "optional tool absent" };
  const r = spawnSync(command, args, { cwd: options.cwd, encoding: "utf8" }); return { code: r.status, stdout: r.stdout, stderr: r.stderr };
} };
const install = (root, options = {}, deps = {}) => bootstrap({ target: root, agents: "codex", ...options }, { runner, io: { log() {} }, ...deps });
const py = { "pyproject.toml": '[project]\nname="example"\nversion="0.1.0"\n', "app.py": "def add(a,b): return a+b\n", "tests/test_app.py": "def test_add(): assert 1+1 == 2\n" };
const profiles = root => selectLanguageSupport(detectProfile(root)).profiles;
for (const [name, files, expected] of [
  ["Python", py, ["python"]], ["JavaScript", { "app.mjs": "export const value = 1;" }, ["typescript-javascript"]],
  ["TypeScript", { "tsconfig.json": "{}", "app.ts": "export const value: number = 1;" }, ["typescript-javascript"]],
  ["Rust", { "Cargo.toml": '[package]\nname="x"' }, ["rust"]], ["Java", { "build.gradle.kts": "plugins { java }" }, ["java"]],
  ["C", { "app.c": "int main(void) { return 0; }" }, ["c-cpp"]], ["C++", { "app.cpp": "int main() { return 0; }" }, ["c-cpp"]],
  ["Dart", { "pubspec.yaml": "name: app\n" }, ["dart"]], ["Swift", { "Package.swift": "import PackageDescription" }, ["swift"]],
  ["Mendix", { "App.mpr": "fixture" }, ["mendix"]], ["Empty", {}, []]
]) test(`${name}: only matching language assets enter the installation contract`, t => {
  const root = fixture(t, files), selection = selectLanguageSupport(detectProfile(root));
  assert.deepEqual(selection.profiles, expected);
  const selected = filterLanguageAssets(loadInstallationFiles(), selection);
  for (const file of LANGUAGE_ASSETS) assert.equal(selected.has(file), selection.paths.includes(file), file);
  for (const file of selection.omitted) assert.ok(!selected.get(".ai/manifest.yaml").includes(`"${file}"`));
  assert.ok(selected.has(".ai/quality-profiles/universal.yaml"));
  assert.ok(selected.has(".ai/core/quality-gates.md"));
});
test("nested mixed projects select a union without counting dependencies or generated kit files", t => {
  const root = fixture(t, { "services/api/pyproject.toml": "[project]", "web/package.json": '{"dependencies":{"react":"1"}}', "web/app.tsx": "export {}", ".ai/scripts/example.py": "pass", ".agents/skills/fixture/Cargo.toml": "[package]", "node_modules/example/App.java": "class App {}" });
  assert.deepEqual(profiles(root), ["frontend-html-css", "python", "typescript-javascript"]);
});
test("npm installation of the kit alone does not turn Python into a JavaScript project", t => {
  const root = fixture(t, { ...py, "package.json": '{"devDependencies":{"@hunpeolabs/ai-agent-kit":"^2.1.0"}}', "package-lock.json": "{}" });
  assert.deepEqual(profiles(root), ["python"]);
  assert.deepEqual(detectProjectPipeline(root).checks.map(c => c.id), ["python-tests"]);
});
test("Python installation remains selective on rerun and passes the installed language contract validator", async t => {
  const root = fixture(t, py), logs = [];
  await install(root, {}, { io: { log: line => logs.push(line) } });
  assert.deepEqual(profiles(root), ["python"]);
  const first = read(root, ".ai/manifest.yaml"); await install(root);
  assert.equal(read(root, ".ai/manifest.yaml"), first);
  assert.deepEqual(JSON.parse(read(root, ".ai-agent-kit/installation.json")).languageSelection.profiles, ["python"]);
  assert.equal(fs.existsSync(path.join(root, ".ai/quality-profiles/java.yaml")), false);
  assert.equal(verifyContract(root).state, "CORE_READY");
  assert.match(logs.join("\n"), /Language profiles: python/);
  assert.match(logs.join("\n"), /Language SDKs installed: none/);
  const program = "import sys; from pathlib import Path; sys.path.insert(0, '.ai/scripts'); from validate_agent_config import validate_code_quality_profiles, validate_manifest_paths; errors=[]; validate_code_quality_profiles(Path.cwd(), errors); validate_manifest_paths(Path.cwd(), errors); print(errors); sys.exit(bool(errors))";
  const r = spawnSync("python3", ["-B", "-c", program], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  fs.unlinkSync(path.join(root, ".ai/quality-profiles/python.yaml"));
  assert.equal(verifyContract(root).state, "INCOMPLETE");
});
test("dry run selects matching assets without writing installation state", async t => {
  const root = fixture(t, py), logs = [];
  await install(root, { dryRun: true }, { io: { log: line => logs.push(line) } });
  assert.match(logs.join("\n"), /quality-profiles\/python.yaml/);
  assert.doesNotMatch(logs.join("\n"), /quality-profiles\/rust.yaml/);
  assert.equal(fs.existsSync(path.join(root, ".ai")), false);
});
test("new language is detected at intake and added locally without replacing verification", async t => {
  const root = fixture(t, py); await install(root);
  const policy = read(root, ".ai/verification.json");
  put(root, "worker/Cargo.toml", '[package]\nname="worker"');
  assert.equal(inspectLanguageSupport(root).status, "REFRESH_REQUIRED");
  const routed = routeTask({ target: root, goal: "Implement worker behavior", intent: "implement", persist: false });
  assert.equal(routed.language_support.status, "REFRESH_REQUIRED");
  assert.equal(fs.existsSync(path.join(root, ".ai/quality-profiles/rust.yaml")), false);
  assert.equal(applyUpdate({ target: root }, { runner }).status, "APPLIED");
  assert.equal(inspectLanguageSupport(root).status, "READY");
  assert.equal(read(root, ".ai/verification.json"), policy);
  assert.equal(verifyContract(root).state, "CORE_READY");
});
test("removed language retires only unchanged owned files and preserves customized files", async t => {
  const root = fixture(t, { ...py, "app.rs": "fn main() {}" }); await install(root);
  const original = read(root, ".ai/quality-profiles/rust.yaml");
  fs.unlinkSync(path.join(root, "app.rs"));
  const plan = planUpdate({ target: root }, { runner });
  assert.ok(plan.decisions.some(d => d.path.endsWith("/rust.yaml") && d.action === "REMOVE_UNUSED_LANGUAGE"));
  const applied = applyUpdate({ target: root }, { runner });
  assert.equal(read(root, `.ai-agent-kit/backups/${applied.transactionId}/.ai/quality-profiles/rust.yaml`), original);
  assert.equal(fs.existsSync(path.join(root, ".ai/quality-profiles/rust.yaml")), false);
  put(root, "app.rs", "fn main() {}"); applyUpdate({ target: root }, { runner });
  fs.appendFileSync(path.join(root, ".ai/quality-profiles/rust.yaml"), "\n# Team customization\n"); fs.unlinkSync(path.join(root, "app.rs"));
  applyUpdate({ target: root }, { runner });
  assert.match(read(root, ".ai/quality-profiles/rust.yaml"), /Team customization/);
  assert.ok(JSON.parse(read(root, ".ai-agent-kit/installation.json")).managedFiles.find(e => e.path.endsWith("/rust.yaml")).retired);
});
test("bootstrap retirement rolls back if later installation validation fails", async t => {
  const root = fixture(t, { ...py, "app.rs": "fn main() {}" }); await install(root);
  const original = read(root, ".ai/quality-profiles/rust.yaml"), metadata = read(root, ".ai-agent-kit/installation.json");
  fs.unlinkSync(path.join(root, "app.rs"));
  await assert.rejects(install(root, {}, { failStep: "after-write" }), /Injected/);
  assert.equal(read(root, ".ai/quality-profiles/rust.yaml"), original);
  assert.equal(read(root, ".ai-agent-kit/installation.json"), metadata);
  await install(root); assert.equal(fs.existsSync(path.join(root, ".ai/quality-profiles/rust.yaml")), false);
});
test("unowned and symlinked unused profiles are never deleted", async t => {
  const root = fixture(t, py); await install(root);
  put(root, ".ai/quality-profiles/java.yaml", "# user supplied\n");
  applyUpdate({ target: root }, { runner });
  assert.equal(read(root, ".ai/quality-profiles/java.yaml"), "# user supplied\n");
  put(root, "app.rs", "fn main() {}"); applyUpdate({ target: root }, { runner });
  fs.unlinkSync(path.join(root, "app.rs"));fs.unlinkSync(path.join(root, ".ai/quality-profiles/rust.yaml"));
  fs.symlinkSync(path.join(root, ".ai/quality-profiles/java.yaml"), path.join(root, ".ai/quality-profiles/rust.yaml"));
  const plan = planUpdate({ target: root }, { runner });
  assert.equal(plan.decisions.find(d => d.path.endsWith("/rust.yaml")).action, "PRESERVE_RETIRED");
  applyUpdate({ target: root }, { runner }); assert.equal(read(root, ".ai/quality-profiles/java.yaml"), "# user supplied\n");
});

test("a bounded partial scan retains previously installed language support", t => {
  const selected = selectLanguageSupport({ technologies: { python: true }, incomplete: true }, ["rust"]);
  assert.deepEqual(selected.profiles, ["python", "rust"]);
  const root = fixture(t, { ["deep/".repeat(15) + "App.java"]: "class App {}" });
  assert.equal(detectProfile(root).incomplete, true);
});

test("update rollback restores an unused profile after removal has happened", async t => {
  const root = fixture(t, { ...py, "app.rs": "fn main() {}" }); await install(root);
  const original = read(root, ".ai/quality-profiles/rust.yaml"), metadata = read(root, ".ai-agent-kit/installation.json"), manifest = read(root, ".ai/manifest.yaml");
  fs.unlinkSync(path.join(root, "app.rs"));
  const plan = planUpdate({ target: root }, { runner });
  let writes = 1;
  for (const decision of plan.decisions) {
    if (decision.action === "REMOVE_UNUSED_LANGUAGE") { writes += 2; break; }
    if (["CREATE", "UPDATE", "MERGE"].includes(decision.action)) writes += fs.existsSync(path.join(root, decision.path)) ? 2 : 1;
  }
  assert.throws(() => applyUpdate({ target: root }, { runner, failAfterWrites: writes }), /Injected/);
  assert.equal(read(root, ".ai/quality-profiles/rust.yaml"), original);
  assert.equal(read(root, ".ai/manifest.yaml"), manifest);
  assert.equal(read(root, ".ai-agent-kit/installation.json"), metadata);
});


test("new CLI project requires a choice before writes, and explicit selection survives refresh", async t => {
  const root = fixture(t, { "package.json": '{"name":"new-project","scripts":{"test":"echo \"Error: no test specified\" && exit 1"}}' });
  const io = { log() {} };
  await assert.rejects(main(["bootstrap", "--target", root, "--non-interactive"], io, { runner }), /Language selection required/);
  assert.equal(fs.existsSync(path.join(root, ".ai")), false);
  await main(["bootstrap", "--target", root, "--agents", "codex", "--languages", "python,rust"], io, { runner });
  assert.deepEqual(JSON.parse(read(root, ".ai-agent-kit/installation.json")).languageSelection.profiles, ["python", "rust"]);
  applyUpdate({ target: root }, { runner });
  assert.equal(fs.existsSync(path.join(root, ".ai/quality-profiles/rust.yaml")), true);
  await install(root);
  assert.deepEqual(inspectLanguageSupport(root).profiles, ["python", "rust"]);
});
test("interactive new project uses picker once; existing mixed project never asks", async t => {
  const root = fixture(t); let picked = 0;
  await main(["bootstrap", "--target", root, "--agents", "codex"], { log() {} }, { runner, pickLanguages: async () => { picked++; return ["swift"]; } });
  assert.equal(picked, 1); assert.equal(fs.existsSync(path.join(root, ".ai/quality-profiles/swift.yaml")), true);
  const existing = fixture(t, { ...py, "app.rs": "fn main() {}" });
  await main(["bootstrap", "--target", existing, "--agents", "codex"], { log() {} }, { runner, pickLanguages: async () => { throw new Error("Must not prompt for existing languages"); } });
  assert.deepEqual(JSON.parse(read(existing, ".ai-agent-kit/installation.json")).languageSelection.profiles, ["python", "rust"]);
});
test("cancelled and invalid selections leave a new project untouched", async t => {
  const root = fixture(t), io = { log() {} };
  await assert.rejects(main(["bootstrap", "--target", root], io, { runner, pickLanguages: async () => { throw new Error("cancelled"); } }), /cancelled/);
  await assert.rejects(main(["bootstrap", "--target", root, "--languages", "python,ruby"], io, { runner }), /supported language/);
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit")), false);
});
test("npm postinstall forwards explicit unattended language choices and preserves them on reinstall", async t => {
  const root = fixture(t, { "package.json": '{"dependencies":{"@hunpeolabs/ai-agent-kit":"2.1.0"}}' });
  const args = { initCwd: root, packageRoot: path.join(root, "node_modules/@hunpeolabs/ai-agent-kit"), env: { AI_AGENT_KIT_LANGUAGES: "python,typescript" }, io: { log() {} }, deps: { runner } };
  await runPostinstall(args);
  assert.deepEqual(JSON.parse(read(root, ".ai-agent-kit/installation.json")).languageSelection.requested_languages, ["python", "typescript"]);
  await runPostinstall({ ...args, env: {} });
  assert.deepEqual(inspectLanguageSupport(root).profiles, ["python", "typescript-javascript"]);
});


test("existing unsupported-language source keeps shared guidance without a new-project picker", async t => {
  const root = fixture(t, { "app.rb": "puts 'existing application'\n" });
  await main(["bootstrap", "--target", root, "--agents", "codex"], { log() {} }, { runner, pickLanguages: async () => { throw new Error("Not a new project"); } });
  assert.deepEqual(JSON.parse(read(root, ".ai-agent-kit/installation.json")).languageSelection.profiles, []);
  assert.equal(fs.existsSync(path.join(root, ".ai/quality-profiles/universal.yaml")), true);
});
