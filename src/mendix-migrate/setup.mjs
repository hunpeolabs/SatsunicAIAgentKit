import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { selectedSkillRoots } from "../adapters.mjs";
import { readState, inside, hash } from "../mendix/project.mjs";
import { verifyRuntimeBundle } from "../mendix/runtime-bundle.mjs";
import { DIRECTORY, writeJson, readJson, canonical, withLock } from "./state.mjs";

export const MIGRATION_SKILL = "mendix-migrate";
export const MIGRATION_RESOURCES = ["SKILL.md", "references/rebuild.md", "references/analysis.md", "references/semantics.md", "references/verification.md"];
const ASSET_ROOT = ["../../assets/mendix-migrate", "../../../assets/mendix-migrate"].map(rel => path.resolve(path.dirname(fileURLToPath(import.meta.url)), rel)).find(dir => fs.existsSync(dir));
export function migrationGuidance(rel) { return /(?:^|\/)mendix-migrate\//.test(rel) || rel === ".ai/rules/mendix-migrate.md"; }
export function planMigrationSetup(options) {
  return { capability: "mendix-migrate", status: "PLANNED", source: path.resolve(options.target), reader: "SHARED_MENDIX_READER", targetStack: "SELECT_IN_CHAT", applicationChanges: false };
}
function replace(root, rel, value) {
  const file = inside(root, rel); fs.mkdirSync(path.dirname(file), { recursive: true });
  const stage = inside(root, `${DIRECTORY}/stage-${crypto.randomUUID()}`);
  try { fs.writeFileSync(stage, value, { flag: "wx", mode: 0o600 }); fs.renameSync(stage, file); }
  finally { fs.rmSync(stage, { force: true }); }
}
export async function setupMigration(options, deps = {}) {
  if (options.dryRun) return planMigrationSetup(options);
  const root = canonical(options.target), reader = readState(root);
  if (!reader?.readReady) throw new Error("Set up the shared Mendix reader before the migration capability.");
  verifyRuntimeBundle(root, reader.runtimeBundle);
  return withLock(root, () => {
    const stateFile = `${DIRECTORY}/installation.json`;
    const files = new Map(), adapters = options.adapters ?? reader.adapters;
    for (const dir of [".ai/skills-src", ...selectedSkillRoots(adapters)]) for (const rel of MIGRATION_RESOURCES) files.set(`${dir}/${MIGRATION_SKILL}/${rel}`, fs.readFileSync(path.join(ASSET_ROOT, MIGRATION_SKILL, rel), "utf8"));
    files.set(".ai/rules/mendix-migrate.md", fs.readFileSync(path.join(ASSET_ROOT, "mendix-migrate.md"), "utf8"));
    const runtime = `../mendix/runtimes/${reader.runtimeBundle.id}/src/mendix-migrate/cli.mjs`;
    files.set(`${DIRECTORY}/cli.mjs`, `#!/usr/bin/env node\nimport { runMigrationCli } from ${JSON.stringify(runtime)};\ntry { process.exitCode = await runMigrationCli(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }\n`);
    const paths = [...files.keys()], journalFile = `${DIRECTORY}/setup-journal.json`;
    if (fs.existsSync(inside(root, journalFile))) {
      const journal = readJson(root, journalFile);
      if (journal.schema !== 1 || !Array.isArray(journal.files) || journal.files.length > 32) throw new Error("Invalid migration setup recovery journal.");
      const allowed = new Set([...paths, stateFile]), seen = new Set();
      for (const item of journal.files) {
        if (!allowed.has(item.path) || seen.has(item.path) || (item.before !== null && typeof item.before !== "string") || typeof item.after !== "string") throw new Error("Unsupported migration recovery entry.");
        seen.add(item.path);
        const file = inside(root, item.path), actual = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
        if (actual !== item.before && actual !== item.after) throw new Error(`Migration setup recovery preserved concurrent edit: ${item.path}`);
      }
      for (const item of [...journal.files].reverse()) {
        const file = inside(root, item.path);
        if (item.before === null) fs.rmSync(file, { force: true });
        else replace(root, item.path, item.before);
      }
      fs.rmSync(inside(root, journalFile));
    }
    const previous = fs.existsSync(inside(root, stateFile)) ? readJson(root, stateFile) : null;
    if (previous && (previous.schema !== 1 || previous.enabled !== true)) throw new Error("Unsupported migration installation metadata.");
    const baselines = {};
    for (const [rel, after] of files) {
      const file = inside(root, rel), before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
      if (before !== null && before !== after && hash(before) !== previous?.baselines?.[rel]) throw new Error(`Migration setup preserved customized file: ${rel}`);
      baselines[rel] = hash(after);
    }
    const installation = { schema: 1, enabled: true, adapters, readerProject: reader.project, baselines };
    files.set(stateFile, JSON.stringify(installation, null, 2) + "\n");
    const entries = [...files].map(([rel, after]) => { const file = inside(root, rel); return { path: rel, before: fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null, after }; }).filter(item => item.before !== item.after);
    writeJson(root, journalFile, { schema: 1, files: entries });
    try {
      for (const item of entries) {
        const file = inside(root, item.path); fs.mkdirSync(path.dirname(file), { recursive: true });
        if ((fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null) !== item.before) throw new Error(`Concurrent migration setup edit: ${item.path}`);
        replace(root, item.path, item.after);
      }
      fs.rmSync(inside(root, journalFile));
    } catch (error) {
      // The next setup validates the journal and preserves concurrent changes.
      throw new Error(`Migration setup interrupted: ${error.message}. Retry setup to recover.`);
    }
    (deps.io ?? console).log("Mendix migration configured. Ask in this chat to rebuild the app with your chosen frontend, backend and database. No source model was changed.");
    return installation;
  });
}
