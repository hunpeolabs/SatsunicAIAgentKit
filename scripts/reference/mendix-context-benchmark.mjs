// Scripted real-model read benchmark. This measures tool output/latency, not LLM
// reasoning quality, billed tokens, or an autonomous task success rate.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { setupMendix } from "../../src/mendix/setup.mjs";
import { discoverProject, projectFiles, revision } from "../../src/mendix/project.mjs";
const argv = process.argv.slice(2);
const option = (key, fallback) => { const i = argv.indexOf(key); return i < 0 ? fallback : argv[i + 1]; };
if (!option("--fixture") || !option("--cache")) throw new Error("Supply --fixture and --cache; only a disposable copy is used.");
const fixture = fs.realpathSync(option("--fixture")), project = discoverProject(fixture), original = projectFiles(fixture, project);
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "aak-mendix-context-benchmark-"));
const output = path.resolve(option("--output", path.join(root, "report.json")));
const report = { schema: 1, status: "FAILED", evidence: "SCRIPTED_REAL_MODEL_READS", root, fixture, project, platform: process.platform, arch: process.arch, measurements: [], billedTokens: "NOT_MEASURED", autonomousTaskSuccess: "NOT_EVALUATED", nativeStudioPro: "NOT_RUN" };
for (const rel of original.keys()) { const destination = path.join(root, rel); fs.mkdirSync(path.dirname(destination), { recursive: true }); fs.copyFileSync(path.join(fixture, rel), destination); }
try {
  execFileSync("git", ["init", "-q"], { cwd: root });
  const state = await setupMendix({ target: root, adapters: ["codex", "claude"] }, { cacheRoot: path.resolve(option("--cache")), io: { log(text) { console.error(text); } } });
  const { createBridge } = await import(pathToFileURL(path.join(root, ".ai-agent-kit/mendix/runtime/bridge.mjs")));
  const call = createBridge(root), name = option("--name", "Administration.Account"), type = option("--type", "entity");
  report.mxcli = { version: state.mxcli.version, sha256: state.mxcli.sha256 }; report.identity = state.identity;
  async function measure(label, operation) {
    const start = performance.now(), result = await operation(), serialized = JSON.stringify(result);
    report.measurements.push({ label, elapsedMs: performance.now() - start, outputChars: serialized.length, estimatedTokensCharsDiv4: Math.ceil(serialized.length / 4), metrics: result.metrics });
    return result;
  }
  const direct = await measure("full-target-and-impact", async () => {
    const target = await call("mendix_describe", { name, type });
    const impact = await call("mendix_impact", { name });
    return { target: target.mdl, impact: impact.impact, metrics: { subprocesses: target.metrics.subprocesses + impact.metrics.subprocesses } };
  });
  const context = await measure("bounded-context-cold", () => createBridge(root)("mendix_context", { name, type, maxChars: 4000, maxRelated: 0 }));
  await measure("bounded-context-warm", () => call("mendix_context", { name, type, maxChars: 4000, maxRelated: 0 }));
  const source = context.documents.find(d => d.kind === "target");
  // References are session-local, so reconstruct from a bounded call on `call`.
  const first = await call("mendix_describe", { name, type, maxChars: 256 }); let reconstructed = first.mdl, offset = first.nextOffset;
  while (offset !== null) { const next = await call("mendix_read_result", { resultRef: first.resultRef, revision: first.revision, offset, maxChars: 4000 }); reconstructed += next.text; offset = next.nextOffset; }
  assert.equal(reconstructed, direct.target); assert.ok(source.text.length);
  const matches = [], fullSearch = await call("mendix_search", { query: option("--query", "Account"), limit: 1 });
  let page = fullSearch;
  do { matches.push(...page.matches); if (page.nextOffset === null) break; page = await call("mendix_search", { query: option("--query", "Account"), limit: 10, offset: page.nextOffset, revision: page.revision }); } while (true);
  assert.equal(matches.length, fullSearch.total);
  await measure("unchanged-description", () => call("mendix_describe", { name, type, ifResultRef: first.resultRef }));
  report.pagination = { total: matches.length, exactReconstruction: true };
  const before = revision(projectFiles(root, project)); fs.appendFileSync(path.join(root, project), "test-stale-state");
  try { await assert.rejects(call("mendix_read_result", { resultRef: first.resultRef, revision: before }), /revision changed/); }
  finally { fs.copyFileSync(path.join(fixture, project), path.join(root, project)); }
  report.staleReadRejected = true;
  assert.equal(revision(projectFiles(root, project)), revision(original));
  assert.equal(revision(projectFiles(fixture, project)), revision(original)); report.sourcePreserved = true;
  report.status = "PASSED";
} catch (error) { report.error = error.stack; process.exitCode = 1; }
fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
