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
  const local = process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python";
  fs.mkdirSync(path.dirname(path.join(root, local)), { recursive: true }); fs.symlinkSync(process.execPath, path.join(root, local));
  const policy = detectProjectPipeline(root);
  assert.ok(policy.checks.every(check => check.command === `./${local}`));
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
