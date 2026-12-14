import { inside, hash } from "./project.mjs";
import { requireSuccess } from "./tools.mjs";
const types = new Set(["module", "entity", "microflow", "nanoflow", "page", "constant", "enumeration", "snippet", "javaaction", "javascriptaction", "workflow", "modulerole", "userrole", "navigation"]);
function model(item) {
  if (!item || !types.has(item.type) || !/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(item.name ?? "")) throw new Error("Invalid postcondition model identifier or type.");
}
export function validateContract(root, contract) {
  if (contract === undefined) return;
  if (!contract || !Array.isArray(contract.allowedPaths) || !contract.allowedPaths.length || contract.allowedPaths.length > 100 || !Array.isArray(contract.postconditions) || !contract.postconditions.length || contract.postconditions.length > 20 || (contract.preserve && (!Array.isArray(contract.preserve) || contract.preserve.length > 20))) throw new Error("Intent contract needs bounded exact allowedPaths and postconditions.");
  for (const rel of contract.allowedPaths) {
    inside(root, rel);
    if (/[\\*?\[\]]/.test(rel) || rel.split("/").some(part => ["", ".", ".."].includes(part))) throw new Error("Intent scope requires exact normalized file paths, not globs.");
  }
  for (const item of contract.postconditions) {
    model(item);
    if (![item.contains, item.excludes].some(list => Array.isArray(list) && list.length)) throw new Error("A postcondition needs at least one contains or excludes assertion.");
    for (const list of [item.contains, item.excludes]) if (list !== undefined && (!Array.isArray(list) || list.length > 100 || list.some(text => typeof text !== "string" || !text.trim() || text.length > 4096))) throw new Error("Invalid bounded postcondition text.");
  }
  for (const item of contract.preserve ?? []) model(item);
}
export async function describeIntent(state, project, item, execute, signal) {
  const result = await execute(state.mxcli.path, ["-q", "-p", project, "describe", item.type, item.name], { timeout: 120000, signal });
  return requireSuccess(result, `Intent inspection failed for ${item.name}`);
}
export async function capturePreservation(state, project, contract, execute, signal) {
  const snapshots = [];
  for (const item of contract?.preserve ?? []) snapshots.push({ ...item, hash: hash(await describeIntent(state, project, item, execute, signal)) });
  return snapshots;
}
export async function verifyIntent(state, project, contract, snapshots, before, after, execute, signal) {
  if (!contract) return { status: "NOT_REQUESTED", behaviorTest: "NOT_RUN", next: "Provide an intent contract to verify exact file scope and model text postconditions." };
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(rel => before.get(rel) !== after.get(rel));
  const unexpected = changed.filter(rel => !contract.allowedPaths.includes(rel));
  if (unexpected.length) throw new Error(`Candidate changed files outside intent scope: ${unexpected.join(", ")}`);
  const checked = [];
  for (const item of contract.postconditions) {
    const text = await describeIntent(state, project, item, execute, signal);
    if ((item.contains ?? []).some(value => !text.includes(value)) || (item.excludes ?? []).some(value => text.includes(value))) throw new Error(`Candidate postcondition failed: ${item.type} ${item.name}`);
    checked.push({ type: item.type, name: item.name, status: "PASSED", descriptionHash: hash(text) });
  }
  for (const item of snapshots) if (hash(await describeIntent(state, project, item, execute, signal)) !== item.hash) throw new Error(`Candidate failed preservation check: ${item.type} ${item.name}`);
  return { status: "PASSED", fileScope: "EXACT", changed, postconditions: checked, preservedDescriptions: snapshots.length,
    limitations: ["Text assertions cover MDL-visible properties only; they do not certify every property inside an allowed model file.", "Model assertions are not runtime behavior tests."], behaviorTest: "NOT_RUN" };
}
