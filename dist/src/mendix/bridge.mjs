import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readState, inside, parseStatus, projectFiles, revision, hash } from "./project.mjs";
import { runTool, requireSuccess, TOOLCHAIN, isWriteQualified } from "./tools.mjs";
import { previewChange, applyChange, recoverChange } from "./changes.mjs";

import { createReadCache, pageRows, textWindow, coverage, relatedNames, taskGuidance } from "./read-context.mjs";
import { doctor, diagnose } from "./diagnostics.mjs";

const object = properties => ({ type: "object", properties, additionalProperties: false });
const string = { type: "string" };
const range = { offset: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 100 } };
const window = { offset: { type: "integer", minimum: 0, maximum: 2097152 }, maxChars: { type: "integer", minimum: 256, maximum: 64000 }, revision: string, ifResultRef: string };
const modelType = { enum: ["module", "entity", "microflow", "nanoflow", "page", "constant", "enumeration", "snippet", "javaaction", "javascriptaction", "workflow", "modulerole", "userrole", "navigation"] };
const strings = { type: "array", items: string, minItems: 1, maxItems: 100 };
const assertion = { ...object({ type: modelType, name: string, contains: strings, excludes: strings }), required: ["type", "name"] };
const contract = { ...object({ allowedPaths: strings, postconditions: { type: "array", items: assertion, minItems: 1, maxItems: 20 }, preserve: { type: "array", items: { ...object({ type: modelType, name: string }), required: ["type", "name"] }, maxItems: 20 } }), required: ["allowedPaths", "postconditions"] };
const context = { ...object({ adapter: { enum: ["codex", "claude"] }, sessionId: string, taskId: string }), required: ["adapter", "sessionId", "taskId"] };
export const TOOLS = [
  { name: "mendix_context", description: "Read a revision-bound task context: target, impact, related models, focused guidance and explicit coverage gaps.", inputSchema: { ...object({ name: string, type: modelType, maxChars: { type: "integer", minimum: 2000, maximum: 32000 }, maxRelated: { type: "integer", minimum: 0, maximum: 6 }, revision: string }), required: ["name", "type"] } },
  { name: "mendix_read_result", description: "Read the next portion of a previously returned read result. References expire on revision changes or eviction.", inputSchema: { ...object({ resultRef: string, ...window }), required: ["resultRef", "revision"] } },
  { name: "mendix_doctor", description: "Diagnose local prerequisites without downloads or runtime startup. Optional loopback Studio Pro capability probe does not enable live writes.", inputSchema: object({ endpoint: string, checkModel: { type: "boolean" } }) },
  { name: "mendix_status", description: "Read the bound Mendix project version, revision and available capabilities.", inputSchema: object({}) },
  { name: "mendix_list", description: "List a bounded set of model elements, optionally scoped to one module.", inputSchema: { ...object({ type: { enum: ["modules", "entities", "microflows", "nanoflows", "pages", "constants", "enumerations"] }, module: string, ...range, fields: strings, revision: string }), required: ["type"] } },
  { name: "mendix_search", description: "Search model text with bounded results, never execute MDL.", inputSchema: { ...object({ query: string, ...range, fields: strings, revision: string }), required: ["query"] } },
  { name: "mendix_describe", description: "Read one model element as MDL.", inputSchema: { ...object({ name: string, type: modelType, ...window }), required: ["name", "type"] } },
  { name: "mendix_impact", description: "Inspect references and impact for one model element.", inputSchema: { ...object({ name: string, ...window }), required: ["name"] } },
  { name: "mendix_validate", description: "Run the already-installed matching model validator without downloading tools.", inputSchema: object({}) },
  { name: "mendix_preview", description: "Check an MDL change on a copy and produce a revision-bound preview. Requires qualified writes and current task/session.", inputSchema: { ...object({ script: string, context, contract }), required: ["script", "context"] } },
  { name: "mendix_recover", description: "Recover an interrupted file transaction while preserving concurrent edits.", inputSchema: { ...object({ receipt: string, context }), required: ["receipt", "context"] } },
  { name: "mendix_apply", description: "Apply a validated preview under exclusive writer and revision checks. Does not certify the task's behavior.", inputSchema: { ...object({ receipt: string, context }), required: ["receipt", "context"] } }
].map(tool => ({ ...tool, annotations: { readOnlyHint: !["mendix_preview", "mendix_apply", "mendix_recover"].includes(tool.name), destructiveHint: ["mendix_apply", "mendix_recover"].includes(tool.name), openWorldHint: false } }));
function validate(schema, value) {
  if (schema.enum && !schema.enum.includes(value)) throw new Error("Unsupported Mendix operation value.");
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Tool arguments must be an object.");
    for (const key of Object.keys(value)) { if (!Object.hasOwn(schema.properties, key)) throw new Error(`Unknown tool argument: ${key}`); validate(schema.properties[key], value[key]); }
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) throw new Error(`Missing tool argument: ${key}`);
  }
  if (schema.type === "array") {
    if (!Array.isArray(value) || value.length < (schema.minItems ?? 0) || value.length > schema.maxItems) throw new Error("Invalid tool argument array length.");
    for (const item of value) validate(schema.items, item);
  }
  if (schema.type === "boolean" && typeof value !== "boolean") throw new Error("Expected a boolean.");
  if (schema.type === "string" && (typeof value !== "string" || value.includes("\0"))) throw new Error("Expected a string without NUL characters.");
  if (schema.type === "integer" && (!Number.isInteger(value) || value < schema.minimum || value > (schema.maximum ?? 100000))) throw new Error("Invalid tool result range.");
}
function identifier(value) { if (!/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(value ?? "")) throw new Error("Use a qualified Mendix identifier, not a command or path."); return value; }
export function createBridge(root, deps = {}) {
  root = fs.realpathSync(root);
  const execute = deps.execute ?? runTool;
  let verifiedExecutable; const cache = createReadCache();
  return async (name, args = {}, signal) => {
    const tool = TOOLS.find(tool => tool.name === name); if (!tool) throw new Error("Unknown Mendix tool."); validate(tool.inputSchema, args);
    const state = readState(root); if (!state?.readReady) throw new Error("Mendix is not installed in this project. Run the kit installer with --mendix.");
    if (state.readerOnly && ["mendix_preview", "mendix_apply", "mendix_recover"].includes(name)) throw new Error("This migration-only source reader cannot mutate the Mendix model. Enable development separately with --mendix if requested.");
    const project = inside(root, state.project), before = revision(projectFiles(root, state.project));
    const stat = fs.statSync(state.mxcli.path);
    const executableKey = `${state.mxcli.path}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${state.mxcli.sha256}`;
    if (executableKey !== verifiedExecutable) {
      if (deps.verifyTool) deps.verifyTool(state.mxcli);
      else if (fs.lstatSync(state.mxcli.path).isSymbolicLink() || hash(fs.readFileSync(state.mxcli.path)) !== state.mxcli.sha256 || !Object.values(TOOLCHAIN.assets).some(asset => asset.sha256 === state.mxcli.sha256)) throw new Error("The bound mxcli executable changed; rerun setup with --mendix.");
      verifiedExecutable = executableKey;
    }
    if (signal?.aborted) throw new Error("Mendix operation cancelled.");
    if (args.revision && args.revision !== before) throw new Error("Model revision changed; restart the read against the current revision.");
    cache.reset(`${before}:${hash(JSON.stringify(state))}:${executableKey}`);
    let cacheHits = 0, subprocesses = 0;
    const read = async values => {
      const key = JSON.stringify(values), hit = cache.get(key);
      if (hit) { cacheHits++; return hit; }
      subprocesses++;
      const output = await execute(state.mxcli.path, ["-q", "-p", project, ...values], { cwd: path.dirname(project), signal, timeout: 120000 });
      const text = requireSuccess(output, "Mendix operation failed");
      const warnings = output.stderr ?? "";
      const warningRef = warnings.length > 2000 ? cache.put(`${key}:stderr`, { text: warnings, warnings: "" }).ref : undefined;
      return cache.put(key, { text, warnings: warnings.slice(0, 2000), ...(warningRef ? { warningsRef: warningRef, warningsTruncated: true } : {}), command: values });
    };
    const call = async values => (await read(values)).text;
    const identity = parseStatus(await call(["-c", "STATUS"]), project);
    if (identity.version !== state.identity.version || identity.format !== state.identity.format) throw new Error("Project version/format changed. Refresh the integration with --mendix before continuing.");
    if (name === "mendix_preview") { cache.reset(null); return previewChange(root, state, args, { ...deps, execute, signal }); }
    if (name === "mendix_apply") { cache.reset(null); return applyChange(root, state, args, { ...deps, execute, signal }); }
    if (name === "mendix_recover") { cache.reset(null); return recoverChange(root, state, args, { ...deps, signal }); }
    let result;
    if (name === "mendix_status") result = { project: state.project, ...identity, revision: before, backend: state.backend, repository: state.repository, governance: state.governance, readReady: true, writeReady: state.writeReady === true && state.validator?.writeReady === true && isWriteQualified(state), validator: state.validator.status, hostActivation: "MCP_REQUEST_OBSERVED" };
    else if (name === "mendix_list") {
      const values = ["show", args.type, "--json"]; if (args.module) values.push(identifier(args.module));
      const item = await read(values);
      result = { ...pageRows(JSON.parse(item.text), args), resultRef: item.ref, warnings: item.warnings, ...(item.warningsRef ? { warningsRef: item.warningsRef } : {}) };
    } else if (name === "mendix_search") {
      if (!args.query.trim() || args.query.length > 512 || /[\r\n]/.test(args.query)) throw new Error("Supply a search query of 1-512 characters.");
      const item = await read(["search", "--json", "--", args.query]), page = pageRows(JSON.parse(item.text), args);
      const { items, ...pagination } = page; result = { matches: items, ...pagination, resultRef: item.ref, warnings: item.warnings, ...(item.warningsRef ? { warningsRef: item.warningsRef } : {}), coverage };
    } else if (["mendix_describe", "mendix_impact"].includes(name)) {
      const item = await read(name === "mendix_describe" ? ["describe", args.type, identifier(args.name)] : ["impact", identifier(args.name)]);
      if (args.ifResultRef === item.ref) result = { unchanged: true, resultRef: item.ref, coverage };
      else {
      const view = textWindow(item, { ...args, maxChars: args.maxChars ?? Math.max(256, item.text.length) });
      const { text, ...details } = view; result = { [name === "mendix_describe" ? "mdl" : "impact"]: text, ...details, coverage };
      }
    } else if (name === "mendix_read_result") result = textWindow(cache.ref(args.resultRef), args);
    else if (name === "mendix_doctor") result = await doctor(state, project, { execute: (...values) => { subprocesses++; return execute(...values); }, signal, ...args });
    else if (name === "mendix_context") {
      const target = identifier(args.name), budget = args.maxChars ?? 10000, maxRelated = args.maxRelated ?? 3;
      const primary = await read(["describe", args.type, target]);
      const sources = [{ kind: "target", name: target, type: args.type, item: primary }], omissions = [];
      try { sources.push({ kind: "impact", name: target, item: await read(["impact", target]) }); }
      catch (error) { if (signal?.aborted) throw error; omissions.push({ kind: "impact", diagnostic: error.message, ...diagnose(error) }); }
      // References inferred from MDL are candidates, never an exhaustive graph.
      const candidates = relatedNames(primary.text, target), chosen = candidates.slice(0, maxRelated);
      for (const candidate of chosen) {
        try { sources.push({ kind: "related", name: candidate, item: await read(["describe", candidate]) }); }
        catch (error) { if (signal?.aborted) throw error; omissions.push({ name: candidate, diagnostic: error.message, ...diagnose(error) }); }
      }
      if (candidates.length > chosen.length) omissions.push({ kind: "related", names: candidates.slice(chosen.length, chosen.length + 30), total: candidates.length - chosen.length, fullSourceRef: primary.ref, next: "Describe relevant names explicitly; these candidates were not fetched." });
      let remaining = budget;
      const documents = sources.map((source, index) => {
        const allowance = Math.min(remaining, index === 0 ? Math.floor(budget * 0.6) : Math.floor(remaining / (sources.length - index)));
        const view = textWindow(source.item, { maxChars: allowance }); remaining -= view.text.length;
        return { kind: source.kind, name: source.name, type: source.type, ...view };
      });
      result = { target, version: identity.version, documents, omissions, coverage,
        guidance: taskGuidance(args.type, identity.version), contentBudgetChars: budget,
        verification: { model: "NOT_RUN", behavior: "NOT_RUN", accessRules: "INSPECT_TARGET_AND_RELATED_MODELS", projectConventions: "USE_EXISTING_HOST_GUIDANCE" } };
    } else if (name === "mendix_validate") {
      if (state.validator.status === "UNAVAILABLE") throw new Error("Matching validator is unavailable. Rerun setup after installing the matching Studio Pro, or use a qualified Linux environment.");
      // Validation depends on the environment as well as model bytes; never cache it.
      subprocesses++;
      const output = await execute(state.mxcli.path, ["-q", "-p", project, "docker", "check"], { cwd: path.dirname(project), signal, timeout: 180000 });
      result = { modelValidation: requireSuccess(output, "Model validation failed"), warnings: output.stderr ?? "", behaviorTest: "NOT_RUN" };
    }
    if (revision(projectFiles(root, state.project)) !== before) throw new Error("The model changed during the read; repeat the query against a stable project.");
    if (signal?.aborted) throw new Error("Mendix operation cancelled.");
    return { ...result, revision: before, metrics: { cacheHits, subprocesses }, source: "saved-model" };
  };
}
export function serveBridge(root, { input = process.stdin, output = process.stdout, ...deps } = {}) {
  const call = createBridge(root, deps), pending = new Map(), ids = new Set(); let buffer = "", initialized = false, queue = Promise.resolve(), queued = 0, closed = false;
  const send = value => output.write(JSON.stringify(value) + "\n");
  const processMessage = async request => {
    if (!request || typeof request !== "object" || Array.isArray(request)) { send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } }); return; }
    const id = request.id;
    if (request.jsonrpc !== "2.0" || typeof request.method !== "string") { if (id !== undefined) send({ jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid request" } }); return; }
    if (request.method === "notifications/cancelled") { pending.get(request.params?.requestId)?.abort(); return; }
    if (id === undefined) return;
    try {
      let result;
      if (request.method === "initialize") { initialized = true; result = { protocolVersion: ["2024-11-05", "2025-03-26", "2025-06-18"].includes(request.params?.protocolVersion) ? request.params.protocolVersion : "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "ai-agent-kit-mendix", version: "1.0.0" } }; }
      else if (!initialized) throw new Error("Initialize the Mendix MCP server first.");
      else if (request.method === "ping") result = {};
      else if (request.method === "tools/list") result = { tools: TOOLS };
      else if (request.method === "tools/call") {
        const abort = pending.get(id) ?? new AbortController();
        if (closed || abort.signal.aborted) throw new Error("Mendix operation cancelled.");
        try { result = { content: [{ type: "text", text: JSON.stringify(await call(request.params?.name, request.params?.arguments ?? {}, abort.signal)) }] }; }
        catch (error) { result = { isError: true, content: [{ type: "text", text: JSON.stringify({ message: error.message, ...diagnose(error) }) }] }; }
        finally { pending.delete(id); }
      } else { send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } }); return; }
      send({ jsonrpc: "2.0", id, result });
    } catch (error) { send({ jsonrpc: "2.0", id, error: { code: -32602, message: error.message } }); }
  };
  input.setEncoding("utf8");
  input.on("data", chunk => {
    buffer += chunk;
    if (Buffer.byteLength(buffer) > 256 * 1024) { input.destroy(new Error("MCP input limit exceeded")); return; }
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1); if (!line.trim()) continue;
      let request; try { request = JSON.parse(line); } catch { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON" } }); continue; }
      if (request?.method === "notifications/cancelled") { pending.get(request.params?.requestId)?.abort(); continue; }
      if (closed) return;
      const id = request?.id;
      if (queued >= 32 || (id !== undefined && ids.has(id))) { send({ jsonrpc: "2.0", id: id ?? null, error: { code: -32600, message: "MCP queue is full or request ID is already pending" } }); continue; }
      queued++; if (id !== undefined) ids.add(id);
      if (request?.method === "tools/call") pending.set(id, new AbortController());
      queue = queue.then(() => { if (!closed) return processMessage(request); }).catch(error => send({ jsonrpc: "2.0", id: id ?? null, error: { code: -32603, message: error.message } })).finally(() => { queued--; ids.delete(id); pending.delete(id); });
    }
  });
  const close = () => { closed = true; for (const abort of pending.values()) abort.abort(); };
  input.on("close", close);
  input.on("error", close);
}
const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  try {
    if (process.argv[2] === "--probe") { const call = createBridge(root); const status = await call("mendix_status"); await call("mendix_list", { type: "modules", limit: 1 }); console.log(JSON.stringify({ status: "PASSED", project: status.project })); }
    else serveBridge(root);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
