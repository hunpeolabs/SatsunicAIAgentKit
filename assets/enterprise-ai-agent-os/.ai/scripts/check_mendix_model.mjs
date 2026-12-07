import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
try {
  const state = JSON.parse(fs.readFileSync(".ai-agent-kit/mendix/installation.json", "utf8"));
  if (process.env.AAK_MENDIX_PROJECT && state.project !== process.env.AAK_MENDIX_PROJECT) throw new Error("Configured validator is bound to another Mendix project");
  const { createBridge } = await import(pathToFileURL(path.resolve(".ai-agent-kit/mendix/runtime/bridge.mjs")).href);
  const result = await createBridge(process.cwd())("mendix_validate", {});
  if (typeof result.modelValidation !== "string" || !/^[a-f0-9]{64}$/.test(result.revision ?? "")) throw new Error("Validator did not return model validation evidence");
  if (process.env.AAK_MENDIX_MODEL_REVISION && result.revision !== process.env.AAK_MENDIX_MODEL_REVISION) throw new Error("Model changed before validation");
  console.log(JSON.stringify({ schema_version: 1, status: "PASSED", candidate_hash: process.env.AAK_CANDIDATE_HASH ?? null,
    project: state.project, model_revision: result.revision, role: "model",
    environment: { kind: "model-validator", version: state.identity.version },
    cases: [{ id: "model-consistency", status: "PASSED", assertions: 1 }], behaviorTest: "NOT_RUN" }));
} catch (error) {
  console.error(`Mendix model validation unavailable or failed: ${error.message}. Ask your agent to finish the Mendix integration setup; model consistency does not replace behavior tests.`);
  process.exitCode = 1;
}
