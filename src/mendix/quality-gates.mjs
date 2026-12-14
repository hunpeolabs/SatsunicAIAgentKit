import fs from "node:fs";
import path from "node:path";
import { discoverProject, inside, projectFiles, readState, revision } from "./project.mjs";

export const MENDIX_QUALITY_ROLES = ["model", "behavior", "security", "ui", "data", "integration"];
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const authored = /^(?:mprcontents|javasource|javascriptsource|mdlsource|mlsource|modules|widgets|theme|themesource|userlib|vendorlib|resources)(?:\/|$)|^project-settings\.json$/;
function projectPath(value) {
  if (typeof value !== "string" || !/\.mpr$/i.test(value) || value.length > 1024 || value.includes("\\") || value.includes("\0") || value.startsWith("/") || /^[A-Za-z]:/.test(value) || value.split("/").some(part => !part || part === "." || part === "..")) throw new Error("Mendix quality project must be a normalized repository-relative .mpr path.");
  return value;
}
export function validateMendixCheck(check) {
  if (check.parser !== "mendix" && check.mendix_contract == null) return;
  const contract = check.mendix_contract;
  if (check.parser !== "mendix" || !contract || typeof contract !== "object") throw new Error("Mendix checks require parser:mendix and mendix_contract.");
  projectPath(contract.project);
  if (!MENDIX_QUALITY_ROLES.includes(contract.role)) throw new Error("Unknown Mendix quality role.");
  if (!check.required || check.triggers || check.tier && check.tier !== "handoff" && !(check.tier === "fast" && contract.role === "model")) throw new Error("Mendix quality checks must be required, unconditional handoff checks; only model validation may use fast.");
  if (contract.role === "model" ? check.kind !== "static" : !["test", "security"].includes(check.kind)) throw new Error("Mendix model checks are static; behavioral checks must be test or security checks.");
  if (!Array.isArray(contract.scenarios) || !contract.scenarios.length || contract.scenarios.length > 100 || contract.scenarios.some(id => !idPattern.test(id)) || new Set(contract.scenarios).size !== contract.scenarios.length) throw new Error("Mendix checks need explicit unique scenario IDs (1-100).");
  if (contract.role === "model" && JSON.stringify(contract.scenarios) !== '["model-consistency"]') throw new Error("Mendix model validation requires the model-consistency scenario.");
}
function configuredProjects(policy) {
  return [...new Set((policy?.checks ?? []).filter(check => check.mendix_contract).map(check => projectPath(check.mendix_contract.project)))];
}
export function mendixQualityInput(root, policy) {
  const state = readState(root);
  const projects = [...new Set([...configuredProjects(policy), ...(state ? [projectPath(state.project)] : [])])].sort();
  return projects.map(project => ({ project, revision: revision(projectFiles(root, project)) }));
}
export function mendixCheckEnvironment(root, check, candidateHash) {
  const contract = check.mendix_contract;
  if (!contract) return {};
  return { AAK_CANDIDATE_HASH: candidateHash, AAK_MENDIX_PROJECT: contract.project,
    AAK_MENDIX_MODEL_REVISION: revision(projectFiles(root, contract.project)), AAK_MENDIX_ROLE: contract.role };
}
function belongs(file, project) {
  if (file === project) return true;
  const parent = path.posix.dirname(project), prefix = parent === "." ? "" : `${parent}/`;
  return file.startsWith(prefix) && authored.test(file.slice(prefix.length));
}
export function assessMendixQuality(root, policy, impact) {
  const state = readState(root), configured = configuredProjects(policy);
  const known = [...new Set([...configured, ...(state ? [state.project] : [])])];
  const changed = impact.changed_paths ?? [];
  const projects = new Set(changed.filter(file => /\.mpr$/i.test(file)).map(projectPath));
  // A legacy project can have authored-code changes before the integration or
  // role contracts exist. Locate only sibling .mpr files, not an entire repo scan.
  const parents = new Set();
  for (const file of changed) {
    const parts = file.split("/");
    for (let i = 0; i < parts.length; i++) if (authored.test(parts.slice(i).join("/"))) parents.add(parts.slice(0, i).join("/"));
  }
  for (const parent of parents) {
    const directory = parent ? inside(root, parent) : root;
    if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) continue;
    const entries = fs.readdirSync(directory);
    if (entries.length > 25000) throw new Error("Mendix quality binding exceeds its inspection budget.");
    for (const name of entries) if (/\.mpr$/i.test(name)) projects.add(parent ? `${parent}/${name}` : name);
  }
  for (const project of known) {
    if (impact.unknown || changed.some(file => belongs(file, project))) projects.add(project);
    // Bound model files can be ignored by Git. They still participate in the gate.
    if (state?.project === project && state.modelRevision && state.modelRevision !== revision(projectFiles(root, project))) projects.add(project);
  }
  if (!projects.size && changed.some(file => /\.mxunit$/i.test(file) || /(^|\/)mprcontents\//.test(file))) projects.add(discoverProject(root));
  const blockers = [], requirements = [];
  for (const project of [...projects].sort()) {
    if (!fs.existsSync(inside(root, project))) blockers.push(`Mendix project is unavailable: ${project}. Resolve the binding before completion.`);
    for (const role of ["model", "behavior"]) {
      const checks = policy.checks.filter(check => check.required && check.parser === "mendix" && check.mendix_contract?.project === project && check.mendix_contract.role === role);
      requirements.push({ project, role, check_ids: checks.map(check => check.id) });
      if (!checks.length) blockers.push(`Mendix ${role} check missing for ${project}. Configure and pin a real parser:mendix check; an exit code alone cannot complete a model change.`);
    }
  }
  return { status: projects.size ? "ENFORCED" : "NOT_APPLICABLE", projects: [...projects].sort(), requirements, blockers,
    coverage: "Model consistency and explicit behavioral scenarios; add pinned security/UI/data/integration scenarios for applicable requirements. Binary model diff alone cannot infer complete semantic coverage." };
}
export function evaluateMendixResult(root, check, value, candidateHash) {
  const contract = check.mendix_contract;
  if (value?.schema_version !== 1 || !["PASSED", "FAILED", "SKIPPED", "UNAVAILABLE", "TOOL_ERROR"].includes(value.status)) throw new Error("Mendix evidence needs schema_version:1 and an explicit status.");
  if (value.candidate_hash !== candidateHash || value.project !== contract.project || value.role !== contract.role || value.model_revision !== revision(projectFiles(root, contract.project))) throw new Error("Mendix evidence does not match the candidate, model revision, project or quality role.");
  if (["SKIPPED", "UNAVAILABLE", "TOOL_ERROR"].includes(value.status)) return { status: value.status, reason: "Mendix check did not pass.", mendix: { project: value.project, role: value.role, model_revision: value.model_revision } };
  const allowedKinds = contract.role === "model" ? ["model-validator"] : contract.role === "ui" ? ["browser", "native-ui"] : ["mendix-runtime", "browser", "native-ui"];
  if (!allowedKinds.includes(value.environment?.kind) || typeof value.environment.version !== "string" || !value.environment.version.trim() || value.environment.version.length > 128) throw new Error("Mendix evidence needs a matching validator/runtime/UI environment and version.");
  if (!Array.isArray(value.cases) || !value.cases.length || value.cases.length > 2000) throw new Error("No bounded Mendix cases executed.");
  const cases = new Map();
  for (const item of value.cases) {
    if (!idPattern.test(item.id) || cases.has(item.id) || !["PASSED", "FAILED", "SKIPPED"].includes(item.status) || !Number.isSafeInteger(item.assertions) || item.assertions < 0 || item.assertions > 1000000) throw new Error("Malformed or duplicate Mendix case evidence.");
    cases.set(item.id, { id: item.id, status: item.status, assertions: item.assertions });
  }
  const missing = contract.scenarios.filter(id => !cases.has(id) || cases.get(id).status !== "PASSED" || cases.get(id).assertions < 1);
  const failed = [...cases.values()].some(item => item.status === "FAILED");
  return { status: value.status === "FAILED" || missing.length || failed ? "FAILED" : "PASSED", reason: missing.length ? `Required Mendix scenarios did not execute and pass: ${missing.join(", ")}` : failed ? "A Mendix scenario failed." : null,
    mendix: { project: value.project, role: value.role, model_revision: value.model_revision, environment: { kind: value.environment.kind, version: value.environment.version }, cases: [...cases.values()] } };
}
