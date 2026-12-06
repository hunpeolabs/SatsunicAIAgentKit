import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createBridge } from "../mendix/bridge.mjs";
import { readState, inside, hash, projectFiles, revision } from "../mendix/project.mjs";
import { acquireLock, runTool } from "../mendix/tools.mjs";
import { redactSensitive } from "../action-gateway.mjs";
import { DIRECTORY, canonical, assertSeparate, writeJson, readJson, loadTask, saveTask, sourceRevision, targetRevision, targetFiles, withLock, migrationStatus, migrationContract } from "./state.mjs";
import { analyzeGraph, analysisView, obligationRequirements, collectObligationProof } from "./analysis.mjs";
import { planSemantics, validateSemanticBaseline, compareSemanticObservations } from "./semantics.mjs";

export const REQUIRED_CHECKS = ["build", "behavior", "authorization", "browser", "database", "independence"];
const text = (value, name, max = 8000) => { if (typeof value !== "string" || !value.trim() || value.length > max || value.includes("\0")) throw new Error(`Invalid ${name}.`); return value; };
const list = (value, name) => { if (!Array.isArray(value) || !value.length || value.length > 500) throw new Error(`${name} must be a non-empty bounded list.`); return value; };

export function isMigrationRequest(request) {
  const normalized = String(request).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").toLowerCase();
  return /\b(mendix|microflows?|\.mpr)\b/.test(normalized) && /\b(migrat\w*|convert|rebuild|rewrite|port|chuyen|dung lai|viet lai)\b/.test(normalized);
}
export function startMigration({ source, target, stack, request }) {
  source = canonical(source); target = canonical(target); assertSeparate(source, target);
  const installation = readJson(source, `${DIRECTORY}/installation.json`);
  if (installation.schema !== 1 || installation.enabled !== true) throw new Error("Install the optional --mendix-migrate capability first.");
  for (const key of ["frontend", "backend", "database"]) text(stack?.[key], `stack.${key}`, 160);
  text(request, "rebuild request", 32000);
  const existing = inside(target, `${DIRECTORY}/task.json`);
  if (fs.existsSync(existing)) throw new Error("A migration is already bound to this target. Use status/resume; do not replace its task.");
  const content = fs.readdirSync(target).filter(name => name !== ".git");
  if (content.length) throw new Error("Start requires a new empty target directory. Existing application files were preserved.");
  const reader = readState(source); if (!reader?.readReady) throw new Error("Mendix source reader is not ready.");
  const state = { schema: 1, id: crypto.randomUUID(), source: { root: source, project: reader.project, version: reader.identity.version, revision: revision(projectFiles(source, reader.project)) }, target,
    stack, request, analysisRequired: true, semanticRequired: true, features: [], created: new Date().toISOString(), next: "Read source modules, code, permissions and entrypoints; record evidence and gaps before designing the target.", history: [] };
  fs.mkdirSync(path.dirname(existing), { recursive: true });
  const release = acquireLock(inside(target, `${DIRECTORY}/task.lock`));
  try {
    if (fs.existsSync(existing)) throw new Error("A migration is already bound to this target. Use status/resume.");
    saveTask(target, state); return migrationStatus(target);
  } finally { release(); }
}
export async function inspectMigration(target, args = {}, deps = {}) {
  const { root, state } = loadTask(target);
  if (sourceRevision(state) !== state.source.revision) throw new Error("SOURCE_CHANGED: review the new source before continuing.");
  const allowed = ["mendix_status", "mendix_list", "mendix_describe", "mendix_search", "mendix_impact", "mendix_context", "source_file"];
  const tool = args.tool ?? "mendix_status";
  if (!allowed.includes(tool)) throw new Error("Migration inspection permits source reads only.");
  let result;
  if (tool === "source_file") {
    const rel = args.arguments?.path;
    if (typeof rel !== "string" || !/\.(?:java|js|jsx|ts|tsx|json|xml|yaml|yml|css|scss|md|txt|sql)$/i.test(rel) || rel.split(/[\\/]/).some(part => part.startsWith("."))) throw new Error("Select an explicit source code/document file; hidden files and runtime state are excluded.");
    const file = inside(state.source.root, rel), stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 512 * 1024) throw new Error("Source file must be a regular, bounded text file (512 KiB).");
    const bytes = fs.readFileSync(file), content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    result = redactSensitive({ revision: state.source.revision, path: rel, sha256: hash(bytes), content, truncated: false });
  } else result = await (deps.call ?? createBridge(state.source.root))(tool, { ...(args.arguments ?? {}), ...(tool === "mendix_status" ? {} : { revision: state.source.revision }) });
  // status has no revision input; avoid unsupported schema fields.
  if (result.revision !== state.source.revision) throw new Error("Source read is not bound to the migration revision.");
  const ref = hash(JSON.stringify({ tool, args: args.arguments ?? {}, result }));
  writeJson(root, `${DIRECTORY}/reads/${ref}.json`, { tool, arguments: args.arguments ?? {}, result });
  return { ...result, evidenceRef: `${DIRECTORY}/reads/${ref}.json` };
}
export async function linkMigration(target, { sourceTask }) {
  const { root, state } = loadTask(target);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(sourceTask ?? "")) throw new Error("Invalid source task identifier.");
  const task = readJson(state.source.root, `.ai-agent-kit/runtime/tasks/${sourceTask}.json`);
  if (task.id !== sourceTask || task.workflow_routing?.workflow !== "mendix_migrate") throw new Error("Link requires the explicit migration-routed source task; no latest-task fallback.");
  return withLock(state.source.root, () => {
    const rel = `${DIRECTORY}/bindings/${sourceTask}.json`;
    const binding = { schema: 1, sourceTask, source: state.source.root, target: root, migration: state.id };
    if (fs.existsSync(inside(state.source.root, rel)) && JSON.stringify(readJson(state.source.root, rel)) !== JSON.stringify(binding)) throw new Error("Source task is already bound to another migration; existing work was preserved.");
    writeJson(state.source.root, rel, binding); return { ...binding, status: "LINKED" };
  });
}
export async function recordMigration(target, kind, input) {
  const { root } = loadTask(target);
  return withLock(root, () => {
    const { state } = loadTask(root);
    if (sourceRevision(state) !== state.source.revision) throw new Error("SOURCE_CHANGED: refresh source binding and review affected work first.");
    if (kind === "analyze") {
      if (state.semanticFrozen) throw new Error("SEMANTIC_PLAN_FROZEN: retain the current plan; refresh the source binding with an explicit review reason before replanning.");
      analyzeGraph(input);
      if (input.sourceRevision !== state.source.revision) throw new Error("Migration analysis is stale.");
      state.analysis = input; state.analysisRequired = true;
      delete state.semanticPlan; delete state.semanticBaseline; delete state.semanticSnapshot;
      migrationContract(root, state);
      delete state.design;
      state.features = state.features.map(feature => ({ ...feature, status: "PENDING" }));
      state.next = "Resolve analysis blockers, map retained obligations to features, then renew target design and checks.";
    } else if (kind === "specification") {
      if (state.semanticFrozen) throw new Error("SEMANTIC_PLAN_FROZEN: retain the current scope or explicitly review a source refresh before replanning.");
      list(input.features, "features"); const ids = new Set();
      for (const feature of input.features) {
        text(feature.id, "feature id", 80); if (ids.has(feature.id)) throw new Error("Duplicate feature id."); ids.add(feature.id);
        text(feature.summary, "feature summary"); list(feature.acceptance, "feature acceptance");
        for (const item of feature.acceptance) text(item, "acceptance criterion");
        list(feature.sources, "feature sources");
        for (const ref of feature.sources) {
          const evidence = readJson(root, ref);
          if (!ref.startsWith(`${DIRECTORY}/reads/`) || evidence.result?.revision !== state.source.revision) throw new Error("Feature sources require retained reads from this source revision.");
        }
      }
      if (!Array.isArray(input.gaps) || input.gaps.some(gap => typeof gap !== "object" || !gap.description || !["OPEN", "RESOLVED"].includes(gap.status))) throw new Error("Specification requires explicit coverage gaps, including an empty list when none are known.");
      if (!Array.isArray(input.excluded)) throw new Error("Specification requires excluded source concerns with rationale.");
      for (const item of input.excluded) { text(item.name, "excluded concern"); text(item.reason, "exclusion rationale"); }
      state.specification = input; state.features = input.features.map(feature => ({ id: feature.id, status: "PENDING", files: [] })); delete state.design;
      delete state.semanticPlan; delete state.semanticBaseline; delete state.semanticSnapshot;
      migrationContract(root, state);
    } else if (kind === "semantics") {
      if (!state.specification || !state.analysis) throw new Error("Record the cited analysis and source specification before semantic planning.");
      if (state.semanticFrozen) throw new Error("SEMANTIC_PLAN_FROZEN: source expectations cannot change after implementation checkpoints.");
      const plan = planSemantics(input);
      if (plan.sourceRevision !== state.source.revision) throw new Error("Semantic profile is stale.");
      for (const fact of plan.profile.facts) {
        if (!state.analysis.nodes.some(node => node.id === fact.owner && node.disposition === "KEEP")) throw new Error("Semantic owner must be a retained source graph node.");
        if (fact.features.some(id => !state.features.some(feature => feature.id === id))) throw new Error("Semantic fact references unknown features.");
      }
      state.semanticRequired = true; state.semanticPlan = plan; delete state.semanticBaseline; delete state.semanticSnapshot; delete state.design;
      state.features = state.features.map(feature => ({ ...feature, status: "PENDING" }));
      migrationContract(root, state);
      state.next = "Inspect planned semantic cases, resolve unknown applicability and freeze source-derived expected outcomes before implementation checkpoints.";
    } else if (kind === "baseline") {
      if (!state.semanticPlan || state.semanticPlan.status !== "READY") throw new Error("Resolve semantic coverage before freezing expected outcomes.");
      if (state.semanticFrozen) throw new Error("SEMANTIC_BASELINE_FROZEN: expected values and comparison rules cannot change after implementation checkpoints.");
      state.semanticBaseline = validateSemanticBaseline(state.semanticPlan, input);
      delete state.semanticSnapshot;
      migrationContract(root, state);
      const snapshot = { schema: 1, plan: state.semanticPlan, baseline: state.semanticBaseline };
      state.semanticSnapshot = `${DIRECTORY}/baselines/${state.semanticBaseline.digest}.json`;
      if (fs.existsSync(inside(root, state.semanticSnapshot))) {
        if (JSON.stringify(readJson(root, state.semanticSnapshot)) !== JSON.stringify(snapshot)) throw new Error("Retained semantic baseline snapshot changed.");
      } else writeJson(root, state.semanticSnapshot, snapshot);
      state.next = "Implement the selected stack; emit actual semantic outcomes from scoped checks rather than PASS labels.";
    } else if (kind === "design") {
      if (!state.specification) throw new Error("Record the source specification first.");
      if (state.semanticRequired && state.semanticPlan?.status !== "READY") throw new Error("Record a complete source semantic profile before target design.");
      for (const key of ["architecture", "api", "data", "authorization", "operations"]) text(input[key], `design.${key}`, 32000);
      list(input.decisions, "design decisions"); state.design = input;
    } else if (kind === "checkpoint") {
      if (!state.design) throw new Error("Record the target design first.");
      if (state.semanticRequired && !state.semanticBaseline) throw new Error("Freeze source semantic expectations before implementation checkpoints.");
      const feature = state.features.find(item => item.id === input.feature);
      if (!feature || !["PENDING", "IMPLEMENTED"].includes(input.status)) throw new Error("Unknown feature or checkpoint status.");
      list(input.files, "implementation files");
      const tracked = targetFiles(root);
      for (const rel of input.files) { if (typeof rel !== "string" || !tracked.has(rel)) throw new Error("Implementation files must be retained application source, not ignored runtime/build/test output."); const file = inside(root, rel); if (!fs.statSync(file).isFile()) throw new Error("Implementation file is missing."); }
      feature.status = input.status; feature.files = input.files; state.next = text(input.next, "next action");
      if (input.status === "IMPLEMENTED" && state.semanticRequired && !state.semanticFrozen) state.semanticFrozen = { planDigest: state.semanticPlan.digest, baselineDigest: state.semanticBaseline.digest, at: new Date().toISOString(), candidate: targetRevision(root) };
    } else throw new Error("Unsupported migration record kind.");
    delete state.verification;
    state.history.push({ kind, at: new Date().toISOString(), inputHash: hash(JSON.stringify(input)) });
    if (state.history.length > 500) throw new Error("Migration history limit exceeded; archive evidence before continuing.");
    saveTask(root, state); return migrationStatus(root);
  });
}
export function inspectAnalysis(target, input = {}) {
  const { root, state } = loadTask(target);
  if (sourceRevision(state) !== state.source.revision) throw new Error("SOURCE_CHANGED: refresh analysis before viewing current facts.");
  if (!state.analysis) throw new Error("Record migration analysis first.");
  migrationContract(root, state);
  if (input.kind === "semantics") {
    const { offset = 0, limit = 25, section = "cases" } = input;
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error("Semantic view requires offset >= 0 and limit 1-100.");
    if (!["cases", "omissions"].includes(section)) throw new Error("Semantic view section must be cases or omissions.");
    if (!state.semanticPlan) throw new Error("Record a semantic profile first.");
    const rows = section === "cases" ? state.semanticPlan.cases : state.semanticPlan.omittedCases ?? [];
    return { ...migrationStatus(root).semantics, section, rows: rows.slice(offset, offset + limit), total: rows.length, nextOffset: offset + limit < rows.length ? offset + limit : null };
  }
  return analysisView(analyzeGraph(state.analysis), input);
}
export async function refreshMigration(target, { expectedRevision, reason }) {
  const { root } = loadTask(target);
  return withLock(root, () => {
    const { state } = loadTask(root); const current = sourceRevision(state);
    if (current !== expectedRevision) throw new Error("Source changed again; reread before refreshing.");
    text(reason, "source change review");
    state.history.push({ kind: "source-refresh", previous: state.source.revision, current, reason, at: new Date().toISOString() });
    if (state.semanticPlan) state.history.push({ kind: "semantic-rebaseline", planDigest: state.semanticPlan.digest, baselineDigest: state.semanticBaseline?.digest ?? null, snapshot: state.semanticSnapshot ?? null, reason, at: new Date().toISOString() });
    state.source.revision = current; delete state.analysis; delete state.specification; delete state.design; delete state.verification; delete state.semanticPlan; delete state.semanticBaseline; delete state.semanticSnapshot; delete state.semanticFrozen;
    state.features = state.features.map(feature => ({ ...feature, status: "PENDING" }));
    state.next = "Review changed source; renew specification and design. Existing target files are preserved.";
    saveTask(root, state); return migrationStatus(root);
  });
}
export async function verifyMigration(target, input, deps = {}) {
  const { root } = loadTask(target);
  return withLock(root, async () => {
    const { state } = loadTask(root), status = migrationStatus(root);
    if (status.blockers.some(item => item !== "VERIFICATION_REQUIRED" && item !== "VERIFICATION_STALE")) throw new Error(`Migration is not ready for verification: ${status.blockers.join(", ")}`);
    if (state.specification.gaps.some(gap => gap.status === "OPEN")) throw new Error("Resolve or explicitly scope source coverage gaps before completion.");
    list(input.checks, "verification checks");
    if (input.checks.length > 100) throw new Error("Verification is limited to 100 checks per attempt.");
    const categories = new Set(), ids = new Set(), outputPaths = new Set();
    for (const check of input.checks) {
      text(check.id, "check id", 80); if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(check.id)) throw new Error("Check id must use letters, numbers, underscore or hyphen."); if (ids.has(check.id)) throw new Error("Duplicate check id."); ids.add(check.id);
      text(check.category, "check category", 80); categories.add(check.category);
      list(check.command, "check command"); for (const arg of check.command) text(arg, "command argument");
      if (check.timeoutMs !== undefined && (!Number.isInteger(check.timeoutMs) || check.timeoutMs < 100 || check.timeoutMs > 600000)) throw new Error("Invalid check timeout.");
      if (!Array.isArray(check.features) || check.features.some(id => !state.features.some(feature => feature.id === id))) throw new Error("Check references unknown features.");
      if (!check.resultFile?.startsWith("coverage/mendix-migrate/")) throw new Error("Each check must write a fresh structured result under coverage/mendix-migrate/.");
      inside(root, check.resultFile);
      if (outputPaths.has(check.resultFile)) throw new Error("Check result paths must be unique."); outputPaths.add(check.resultFile);
    }
    if (REQUIRED_CHECKS.some(category => !categories.has(category))) throw new Error(`Required check categories: ${REQUIRED_CHECKS.join(", ")}`);
    for (const feature of state.features) if (!input.checks.some(check => check.category === "behavior" && check.features.includes(feature.id))) throw new Error(`Behavior check missing for ${feature.id}.`);
    const source = sourceRevision(state), candidate = targetRevision(root), contract = migrationContract(root, state), checks = [];
    const requirements = obligationRequirements(state.analysis), proved = new Set();
    const semanticPlan = state.semanticPlan, semanticRows = [], semanticSeen = new Set();
    const semanticCases = new Map((semanticPlan?.cases ?? []).map(item => [item.id, item]));
    const attempt = crypto.randomUUID();
    // Fail closed if the process is interrupted, even when a previous attempt passed.
    state.verification = { status: "RUNNING", source, candidate, contract, attempt, checks: [] }; saveTask(root, state);
    for (const check of input.checks) {
      if (deps.signal?.aborted) throw new Error("Migration verification cancelled.");
      const resultFile = inside(root, check.resultFile);
      if (fs.existsSync(resultFile)) throw new Error(`Check result already exists; use a fresh path: ${check.resultFile}`);
      let result;
      try { result = await (deps.execute ?? runTool)(check.command[0], check.command.slice(1), { cwd: root, timeout: check.timeoutMs ?? 120000, maxBytes: 1024 * 1024, signal: deps.signal }); }
      catch (error) {
        writeJson(root, `${DIRECTORY}/attempts/${attempt}/${check.id}.json`, redactSensitive({ ...check, status: "INTERRUPTED", error: error.message }));
        throw error;
      }
      const evidence = redactSensitive({ ...check, code: result.code, stdout: result.stdout, stderr: result.stderr });
      writeJson(root, `${DIRECTORY}/attempts/${attempt}/${check.id.replace(/[^a-zA-Z0-9_-]/g, "_")}.json`, evidence);
      let assertions;
      try { assertions = readJson(root, check.resultFile); } catch { assertions = null; }
      let passed = result.code === 0 && assertions?.schema === 1 && assertions.failures === 0 && Number.isSafeInteger(assertions.assertions) && assertions.assertions > 0 && assertions.skipped === 0;
      let obligationError;
      if (passed && state.analysis) {
        try { for (const key of collectObligationProof(assertions, check, requirements)) proved.add(key); }
        catch (error) { passed = false; obligationError = error.message; }
      }
      let semanticError;
      if (passed && semanticPlan && assertions.semantics !== undefined) {
        try {
          const proof = assertions.semantics;
          if (proof?.planDigest !== semanticPlan.digest || proof.baselineDigest !== state.semanticBaseline.digest || !Array.isArray(proof.observations) || proof.observations.length > assertions.assertions) throw new Error("Semantic report requires current plan/baseline digests and bounded executed observations.");
          const staged = [];
          for (const observation of proof.observations) {
            const planned = semanticCases.get(observation?.id);
            if (!planned || semanticSeen.has(observation.id) || staged.some(row => row.id === observation.id) || planned.category !== check.category || planned.features.some(id => !check.features.includes(id))) throw new Error("Semantic observation is duplicate, unknown or outside the check category/feature scope.");
            staged.push(observation);
          }
          const comparison = compareSemanticObservations(semanticPlan, state.semanticBaseline, staged);
          for (const observation of staged) { semanticSeen.add(observation.id); semanticRows.push(observation); }
          if (comparison.counts.FAILED) { passed = false; semanticError = `${comparison.counts.FAILED} executed semantic outcome(s) differ from the frozen baseline.`; }
        } catch (error) { passed = false; semanticError = error.message; }
      }
      checks.push({ id: check.id, category: check.category, features: check.features, status: passed ? "PASSED" : "FAILED", assertions: redactSensitive(assertions), ...(obligationError ? { obligationError } : {}), ...(semanticError ? { semanticError } : {}), evidence: `${DIRECTORY}/attempts/${attempt}/${check.id.replace(/[^a-zA-Z0-9_-]/g, "_")}.json` });
    }
    const after = targetRevision(root), sourceAfter = sourceRevision(state);
    const latest = loadTask(root).state;
    if (latest.verification?.attempt !== attempt || migrationContract(root, latest) !== contract) throw new Error("Migration contract changed during verification; retained task was preserved. Review and rerun.");
    // Check outputs belong under an ignored directory so they cannot change the candidate.
    const missingObligations = requirements.filter(row => !proved.has(JSON.stringify([row.id, row.case]))).map(({ id, case: testCase }) => ({ id, case: testCase }));
    const semantics = semanticPlan ? compareSemanticObservations(semanticPlan, state.semanticBaseline, semanticRows) : null;
    state.verification = { status: !missingObligations.length && (!state.semanticRequired || ["PASSED", "NOT_APPLICABLE"].includes(semantics?.status)) && checks.every(check => check.status === "PASSED") && after === candidate && source === sourceAfter && contract === migrationContract(root, state) ? "PASSED" : "FAILED", source, candidate, contract, attempt, checks, missingObligations, ...(semantics ? { semantics } : {}),
      sourceStable: source === sourceAfter, targetStable: after === candidate, checkedAt: new Date().toISOString(), claim: "Executed local checks; not an independent review or proof of arbitrary Mendix compatibility." };
    saveTask(root, state); return migrationStatus(root);
  });
}
