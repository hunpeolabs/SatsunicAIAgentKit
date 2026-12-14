import fs from "node:fs";
import path from "node:path";
import { startMigration, linkMigration, inspectMigration, inspectAnalysis, recordMigration, refreshMigration, verifyMigration } from "./workflow.mjs";
import { migrationStatus, canonical, readJson } from "./state.mjs";

export async function runMigrationCli(argv, io = console, deps = {}) {
  const [action, ...args] = argv, options = {};
  for (let index = 0; index < args.length; index++) {
    const key = args[index];
    if (!["--source", "--target", "--file"].includes(key) || !args[index + 1] || args[index + 1].startsWith("--")) throw new Error("migrate accepts --source, --target and --file.");
    if (options[key.slice(2)]) throw new Error(`Duplicate migrate option: ${key}`);
    options[key.slice(2)] = args[++index];
  }
  if (!["start", "link", "status", "resume", "gate", "inspect", "analyze", "view", "specification", "semantics", "baseline", "design", "checkpoint", "refresh", "verify"].includes(action)) throw new Error("Use migrate start|link|status|resume|gate|inspect|analyze|view|specification|semantics|baseline|design|checkpoint|refresh|verify.");
  const target = canonical(options.target ?? process.cwd());
  let input;
  if (!["status", "resume", "gate"].includes(action)) {
    if (!options.file) throw new Error("This migrate action requires --file with structured JSON input.");
    const file = path.resolve(options.file), root = fs.realpathSync(path.dirname(file));
    input = readJson(root, path.basename(file));
  }
  let result;
  if (action === "start") result = await startMigration({ source: options.source ?? process.cwd(), target, stack: input.stack, request: input.request });
  else if (action === "link") result = await linkMigration(target, input);
  else if (["status", "resume", "gate"].includes(action)) result = migrationStatus(target);
  else if (action === "inspect") result = await inspectMigration(target, input, deps);
  else if (action === "view") result = inspectAnalysis(target, input);
  else if (action === "refresh") result = await refreshMigration(target, input);
  else if (action === "verify") result = await verifyMigration(target, input, deps);
  else result = await recordMigration(target, action, input);
  io.log(JSON.stringify(result, null, 2));
  return ["verify", "gate"].includes(action) && result.status !== "PASSED" ? 1 : 0;
}
