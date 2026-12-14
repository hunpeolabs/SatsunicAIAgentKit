import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { inside, hash, projectFiles, revision } from "../mendix/project.mjs";
import { acquireLock } from "../mendix/tools.mjs";
import { analyzeGraph } from "./analysis.mjs";
import { planSemantics, validateSemanticBaseline } from "./semantics.mjs";

export const DIRECTORY = ".ai-agent-kit/mendix-migrate";
const STATE = `${DIRECTORY}/task.json`;
const SKIP = new Set([".git", ".svn", ".ai-agent-kit", "node_modules", ".next", "dist", "build", "coverage", ".codegraph", ".cocoindex_code", "__pycache__", ".venv", "vendor"]);
export function canonical(directory) {
  const absolute = path.resolve(directory);
  // Accept OS aliases such as /tmp, but no link inside the selected workspace.
  return fs.realpathSync(absolute);
}
export function targetFiles(root) {
  const files = new Map(); let bytes = 0;
  function walk(directory) {
    for (const name of fs.readdirSync(directory).sort()) {
      if (SKIP.has(name)) continue;
      const file = path.join(directory, name), rel = path.relative(root, file).split(path.sep).join("/");
      const stat = fs.lstatSync(file);
      if (stat.isSymbolicLink()) throw new Error(`Migration target contains a symbolic link: ${rel}`);
      if (stat.isDirectory()) walk(file);
      else if (stat.isFile()) {
        bytes += stat.size;
        if (files.size >= 50000 || bytes > 512 * 1024 * 1024) throw new Error("Migration target snapshot limit exceeded.");
        files.set(rel, hash(fs.readFileSync(file)));
      } else throw new Error(`Unsupported migration target entry: ${rel}`);
    }
  }
  walk(root); return files;
}
export const targetRevision = root => revision(targetFiles(root));
export function assertSeparate(source, target) {
  for (const [a, b] of [[source, target], [target, source]]) {
    const rel = path.relative(a, b);
    if (!rel || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel))) throw new Error("Migration source and target must be separate, non-nested directories.");
  }
}
export function writeJson(root, rel, value) {
  const bytes = JSON.stringify(value, null, 2) + "\n";
  if (Buffer.byteLength(bytes) > 8 * 1024 * 1024) throw new Error(`Migration JSON exceeds the readable 8 MiB limit; existing file was preserved: ${rel}`);
  const file = inside(root, rel); fs.mkdirSync(path.dirname(file), { recursive: true });
  const stage = inside(root, `${rel}.${crypto.randomUUID()}.tmp`);
  try { fs.writeFileSync(stage, bytes, { flag: "wx", mode: 0o600 }); fs.renameSync(stage, file); }
  finally { fs.rmSync(stage, { force: true }); }
}
export function readJson(root, rel) {
  const file = inside(root, rel), stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink > 1 || stat.size > 8 * 1024 * 1024) throw new Error(`Unsupported migration JSON input: ${rel}`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
export function loadTask(target) {
  const root = canonical(target), state = readJson(root, STATE);
  if (state.schema !== 1 || state.target !== root || !state.source?.root || !state.source?.project || !Array.isArray(state.features)) throw new Error("Invalid migration task binding.");
  const source = canonical(state.source.root); assertSeparate(source, root);
  if (source !== state.source.root) throw new Error("Migration source identity changed.");
  return { root, state };
}
export function saveTask(root, state) { writeJson(root, STATE, state); }
export function sourceRevision(state) { return revision(projectFiles(state.source.root, state.source.project)); }
export function withLock(root, work) {
  const file = inside(root, `${DIRECTORY}/task.lock`); fs.mkdirSync(path.dirname(file), { recursive: true });
  let release;
  try { release = acquireLock(file); }
  catch (error) { throw new Error(`Migration task is busy or its lock cannot be verified: ${error.message}`); }
  return Promise.resolve().then(work).finally(release);
}
export function migrationStatus(target) {
  const { root, state } = loadTask(target), source = sourceRevision(state), files = targetFiles(root), candidate = revision(files);
  const blockers = [];
  const analysis = state.analysis ? analyzeGraph(state.analysis) : null;
  if (state.analysisRequired && !analysis) blockers.push("ANALYSIS_REQUIRED");
  if (analysis) {
    migrationContract(root, state);
    if (analysis.status !== "READY_FOR_DESIGN") blockers.push("ANALYSIS_INCOMPLETE");
    const featureIds = new Set(state.features.map(feature => feature.id));
    if (analysis.decisions.some(node => node.disposition === "KEEP" && node.obligations.some(obligation => obligation.features.some(id => !featureIds.has(id))))) blockers.push("OBLIGATIONS_UNMAPPED");
  }
  let semantics = null;
  if (state.semanticRequired || state.semanticPlan) {
    if (!state.semanticPlan) blockers.push("SEMANTIC_PROFILE_REQUIRED");
    else {
      const plan = planSemantics(state.semanticPlan.profile);
      if (plan.sourceRevision !== state.source.revision || plan.digest !== state.semanticPlan.digest) blockers.push("SEMANTIC_PROFILE_STALE");
      if (plan.status !== "READY") blockers.push("SEMANTIC_COVERAGE_OPEN");
      if (!state.semanticBaseline) blockers.push("SEMANTIC_BASELINE_REQUIRED");
      else validateSemanticBaseline(state.semanticPlan, state.semanticBaseline);
      if (state.semanticFrozen && (state.semanticFrozen.planDigest !== plan.digest || state.semanticFrozen.baselineDigest !== state.semanticBaseline?.digest)) blockers.push("SEMANTIC_FROZEN_CONTRACT_CHANGED");
      semantics = { required: state.semanticRequired === true, planDigest: plan.digest, baselineDigest: state.semanticBaseline?.digest ?? null, status: plan.status, requiredCases: plan.cases.length, omittedCases: plan.omittedCases?.length ?? 0, frozen: !!state.semanticFrozen, blockers: plan.blockers, verification: state.verification?.semantics ?? null };
    }
  }
  if (source !== state.source.revision) blockers.push("SOURCE_CHANGED");
  if (!state.specification) blockers.push("SPECIFICATION_REQUIRED");
  if (state.specification?.gaps?.some(gap => gap.status === "OPEN")) blockers.push("COVERAGE_GAPS_OPEN");
  if (!state.design) blockers.push("DESIGN_REQUIRED");
  if (!state.features.length) blockers.push("FEATURES_REQUIRED");
  if (state.features.some(feature => feature.status !== "IMPLEMENTED")) blockers.push("FEATURES_INCOMPLETE");
  if (state.features.some(feature => feature.status === "IMPLEMENTED" && (!Array.isArray(feature.files) || !feature.files.length || feature.files.some(rel => !files.has(rel))))) blockers.push("IMPLEMENTATION_FILES_MISSING");
  if (!state.verification || state.verification.status !== "PASSED") blockers.push("VERIFICATION_REQUIRED");
  else if (state.verification.candidate !== candidate || state.verification.source !== source || state.verification.contract !== migrationContract(root, state)) blockers.push("VERIFICATION_STALE");
  return { schema: 1, status: blockers.length ? "NOT_READY" : "PASSED", source: state.source, currentSourceRevision: source, target: root, stack: state.stack, features: state.features, blockers, analysis: analysis ? { digest: analysis.digest, status: analysis.status, counts: analysis.counts, openUnknowns: analysis.openUnknowns } : null, semantics, verification: state.verification ?? null, next: state.next ?? "Inspect the source and record its business specification.", permissions: "UNCHANGED", evidenceClass: "LOCAL_EXECUTION" };
}
export function migrationContract(root, state) {
  const graph = state.analysis;
  if (graph && graph.sourceRevision !== state.source.revision) throw new Error("Migration analysis is stale.");
  const analysisRefs = graph ? [...Object.values(graph.coverage), ...graph.nodes, ...graph.edges, ...graph.unknowns].flatMap(row => row.sources) : [];
  const profile = state.semanticPlan?.profile;
  const semanticRefs = profile ? [...Object.values(profile.coverage), ...profile.facts, ...profile.facts.flatMap(fact => Object.values(fact.omittedProbes ?? {})), ...(state.semanticBaseline?.observations ?? [])].flatMap(row => row.sources) : [];
  const reads = [...new Set([...(state.specification?.features ?? []).flatMap(feature => feature.sources), ...analysisRefs, ...semanticRefs])].sort().map(ref => {
    const match = ref.match(/^\.ai-agent-kit\/mendix-migrate\/reads\/([a-f0-9]{64})\.json$/);
    if (!match) throw new Error("Invalid source evidence reference.");
    const value = readJson(root, ref);
    if (hash(JSON.stringify({ tool: value.tool, args: value.arguments, result: value.result })) !== match[1] || value.result?.revision !== state.source.revision) throw new Error("Migration source evidence changed or is stale.");
    if (value.tool === "source_file") {
      const file = inside(state.source.root, value.result.path), stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 512 * 1024 || hash(fs.readFileSync(file)) !== value.result.sha256) throw new Error("SOURCE_EVIDENCE_CHANGED: reread the source file and renew analysis/specification.");
    }
    return { ref, digest: hash(JSON.stringify(value)) };
  });
  let semanticSnapshot;
  if (state.semanticPlan && state.semanticSnapshot) {
    if (state.semanticSnapshot !== `${DIRECTORY}/baselines/${state.semanticBaseline?.digest}.json`) throw new Error("Invalid semantic baseline snapshot binding.");
    const snapshot = readJson(root, state.semanticSnapshot);
    if (snapshot.schema !== 1 || snapshot.plan?.digest !== state.semanticPlan.digest || validateSemanticBaseline(snapshot.plan, snapshot.baseline).digest !== state.semanticBaseline.digest) throw new Error("Retained semantic baseline snapshot changed.");
    semanticSnapshot = { ref: state.semanticSnapshot, digest: hash(JSON.stringify(snapshot)) };
  }
  return hash(JSON.stringify({ source: state.source, stack: state.stack, request: state.request, analysis: state.analysis, analysisRequired: state.analysisRequired, specification: state.specification, design: state.design, features: state.features, ...(state.semanticRequired || state.semanticPlan ? { semanticRequired: state.semanticRequired, semanticPlan: state.semanticPlan, semanticBaseline: state.semanticBaseline, semanticSnapshot } : {}), reads }));
}
function bindingFor(root, id) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id ?? "")) throw new Error("Invalid source task identifier.");
  const rel = `${DIRECTORY}/bindings/${id}.json`;
  if (!fs.existsSync(inside(root, rel))) return null;
  const binding = readJson(root, rel), target = canonical(binding.target), { state } = loadTask(target);
  if (binding.schema !== 1 || binding.sourceTask !== id || binding.source !== canonical(root) || state.source.root !== canonical(root) || binding.migration !== state.id) throw new Error("Migration source-task binding changed or is invalid.");
  return { binding, target };
}
export function migrationAdmission(root, task) {
  if (fs.existsSync(inside(root, STATE))) return migrationStatus(root);
  const linked = bindingFor(root, task.id);
  if (linked) return migrationStatus(linked.target);
  return task.workflow_routing?.workflow === "mendix_migrate" ? { status: "NOT_READY", blockers: ["MIGRATION_TARGET_REQUIRED"] } : null;
}
export function migrationInput(root, id) {
  if (!fs.existsSync(inside(root, STATE))) {
    if (!id) return null;
    const linked = bindingFor(root, id);
    return linked ? { binding: linked.binding, target: migrationInput(linked.target) } : null;
  }
  const { state } = loadTask(root);
  return { taskHash: hash(fs.readFileSync(inside(root, STATE))), sourceRevision: sourceRevision(state), targetRevision: targetRevision(root) };
}
