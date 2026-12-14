import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import test from "node:test";
import { detectProjectPipeline, installDetectedPipeline } from "../src/pipeline-policy.mjs";
import { detectProfile } from "../src/detect.mjs";
import { parseVerificationResult, installVerificationPolicy, loadVerificationPolicy } from "../src/verification.mjs";
import { bootstrap } from "../src/bootstrap.mjs";
import { qualityRecord } from "./helpers/quality-fixture.mjs";
import { resourceSource } from "../src/resource-gates.mjs";

const put = (root, file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
function fixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-languages-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) put(root, file, text);
  return root;
}
const node = (manager = "npm", typescript = false) => ({ "package.json": JSON.stringify({ private: true, packageManager: `${manager}@1.0.0`, scripts: { ...(typescript ? { typecheck: "tsc --noEmit" } : {}), test: "node --test", build: "node build.mjs" } }), [manager === "npm" ? "package-lock.json" : manager === "pnpm" ? "pnpm-lock.yaml" : "yarn.lock"]: "{}", ...(typescript ? { "tsconfig.json": "{}", "src/app.ts": "export const value: number = 1;" } : { "src/app.js": "export const value = 1;" }) });
const python = { "pyproject.toml": '[project]\nname="sample"\ndependencies=["pytest", "pytest-playwright", "ruff", "mypy"]\n', "tests/test_page.py": 'def test_page(page):\n    page.set_content("<h1>Hello</h1>")\n    assert page.locator("h1").inner_text() == "Hello"\n' };
const rust = { "Cargo.toml": '[package]\nname="sample"\nversion="0.1.0"\nedition="2021"\n', "Cargo.lock": "version = 3\n", "src/lib.rs": '#[test]\nfn addition() { assert_eq!(2+2, 4); }\n' };
const java = { "pom.xml": "<project/>", "src/test/java/SmokeTest.java": "class SmokeTest { @Test void works() {} }" };
const swift = { "Package.swift": '// swift-tools-version: 5.9\nimport PackageDescription\nlet package = Package(name: "Example")\n', "Tests/ExampleTests/Test.swift": "import XCTest\nfinal class ExampleTests: XCTestCase {}\n" };
const cmake = { "CMakeLists.txt": "cmake_minimum_required(VERSION 3.20)\nproject(example LANGUAGES C CXX)\ninclude(CTest)\n", "src/example.c": "int main(void) { return 0; }", "src/example.cpp": "int value() { return 1; }" };
const dart = { "pubspec.yaml": "name: example\nenvironment:\n  sdk: '>=3.0.0 <4.0.0'\ndev_dependencies:\n  test: any\n", "test/example_test.dart": "void main() {}" };
const examples = [
  ["JavaScript", node(), "test"], ["TypeScript", node("npm", true), "typecheck"],
  ["Python + Playwright", python, "python-tests"], ["Rust", rust, "rust-tests"],
  ["Java Maven", java, "maven-tests"], ["Java Gradle", { "build.gradle.kts": "plugins { java }", "src/test/java/ExampleTest.java": "class ExampleTest {}" }, "gradle-check"],
  ["C", { ...cmake, "src/example.cpp": "" }, "native-tests"], ["C++", cmake, "native-tests"],
  ["Dart", dart, "dart-tests"], ["Swift", swift, "swift-tests"], ["Mendix", { "App.mpr": "model fixture; not a real Mendix model" }, "mendix-model"]
];
for (const [name, files, required] of examples) test(`${name}: detect required project checks without executing or altering source`, t => {
  const root = fixture(t, files), before = Object.fromEntries(Object.keys(files).map(file => [file, fs.readFileSync(path.join(root, file), "utf8")]));
  const policy = detectProjectPipeline(root);
  assert.ok(policy.checks.some(check => check.id === required && check.required));
  assert.equal(policy.review_required, true); assert.equal(policy.resource_gates.version, 1);
  for (const [file, text] of Object.entries(before)) assert.equal(fs.readFileSync(path.join(root, file), "utf8"), text);
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit")), false);
});
for (const manager of ["pnpm", "yarn"]) test(`${manager}: preserve the project's package manager`, t => {
  const policy = detectProjectPipeline(fixture(t, node(manager, true)));
  assert.ok(policy.checks.every(check => check.command === manager));
});
test("conflicting JS lockfiles cannot silently switch dependency resolution", t => {
  const root = fixture(t, { ...node(), "yarn.lock": "" });
  assert.throws(() => detectProjectPipeline(root), /Conflicting/);
});
for (const manager of ["uv", "poetry", "pipenv"]) test(`Python ${manager}: preserve environment selection`, t => {
  const file = manager === "pipenv" ? "Pipfile.lock" : `${manager}.lock`;
  const policy = detectProjectPipeline(fixture(t, { ...python, [file]: "{}" }));
  assert.ok(policy.checks.every(check => check.command === manager));
  if (manager === "uv") assert.deepEqual(policy.checks[0].args.slice(0, 4), ["run", "--locked", "--no-sync", "python"]);
  assert.ok(policy.checks.find(check => check.id === "python-tests").args.includes("retain-on-failure"));
});
test("Python environment conflicts and missing tests return actionable setup failures", t => {
  assert.throws(() => detectProjectPipeline(fixture(t, { ...python, "uv.lock": "", "poetry.lock": "" })), /multiple environment/);
  assert.throws(() => detectProjectPipeline(fixture(t, { "pyproject.toml": "[project]\nname='empty'" })), /no test sources/);
});
test("local virtualenv is selected without pinning its symlink as authored source", t => {
  const root = fixture(t, python);
  const interpreter = process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python";
  fs.mkdirSync(path.dirname(path.join(root, interpreter)), { recursive: true }); fs.symlinkSync(process.execPath, path.join(root, interpreter));
  const policy = detectProjectPipeline(root);
  assert.ok(policy.checks.every(check => check.command === `./${interpreter}`));
  execFileSync("git", ["init", "-q"], { cwd: root });
  put(root, ".ai/verification.json", JSON.stringify(policy));
  assert.equal(installVerificationPolicy({ target: root }).status, "PINNED");
});
test("mixed root projects retain both backend and frontend checks", t => {
  const policy = detectProjectPipeline(fixture(t, { ...node(), ...python, ...java }));
  assert.ok(["test", "python-tests", "maven-tests"].every(id => policy.checks.some(check => check.id === id)));
});
test("test fixtures nested inside unrelated assets do not invent a Python application", t => {
  const policy = detectProjectPipeline(fixture(t, { ...node(), "assets/examples/tests/test_example.py": "def test_example(): pass" }));
  assert.ok(!policy.checks.some(check => check.id.startsWith("python-")));
});
test("CMake refuses zero-test success and reuses an unambiguous preset chain", t => {
  const root = fixture(t, cmake), plain = detectProjectPipeline(root);
  assert.ok(plain.checks.at(-1).args.includes("--no-tests=error"));
  put(root, "CMakePresets.json", JSON.stringify({ version: 3, configurePresets: [{ name: "local" }], buildPresets: [{ name: "build", configurePreset: "local" }], testPresets: [{ name: "tests", configurePreset: "local" }] }));
  assert.deepEqual(detectProjectPipeline(root).checks[0].args, ["--preset", "local"]);
  put(root, "CMakePresets.json", JSON.stringify({ configurePresets: [{ name: "debug" }, { name: "device" }] }));
  assert.throws(() => detectProjectPipeline(root), /cannot be guessed/);
});
test("Flutter uses its SDK commands without misclassifying pure Dart", t => {
  const pure = fixture(t, dart);
  assert.equal(detectProfile(pure).technologies.dart, true); assert.equal(detectProfile(pure).technologies.flutter, false);
  const root = fixture(t, { ...dart, "pubspec.yaml": "name: app\ndependencies:\n  flutter:\n    sdk: flutter\n" });
  const checks = detectProjectPipeline(root).checks;
  assert.equal(checks.find(check => check.id === "dart-tests").command, "flutter");
  assert.ok(checks.find(check => check.id === "dart-tests").args.includes("--no-pub"));
});
for (const [name, files, remove] of [["Rust", rust, "src/lib.rs"], ["Dart", dart, "test/example_test.dart"], ["Swift", swift, "Tests/ExampleTests/Test.swift"]]) test(`${name}: reject missing regression test sources`, t => {
  const root = fixture(t, files); fs.unlinkSync(path.join(root, remove));
  assert.throws(() => detectProjectPipeline(root), /test.*found|test sources/);
});
test("Mendix model consistency cannot replace application behavior", t => {
  const policy = detectProjectPipeline(fixture(t, { "App.mpr": "fixture" }));
  assert.equal(policy.checks.find(check => check.id === "mendix-behavior").command, "configure-mendix-behavior-tests");
  const probe = spawnSync(process.execPath, [path.resolve("assets/enterprise-ai-agent-os/.ai/scripts/check_mendix_model.mjs")], { cwd: fixture(t, {}), encoding: "utf8" });
  assert.equal(probe.status, 1); assert.match(probe.stderr, /unavailable or failed/);
});
test("missing or entirely skipped Rust and unittest results cannot pass on exit zero", () => {
  for (const [parser, good, empty] of [["cargo-test", "test result: ok. 1 passed; 0 failed;", "test result: ok. 0 passed; 0 failed;"], ["unittest", "Ran 1 test in 0.01s\nOK", "Ran 1 test in 0.01s\nOK (skipped=1)"]]) {
    assert.equal(parseVerificationResult(".", { parser }, { status: 0, stdout: good }, "").status, "PASSED");
    assert.equal(parseVerificationResult(".", { parser }, { status: 0, stdout: empty }, "").status, "FAILED");
    assert.equal(parseVerificationResult(".", { parser }, { status: 1, stdout: good }, "").status, "FAILED");
    assert.equal(parseVerificationResult(".", { parser }, { status: 0, stdout: "" }, "").status, "FAILED");
  }
});
test("new language source extensions participate in resource risk selection", () => {
  for (const extension of ["c", "cpp", "cc", "cxx", "hpp", "hxx", "dart", "swift", "rs", "py"]) assert.equal(resourceSource(`src/example.${extension}`), true);
});
test("manifest symlinks fail safely and existing pinned policies are preserved", t => {
  const root = fixture(t, rust); fs.unlinkSync(path.join(root, "Cargo.toml")); fs.symlinkSync(path.join(root, "Cargo.lock"), path.join(root, "Cargo.toml"));
  assert.throws(() => detectProjectPipeline(root), /safely inspect/);
  const py = fixture(t, python); execFileSync("git", ["init", "-q"], { cwd: py });
  installDetectedPipeline({ target: py }); const saved = fs.readFileSync(path.join(py, ".ai/verification.json"), "utf8");
  assert.throws(() => installDetectedPipeline({ target: py }), /preserved/);
  assert.equal(fs.readFileSync(path.join(py, ".ai/verification.json"), "utf8"), saved);
  put(py, "pyproject.toml", "changed"); assert.throws(() => loadVerificationPolicy(py), /Protected verification inputs changed/);
});
test("Python + Playwright installation reports the generated checks and preserves application files", async t => {
  const root = fixture(t, python); execFileSync("git", ["init", "-q"], { cwd: root });
  const logs = [], runner = { run(command, args, options) { if (command !== "git") return { code: 127, stdout: "", stderr: "not installed" }; const result = spawnSync(command, args, { cwd: options.cwd, encoding: "utf8" }); return { code: result.status, stdout: result.stdout, stderr: result.stderr }; } };
  const result = await bootstrap({ target: root, agents: "codex,claude" }, { runner, io: { log: message => logs.push(message) } });
  assert.equal(result.transaction.pipelineDetection.status, "DETECTED_NOT_PINNED");
  assert.match(logs.join("\n"), /Detected checks:.*python-tests/);
  assert.equal(fs.readFileSync(path.join(root, "tests/test_page.py"), "utf8"), python["tests/test_page.py"]);
  assert.ok(fs.existsSync(path.join(root, ".ai/quality-profiles/python.yaml")));
  assert.equal(fs.existsSync(path.join(root, ".ai/quality-profiles/swift.yaml")), false);
});

