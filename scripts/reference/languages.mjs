// Native toolchain qualification with disposable projects. No user repository is modified.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { detectProjectPipeline } from "../../src/pipeline-policy.mjs";
import { parseVerificationResult, installVerificationPolicy, loadVerificationPolicy } from "../../src/verification.mjs";
const args = process.argv.slice(2);
const output = path.resolve(args.includes("--output") ? args[args.indexOf("--output") + 1] : path.join(os.tmpdir(), "aak-language-native"));
fs.mkdirSync(output, { recursive: true });
const selected = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const work = fs.mkdtempSync(path.join(os.tmpdir(), "aak-language-projects-"));
const report = { schema_version: 1, platform: process.platform, arch: process.arch, node: process.version, scope: "DISPOSABLE_NATIVE_PROJECTS", work, scenarios: [] };
const put = (root, file, text) => { const target = path.join(root, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, text); };
const run = (command, values, root, label, timeout = 180000) => {
  const result = spawnSync(command, values, { cwd: root, encoding: "utf8", timeout, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  fs.writeFileSync(path.join(output, `${label}.log`), `${result.stdout ?? ""}\n${result.stderr ?? ""}\n${result.error?.message ?? ""}`);
  return result;
};
function scenario(name, files, implementation, broken, setup = []) {
  if (selected && !selected.includes(name)) return;
  const root = path.join(work, name); fs.mkdirSync(root);
  for (const [file, text] of Object.entries(files)) put(root, file, text);
  const row = { name, status: "FAILED", checks: [] }; report.scenarios.push(row);
  try {
    for (const [index, [command, values]] of setup.entries()) {
      const result = run(command, values, root, `${name}-setup-${index}`, 240000);
      if (result.status !== 0) throw new Error(`Environment setup failed: ${command}; ${result.error?.code ?? result.status}`);
    }
    const policy = detectProjectPipeline(root);
    const git = run("git", ["init", "-q"], root, `${name}-repository`);
    if (git.status !== 0) throw new Error("Cannot initialize disposable policy repository.");
    put(root, ".ai/verification.json", JSON.stringify(policy));
    installVerificationPolicy({ target: root });
    row.policy = "PINNED";
    for (const check of policy.checks) {
      const result = run(check.command, check.args, root, `${name}-${check.id}-positive`);
      const observed = parseVerificationResult(root, check, result, "native-fixture");
      row.checks.push({ id: check.id, command: check.command, args: check.args, status: observed.status });
      if (observed.status !== "PASSED") throw new Error(`${check.id}: ${observed.status}`);
    }
    loadVerificationPolicy(root);
    row.policyAfterBuild = "UNCHANGED";
    row.positive = "PASSED";
    put(root, implementation, broken);
    // Build again before testing compiled languages. A compile error is not our intended regression.
    for (const check of policy.checks.filter(check => check.kind === "build")) {
      const result = run(check.command, check.args, root, `${name}-${check.id}-negative-build`);
      if (result.status !== 0) throw new Error("Broken behavior fixture did not compile; not a behavior regression.");
    }
    const test = policy.checks.find(check => check.kind === "test");
    if (!test) throw new Error("No behavior test selected.");
    const result = run(test.command, test.args, root, `${name}-${test.id}-negative`);
    const observed = parseVerificationResult(root, test, result, "native-fixture");
    if (observed.status !== "FAILED") throw new Error(`Broken behavior was not rejected: ${observed.status}`);
    const diagnostics = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
    const assertion = { "python-unittest": /AssertionError/, "python-playwright": /AssertionError/, javascript: /ERR_ASSERTION/, typescript: /ERR_ASSERTION/, rust: /assertion.*failed/s, c: /arithmetic.*Failed/s, cpp: /arithmetic.*Failed/s, dart: /Expected: <2>/, swift: /XCTAssertEqual failed/, java: /expected:<2> but was:<3>/ }[name];
    if (!assertion?.test(diagnostics)) throw new Error("The failing run did not show the intended assertion; infrastructure failure is not regression proof.");
    loadVerificationPolicy(root);
    row.negative = "PASSED"; row.status = "PASSED";
  } catch (error) { row.error = error.message; }
  console.error(`[languages] ${name}: ${row.status}${row.error ? ` — ${row.error}` : ""}`);
}
const py = process.env.AAK_LANGUAGE_PYTHON ?? "python3";
scenario("python-unittest", { "pyproject.toml": '[project]\nname="example"\nversion="0.1.0"\n', "app.py": "def add(a, b): return a + b\n", "tests/test_app.py": "import unittest\nfrom app import add\nclass AppTest(unittest.TestCase):\n    def test_add(self): self.assertEqual(add(1, 1), 2)\n" }, "app.py", "def add(a, b): return a + b + 1\n");
// The local interpreter can be a normal virtualenv symlink; detection must preserve it.
scenario("python-playwright", { "pyproject.toml": '[project]\nname="browser"\nversion="0.1.0"\ndependencies=["pytest", "pytest-playwright"]\n', "app.py": 'def heading(): return "Ready"\n', "tests/test_page.py": 'from app import heading\ndef test_page(page):\n    page.set_content("<h1>" + heading() + "</h1>")\n    assert page.locator("h1").inner_text() == "Ready"\n' }, "app.py", 'def heading(): return "Broken"\n', [[process.execPath, ["-e", "const f=require('fs'),p=require('path');f.symlinkSync(p.dirname(p.dirname(process.argv[1])),'.venv','dir')", py]]]);
for (const language of ["javascript", "typescript"]) {
  const typed = language === "typescript";
  scenario(language, { "package.json": JSON.stringify({ name: "qualification", private: true, scripts: { ...(typed ? { typecheck: "tsc --noEmit" } : {}), test: "node --test test.mjs" }, ...(typed ? { devDependencies: { typescript: "5.9.3" } } : {}) }), "tsconfig.json": '{"compilerOptions":{"strict":true,"noEmit":true},"include":["app.ts"]}', [typed ? "app.ts" : "app.mjs"]: typed ? "export const add = (a: number, b: number): number => a + b;\n" : "export const add = (a,b) => a+b;\n", "test.mjs": `import assert from 'node:assert/strict'; import {add} from './${typed ? "app.ts" : "app.mjs"}'; assert.equal(add(1,1),2);\n` }, typed ? "app.ts" : "app.mjs", typed ? "export const add = (a: number, b: number): number => a + b + 1;\n" : "export const add = (a,b) => a+b+1;\n", [["npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"]]]);
}
scenario("rust", { "Cargo.toml": '[package]\nname="qualification"\nversion="0.1.0"\nedition="2021"\n', "src/lib.rs": 'pub fn add(a: i32, b: i32) -> i32 {\n    a + b\n}\n#[test]\nfn regression() {\n    assert_eq!(add(1, 1), 2);\n}\n' }, "src/lib.rs", 'pub fn add(a: i32, b: i32) -> i32 { a + b + 1 }\n#[test]\nfn regression() { assert_eq!(add(1, 1), 2); }\n', [["cargo", ["generate-lockfile", "--offline"]]]);
for (const [name, extension, dialect] of [["c", "c", "C"], ["cpp", "cpp", "CXX"]]) scenario(name, { "CMakeLists.txt": `cmake_minimum_required(VERSION 3.20)\nproject(Qualification LANGUAGES ${dialect})\ninclude(CTest)\nadd_executable(regression app.${extension})\nadd_test(NAME arithmetic COMMAND regression)\n`, [`app.${extension}`]: "int add(int a, int b) { return a + b; }\nint main(void) { return add(1, 1) == 2 ? 0 : 1; }\n" }, `app.${extension}`, "int add(int a, int b) { return a + b + 1; }\nint main(void) { return add(1, 1) == 2 ? 0 : 1; }\n");
scenario("dart", { "pubspec.yaml": "name: qualification\nenvironment:\n  sdk: '>=3.0.0 <4.0.0'\ndev_dependencies:\n  test: ^1.25.0\n", "lib/app.dart": "int add(int a, int b) => a + b;\n", "test/app_test.dart": "import 'package:test/test.dart';\nimport 'package:qualification/app.dart';\n\nvoid main() {\n  test('addition', () => expect(add(1, 1), 2));\n}\n" }, "lib/app.dart", "int add(int a, int b) => a + b + 1;\n", [["dart", ["pub", "get"]]]);
scenario("swift", { "Package.swift": '// swift-tools-version: 5.9\nimport PackageDescription\nlet package = Package(name: "Qualification", products: [.library(name: "Qualification", targets: ["Qualification"])], targets: [.target(name: "Qualification"), .testTarget(name: "QualificationTests", dependencies: ["Qualification"])])\n', "Sources/Qualification/Add.swift": "public func add(_ a: Int, _ b: Int) -> Int { a + b }\n", "Tests/QualificationTests/AddTests.swift": "import XCTest\n@testable import Qualification\nfinal class AddTests: XCTestCase { func testAddition() { XCTAssertEqual(Qualification.add(1, 1), 2) } }\n" }, "Sources/Qualification/Add.swift", "public func add(_ a: Int, _ b: Int) -> Int { a + b + 1 }\n");
scenario("java", { "pom.xml": '<project><modelVersion>4.0.0</modelVersion><groupId>kit</groupId><artifactId>qualification</artifactId><version>1.0</version><properties><maven.compiler.source>17</maven.compiler.source><maven.compiler.target>17</maven.compiler.target></properties><dependencies><dependency><groupId>junit</groupId><artifactId>junit</artifactId><version>4.13.2</version><scope>test</scope></dependency></dependencies></project>', "src/main/java/Add.java": "public class Add { public static int add(int a, int b) { return a + b; } }\n", "src/test/java/AddTest.java": "import org.junit.Test; import static org.junit.Assert.assertEquals; public class AddTest { @Test public void addition() { assertEquals(2, Add.add(1, 1)); } }\n" }, "src/main/java/Add.java", "public class Add { public static int add(int a, int b) { return a + b + 1; } }\n");
report.status = report.scenarios.length > 0 && report.scenarios.every(row => row.status === "PASSED") ? "PASSED" : "FAILED";
fs.writeFileSync(path.join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
if (report.status !== "PASSED") process.exitCode = 1;
