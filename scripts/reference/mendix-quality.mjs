// Real Linux validation/runtime proof for the completion gate, in a disposable app.
// Fixture preparation uses mxcli directly; this does not qualify production writes.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { bootstrap } from "../../src/bootstrap.mjs";
import { projectFiles, discoverProject, readState } from "../../src/mendix/project.mjs";
import { createTask } from "../../src/governed-runtime.mjs";
import { installVerificationPolicy, runVerification, verificationDecision, completeVerifiedTask } from "../../src/verification.mjs";
import { runTool, requireSuccess } from "../../src/mendix/tools.mjs";
const args = process.argv.slice(2);
const option = key => { const i = args.indexOf(key); if (i < 0 || !args[i + 1]) throw new Error(`Missing ${key}`); return path.resolve(args[i + 1]); };
const source = option("--fixture"), cache = option("--cache"), output = option("--output");
const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
fs.mkdirSync(output, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-model-quality-"));
const put = (name, text) => { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), text); };
const git = values => execFileSync("git", values, { cwd: root, stdio: "pipe" });
const report = { schema: 1, status: "FAILED", scope: "REAL_MENDIX_COMPLETION_PIPELINE", root, platform: process.platform, node: process.version, nativeStudioPro: "NOT_RUN", productionWritesEnabled: false, steps: [] };
try {
  assert.equal(process.platform, "linux");
  const project = discoverProject(source);
  for (const name of projectFiles(source, project).keys()) { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.copyFileSync(path.join(source, name), path.join(root, name)); }
  git(["init", "-q"]);
  await bootstrap({ target: root, agents: "codex", mendix: true }, { io: { log(text) { console.error(text); } }, mendix: { cacheRoot: cache, io: { log(text) { console.error(text); } } } });
  const state = readState(root); assert.equal(state.validator.status, "PASSED"); assert.equal(state.writeReady, false);
  put("quality/total.test.mdl", fs.readFileSync(path.join(base, "test/fixtures/mendix/total.test.mdl")));
  // Deliberately limited to this pinned mxcli fixture format, not a general XML parser.
  put("quality/junit.mjs", String.raw`import fs from 'node:fs';
const xml=fs.readFileSync(process.argv[2],'utf8');
const names={'Quantity times unit price':'normal-total','Zero quantity costs nothing':'zero-quantity'};
const nodes=[...xml.matchAll(/<testcase\b([^>]*)>([\s\S]*?)<\/testcase>/g)];
if(nodes.length!==2||(xml.match(/<testcase\b/g)||[]).length!==2)throw new Error('Expected exactly two complete fixture cases');
const cases=nodes.map(([,attrs,body])=>{
 const name=attrs.match(/\bname="([^"]+)"/)?.[1];
 const id=names[name];if(!id)throw new Error('Unknown fixture case');
 const properties=[...body.matchAll(/<property\b([^>]*)>/g)].map(m=>m[1]);
 const count=properties.filter(p=>/\bname="assertions"/.test(p));
 if(count.length!==1)throw new Error('Missing or duplicate assertions property');
 const raw=count[0].match(/\bvalue="([0-9]+)"/)?.[1];if(raw===undefined)throw new Error('Invalid assertions count');
 return {id,status:/<(?:failure|error)\b/.test(body)?'FAILED':/<skipped\b/.test(body)?'SKIPPED':'PASSED',assertions:Number(raw)};
});
console.log(JSON.stringify(cases));
`);
  put("quality/behavior.mjs", `import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import os from 'node:os'; import {pathToFileURL} from 'node:url'; import {spawnSync} from 'node:child_process';
const state=JSON.parse(fs.readFileSync('.ai-agent-kit/mendix/installation.json'));
const folder=path.resolve('.ai-agent-kit/quality');fs.mkdirSync(folder,{recursive:true});const junit=path.join(folder,crypto.randomUUID()+'.xml');
const {projectFiles,revision}=await import(pathToFileURL(path.resolve('.ai-agent-kit/mendix/runtime/project.mjs')));
const copy=fs.mkdtempSync(path.join(os.tmpdir(),'aak-behavior-copy-'));
for(const name of projectFiles(process.cwd(),state.project).keys()){fs.mkdirSync(path.dirname(path.join(copy,name)),{recursive:true});fs.copyFileSync(name,path.join(copy,name));}
if(revision(projectFiles(copy,state.project))!==process.env.AAK_MENDIX_MODEL_REVISION)throw new Error('Test copy differs from bound model');
const r=spawnSync(state.mxcli.path,['test',path.resolve('quality/total.test.mdl'),'-p',path.join(copy,state.project),'--local','--db-type','hsqldb','--skip-app-startup','--require-assertions','--junit',junit],{cwd:copy,encoding:'utf8',timeout:480000,maxBuffer:4*1024*1024});
console.error(r.stdout||'',r.stderr||'');fs.rmSync(copy,{recursive:true,force:true});
const parsed=spawnSync(process.execPath,['quality/junit.mjs',junit],{encoding:'utf8',timeout:10000});
if(parsed.status!==0||parsed.error||r.error||r.signal){console.error(parsed.stderr||parsed.error||r.error||r.signal);process.exit(1);}
const cases=JSON.parse(parsed.stdout);
console.log(JSON.stringify({schema_version:1,status:r.status===0?'PASSED':'FAILED',candidate_hash:process.env.AAK_CANDIDATE_HASH,project:state.project,model_revision:process.env.AAK_MENDIX_MODEL_REVISION,role:'behavior',environment:{kind:'mendix-runtime',version:state.identity.version},cases}));
`);
  const common = { required: true, command: process.execPath, parser: "mendix", timeout_ms: 600000, tool_version: `mxcli ${state.mxcli.version}; Mendix ${state.identity.version}` };
  const policy = { schema_version: 1, review_required: false, protected_paths: ["quality"], checks: [
    { ...common, id: "model", kind: "static", commit: true, tier: "fast", args: [".ai/scripts/check_mendix_model.mjs"], mendix_contract: { project, role: "model", scenarios: ["model-consistency"] } },
    { ...common, id: "behavior", kind: "test", commit: false, tier: "handoff", args: ["quality/behavior.mjs"], mendix_contract: { project, role: "behavior", scenarios: ["normal-total", "zero-quantity"] } }
  ] };
  put(".ai/verification.json", JSON.stringify(policy));
  git(["add", "."]); git(["-c", "user.name=Quality fixture", "-c", "user.email=quality@example.invalid", "commit", "-qm", "test: pin disposable quality baseline"]);
  createTask({ target: root, id: "QUALITY", goal: "Correct quantity times price, including zero", acceptanceCriteria: ["Normal total is 30; zero quantity is 0"], paths: [project, "mprcontents/**"], orchestrate: false });
  installVerificationPolicy({ target: root });
  const red = runVerification({ target: root, id: "QUALITY", onProgress: item => console.error(JSON.stringify(item)) });
  fs.writeFileSync(path.join(output, "red.json"), JSON.stringify(red, null, 2));
  assert.equal(red.status, "BLOCKED"); assert.equal(red.checks.find(c => c.id === "model").status, "PASSED"); assert.equal(red.checks.find(c => c.id === "behavior").status, "FAILED");
  const redCases = red.checks.find(c => c.id === "behavior").result.mendix.cases;
  assert.equal(redCases.length, 2); assert.ok(redCases.every(c => c.status === "FAILED" && c.assertions > 0));
  assert.throws(() => completeVerifiedTask({ target: root, id: "QUALITY" }), /Completion blocked/);
  report.steps.push("Valid model with wrong runtime results cannot complete");
  requireSuccess(await runTool(state.mxcli.path, ["exec", path.join(base, "test/fixtures/mendix/fix.mdl"), "-p", path.join(root, project)], {cwd:root,timeout:120000}), "Disposable fixture preparation failed");
  const green = runVerification({ target: root, id: "QUALITY", onProgress: item => console.error(JSON.stringify(item)) });
  fs.writeFileSync(path.join(output, "green.json"), JSON.stringify(green, null, 2));
  assert.equal(green.status, "PASSED", JSON.stringify(green.blockers));
  assert.equal(completeVerifiedTask({ target: root, id: "QUALITY" }).status, "PASSED");
  assert.equal(green.checks.find(c => c.id === "behavior").result.mendix.cases.length, 2);
  report.steps.push("Matching validator and the same two runtime assertions permit verified completion");
  const staleScript = ".ai-agent-kit/quality/stale.mdl";
  put(staleScript, fs.readFileSync(path.join(base, "test/fixtures/mendix/seed.mdl"), "utf8").replace("CREATE MICROFLOW", "CREATE OR MODIFY MICROFLOW"));
  requireSuccess(await runTool(state.mxcli.path, ["exec", path.join(root, staleScript), "-p", path.join(root, project)], {cwd:root,timeout:120000}), "Disposable stale fixture preparation failed");
  const stale = verificationDecision({ target: root, id: "QUALITY" });
  fs.writeFileSync(path.join(output, "stale.json"), JSON.stringify(stale, null, 2));
  assert.equal(stale.status, "BLOCKED"); report.steps.push("Subsequent model edit invalidates completion evidence without rerunning tests");
  report.model = { project, version: state.identity.version, format: state.identity.format }; report.status = "PASSED";
} catch (error) { report.error = error.stack; process.exitCode = 1; }
const reports = path.join(root, ".ai-agent-kit/quality");
if (fs.existsSync(reports)) for (const name of fs.readdirSync(reports).filter(name => name.endsWith(".xml"))) fs.copyFileSync(path.join(reports, name), path.join(output, name));
fs.writeFileSync(path.join(output, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