test("CMake generated build output cannot become a protected policy input", t => {
  const root = fixture(t, cmake); execFileSync("git", ["init", "-q"], { cwd: root });
  installDetectedPipeline({ target: root });
  put(root, ".ai-agent-kit/build/cmake/CMakeCache.txt", "generated compiler paths");
  assert.doesNotThrow(() => loadVerificationPolicy(root));
  put(root, "CMakeLists.txt", "changed test configuration");
  assert.throws(() => loadVerificationPolicy(root), /Protected verification inputs changed/);
});

// Application discovery is read-only; executable selection stays pinned.
test("application discovery finds independent nested apps and binds their execution directories", t => {
  const root = fixture(t, { "backend/pom.xml": java["pom.xml"], "backend/src/test/java/SmokeTest.java": java["src/test/java/SmokeTest.java"], ...Object.fromEntries(Object.entries(python).map(([k,v]) => [`worker/${k}`,v])) });
  const policy = detectProjectPipeline(root);
  assert.deepEqual(policy.applications, [{root:"backend",languages:["java"]},{root:"worker",languages:["python"]}]);
  assert.equal(policy.checks.find(c => c.command === "mvn").cwd, "backend");
  assert.equal(policy.checks.find(c => c.args.includes("pytest")).cwd, "worker");
  assert.ok(policy.protected_paths.includes("worker/pyproject.toml"));
  assert.equal(new Set(policy.checks.map(c => c.id)).size,policy.checks.length);
});
test("Java tooling requirements and bundled examples do not invent Python application checks", t => {
  const policy = detectProjectPipeline(fixture(t, {...java,"requirements.txt":"mkdocs","scripts/docs.py":"print('docs')","assets/examples/python/pyproject.toml":"[project]","assets/examples/python/tests/test_sample.py":"pass","test/fixtures/package.json":JSON.stringify({scripts:{test:"exit 1"}})}));
  assert.deepEqual(policy.applications,[{root:".",languages:["java"]}]);
  assert.ok(policy.checks.every(c=>c.command==="mvn"));
});
test("Go applications get native checks and a real test-source prerequisite", t => {
  const root=fixture(t,{"api/go.mod":"module example.invalid/api\ngo 1.22\n","api/main_test.go":"package api\nimport \"testing\"\nfunc TestTotal(t *testing.T) {}"});
  const policy=detectProjectPipeline(root);
  assert.deepEqual(policy.applications,[{root:"api",languages:["go"]}]);
  assert.ok(policy.checks.every(c=>c.command==="go"&&c.cwd==="api"));
  fs.unlinkSync(path.join(root,"api/main_test.go"));assert.throws(()=>detectProjectPipeline(root),/no test sources/);
});
test("discovery does not cross linked apps or nested repositories", async t => {
  const {discoverApplications,checkDirectory}=await import('../src/application-checks.mjs');
  const root=fixture(t,{...java,"foreign/.git/HEAD":"ref: refs/heads/main","foreign/pyproject.toml":"[project]"});
  fs.symlinkSync(path.join(root,'foreign'),path.join(root,'linked'));
  assert.deepEqual(discoverApplications(root).map(a=>a.root),['.']);
  for(const cwd of ['../outside','/tmp','foreign','linked'])assert.throws(()=>checkDirectory(root,{cwd}));
});
test("missing Python test-tool modules are setup failures, application import failures are not", () => {
  const check={command:'python3',args:['-m','pytest','-q'],parser:'exit'};
  assert.equal(parseVerificationResult('.',check,{status:1,stdout:'',stderr:"python3: No module named pytest"},'').status,'UNAVAILABLE');
  assert.equal(parseVerificationResult('.',check,{status:1,stdout:'',stderr:"ModuleNotFoundError: No module named 'myapp'"},'').status,'FAILED');
});
test("changed source maps to its app; new apps/languages cannot inherit another app's green checks", async t => {
  const {applicationImpact}=await import('../src/application-checks.mjs');
  const root=fixture(t,{...Object.fromEntries(Object.entries(python).map(([k,v])=>[`worker/${k}`,v])),...Object.fromEntries(Object.entries(node()).map(([k,v])=>[`web/${k}`,v]))});
  const policy=detectProjectPipeline(root);
  const impact=paths=>({changed_paths:paths,affected_paths:paths,unknown:false});
  let result=applicationImpact(root,policy,impact(['worker/service.py']));
  assert.equal(result.status,'READY');assert.deepEqual(result.affected,['worker']);assert.equal(result.changed[0].language,'python');
  put(root,'worker/new.go','package worker');result=applicationImpact(root,policy,impact(['worker/new.go']));
  assert.match(result.blockers.join(' '),/New language go/);
  put(root,'api/go.mod','module api');result=applicationImpact(root,policy,impact(['api/go.mod','api/main.go']));
  assert.match(result.blockers.join(' '),/New application api/);
  assert.equal(applicationImpact(root,policy,{...impact(['worker/service.py']),unknown:true}).widen,true);
  assert.equal(applicationImpact(root,policy,impact(['worker/pyproject.toml'])).widen,true);
});
test("real Git diff selects the changed app and preserves dependency callers", async t => {
  const {selectVerificationChecks}=await import('../src/verification-selection.mjs');
  const root=fixture(t,{...Object.fromEntries(Object.entries(node()).map(([k,v])=>[`web/${k}`,v])),...Object.fromEntries(Object.entries(node()).map(([k,v])=>[`api/${k}`,v]))});
  execFileSync('git',['init','-q'],{cwd:root});execFileSync('git',['add','.'],{cwd:root});execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','baseline'],{cwd:root});
  const policy=detectProjectPipeline(root);
  put(root,'api/src/app.js','export const value = 2;');
  let selected=selectVerificationChecks(root,policy);
  assert.equal(selected.impact.unknown,false,JSON.stringify(selected.impact));
  assert.ok(selected.selected.every(c=>policy.checks.find(p=>p.id===c.id).application==='api'));
  assert.ok(selected.excluded.some(c=>c.status==='NOT_APPLICABLE'));
  put(root,'web/src/app.js',"import {value} from '../../api/src/app.js'; export const display = value;");
  execFileSync('git',['add','.'],{cwd:root});execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','dependency'],{cwd:root});
  policy.impact_base=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  put(root,'api/src/app.js','export const value = 3;');selected=selectVerificationChecks(root,policy);
  assert.ok(selected.selected.some(c=>policy.checks.find(p=>p.id===c.id).application==='web'));
});
test("bound component commands execute in the component and receipt freshness covers its cwd", async t => {
  const {createTask}=await import('../src/governed-runtime.mjs');
  const {runVerification,verificationDecision}=await import('../src/verification.mjs');
  const root=fixture(t,{'.gitignore':'.ai-agent-kit/\n','worker/pyproject.toml':'[project]\nname="worker"','worker/tests/test_total.py':'def test_total(): assert True','worker/total.py':'2'});
  const policy=detectProjectPipeline(root);policy.review_required=false;
  for(const check of policy.checks){check.command=process.execPath;check.parser="exit";check.args=['-e',"if(require('fs').readFileSync('total.py','utf8').trim()!=='2')process.exit(1)"];}
  put(root,'.ai/verification.json',JSON.stringify(policy));execFileSync('git',['init','-q'],{cwd:root});execFileSync('git',['add','.'],{cwd:root});execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','baseline'],{cwd:root});
  createTask({target:root,id:'APP',goal:'Correct total',acceptanceCriteria:['total is two'],orchestrate:false});installVerificationPolicy({target:root});
  put(root,'worker/total.py','2 ');
  qualityRecord(root, {}, {taskId:'APP', file:'worker/total.py'});
  const result=runVerification({target:root,id:'APP'});assert.equal(result.status,'PASSED',JSON.stringify(result.blockers));
  put(root,'worker/total.py','3');assert.equal(verificationDecision({target:root,id:'APP'}).status,'BLOCKED');
});
test("workspace members inherit the pinned manager and keep package-name dependents in scope", async t => {
  const {applicationImpact}=await import('../src/application-checks.mjs');
  const pkg=name=>JSON.stringify({name,scripts:{test:'node --test'}});
  const root=fixture(t,{'package.json':JSON.stringify({private:true,workspaces:['apps/*'],packageManager:'pnpm@9.0.0'}),'pnpm-lock.yaml':'lockfileVersion: 9','apps/web/package.json':pkg('@demo/web'),'apps/lib/package.json':pkg('@demo/lib')});
  const policy=detectProjectPipeline(root);
  assert.equal(policy.applications.length,2);
  assert.ok(policy.checks.every(check=>check.command==='pnpm'));
  assert.ok(policy.protected_paths.includes('pnpm-lock.yaml'));
  const impact=applicationImpact(root,policy,{changed_paths:['apps/lib/index.js'],affected_paths:['apps/lib/index.js'],unknown:false});
  assert.deepEqual(impact.affected,['apps/lib','apps/web']);
  put(root,'apps/web/package-lock.json','{}');assert.throws(()=>detectProjectPipeline(root),/package managers conflict/);
});
test("declared Maven modules use the reactor rather than inventing standalone apps", t => {
  const root=fixture(t,{'pom.xml':'<project><modules><module>backend</module></modules></project>','backend/pom.xml':'<project/>','backend/src/test/java/SmokeTest.java':java['src/test/java/SmokeTest.java']});
  const policy=detectProjectPipeline(root);
  assert.deepEqual(policy.applications,[{root:'.',languages:['java']}]);
  assert.equal(policy.checks.length,2);assert.ok(policy.checks.every(c=>(c.cwd??'.')==='.'));
});
test("a newly introduced application blocks execution before unrelated checks run", async t => {
  const {createTask}=await import('../src/governed-runtime.mjs');
  const {runVerification}=await import('../src/verification.mjs');
  const root=fixture(t,{'.gitignore':'.ai-agent-kit/\n',...node()});
  const policy=detectProjectPipeline(root);policy.review_required=false;
  for(const check of policy.checks){check.command=process.execPath;check.args=['-e',"require('fs').writeFileSync('.ai-agent-kit/should-not-run','bad')"];}
  put(root,'.ai/verification.json',JSON.stringify(policy));execFileSync('git',['init','-q'],{cwd:root});execFileSync('git',['add','.'],{cwd:root});execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','baseline'],{cwd:root});
  createTask({target:root,id:'APP',goal:'Add worker',acceptanceCriteria:['worker has real checks'],orchestrate:false});installVerificationPolicy({target:root});
  put(root,'worker/go.mod','module worker');put(root,'worker/main.go','package worker');
  const result=runVerification({target:root,id:'APP'});
  assert.equal(result.status,'BLOCKED');assert.match(result.blockers.join(' '),/New application worker/);
  assert.equal(fs.existsSync(path.join(root,'.ai-agent-kit/should-not-run')),false);
});
test("changed Python tooling needs an explicit check rather than guessed pytest or an unrelated pass", async t => {
  const {applicationImpact}=await import('../src/application-checks.mjs');
  const root=fixture(t,{...java,'requirements.txt':'mkdocs','scripts/docs.py':'print(1)'});
  const policy=detectProjectPipeline(root);
  const result=applicationImpact(root,policy,{changed_paths:['scripts/docs.py'],affected_paths:['scripts/docs.py'],unknown:false});
  assert.equal(result.status,'SETUP_REQUIRED');assert.match(result.blockers.join(' '),/Changed tooling language python/);
  assert.ok(policy.checks.every(check=>check.command==='mvn'));
});
test("component cwd and workspace bindings cannot be redirected by policy fields", async t => {
  const {validateVerificationPolicy}=await import('../src/verification.mjs');
  const policy=detectProjectPipeline(fixture(t,{...Object.fromEntries(Object.entries(python).map(([k,v])=>[`worker/${k}`,v]))}));
  for(const cwd of ['../outside','/tmp','web']){const bad=structuredClone(policy);bad.checks[0].cwd=cwd;assert.throws(()=>validateVerificationPolicy(bad));}
  const bad=structuredClone(policy);bad.applications[0].workspace_root='../outside';assert.throws(()=>validateVerificationPolicy(bad));
  assert.equal(parseVerificationResult('.',{command:'mvn',args:['test'],parser:'exit'},{status:1,stdout:'',stderr:'JAVA_HOME is not defined correctly'},'').status,'UNAVAILABLE');
});


test("canonical CI accepts root scope metadata but rejects redirected or weakened checks", async t => {
  const { assertCanonicalCiPolicy } = await import("../scripts/harness/ci-policy.mjs");
  const root = fixture(t, { "package.json": JSON.stringify({ scripts: { check: "npm test && npm run harness:inventory && npm run eval:developer && npm run quality:node", test: "node --test", "harness:inventory": "node check.mjs", "eval:developer": "node check.mjs", "quality:node": "node check.mjs" } }), "package-lock.json": "{}" });
  const policy = detectProjectPipeline(root);
  const write = value => put(root, ".ai/verification.json", JSON.stringify(value));
  write(policy); assert.doesNotThrow(() => assertCanonicalCiPolicy(root));
  for (const patch of [{ cwd: "backend" }, { application: "backend" }, { required: false }, { args: ["run", "unrelated"] }]) {
    const altered = structuredClone(policy); Object.assign(altered.checks[0], patch); write(altered);
    assert.throws(() => assertCanonicalCiPolicy(root), /retain every canonical/);
  }
  const legacy = structuredClone(policy); for (const check of legacy.checks) delete check.application;
  delete legacy.applications; write(legacy); assert.doesNotThrow(() => assertCanonicalCiPolicy(root));
});
