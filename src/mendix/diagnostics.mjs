import { runTool, isWriteQualified } from "./tools.mjs";

export function diagnose(error) {
  const message = error.message ?? String(error);
  const rules = [
    [/cancelled/i, "CANCELLED", "Resume with a fresh read; inspect any transaction receipt before retrying writes."],
    [/recovery|writer lock/i, "RECOVERY_REQUIRED", "Use mendix_recover with the original receipt and task/session."],
    [/expired|stale|changed|concurrent/i, "STALE_STATE", "Read the current revision and create a new preview. Preserve concurrent edits."],
    [/qualification|writes are unavailable/i, "WRITE_NOT_QUALIFIED", "Continue inspection; qualify the exact platform, model and toolchain before enabling writes."],
    [/Studio Pro|editor/i, "EDITOR_STATE", "Confirm the selected project and close Studio Pro for file edits."],
    [/validator|java|runtime|ENOENT|executable/i, "ENVIRONMENT", "Run mendix_doctor and repair the named prerequisite before changing the model."],
    [/timed out|output limit/i, "RESOURCE_LIMIT", "Narrow the read or inspect the operation state; do not automatically repeat a mutation."],
    [/scope|postcondition|preserv/i, "INTENT_MISMATCH", "Revise the candidate to satisfy the intended scope and postconditions."],
    [/preflight|MDL|CE\d+|validation/i, "MODEL_CHECK", "Inspect the named model error using the installed version's grammar."],
  ];
  const match = rules.find(([pattern]) => pattern.test(message));
  return { code: match?.[1] ?? "OPERATION_FAILED", next: match?.[2] ?? "Inspect the diagnostic and current model before continuing.", automaticRetry: false };
}
export function knownIssues(version) {
  if (version !== "v0.35.0") return [];
  return [
    { issue: 2054, url: "https://github.com/mendixlabs/mxcli/issues/2054", evidence: "UPSTREAM_REPORT", advice: "A describe/exec round trip may clear ReturnVariableName=Variable. Prefer a focused ALTER and verify preservation." },
    { issue: 2055, url: "https://github.com/mendixlabs/mxcli/issues/2055", evidence: "UPSTREAM_REPORT", advice: "Some branch-edge layouts cannot round-trip. Do not rewrite a whole flow to bypass a splice refusal." },
    { issue: 2052, url: "https://github.com/mendixlabs/mxcli/issues/2052", evidence: "UPSTREAM_REPORT", advice: "A generated Playwright browser path may be missing. Test the browser executable before UI verification." }
  ];
}
export function localEndpoint(value) {
  const url = new URL(value);
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.username || url.password || url.pathname !== "/mcp" || url.search || url.hash) throw new Error("Studio Pro endpoint must be an explicit loopback HTTP /mcp URL without credentials.");
  // The pinned backend requires Host localhost; do not scan ports or proxy LANs.
  url.hostname = "localhost"; return url.href;
}
export async function doctor(state, project, { execute = runTool, signal, endpoint, checkModel = false } = {}) {
  const checks = [];
  const validatedEndpoint = endpoint ? localEndpoint(endpoint) : undefined;
  async function probe(name, command, args, timeout = 15000) {
    try {
      const result = await execute(command, args, { timeout, maxBytes: 128 * 1024, signal });
      const item = { name, status: result.code === 0 ? "PASSED" : "FAILED", exitCode: result.code, diagnostic: `${result.stdout ?? ""}${result.stderr ?? ""}` };
      checks.push(item); return item;
    } catch (error) { if (signal?.aborted) throw error; const item = { name, status: "UNAVAILABLE", diagnostic: error.message, ...diagnose(error) }; checks.push(item); return item; }
  }
  await probe("java", "java", ["-version"]);
  if (checkModel) await probe("modelValidator", state.mxcli.path, ["docker", "check", "-p", project], 180000);
  else checks.push({ name: "modelValidator", status: "NOT_RUN", setupStatus: state.validator?.status, next: "Use mendix_validate or doctor checkModel=true for a fresh check." });
  checks.push({ name: "runtimeBehavior", status: "NOT_RUN", next: "Run the project's regression in an isolated test runtime." });
  checks.push({ name: "browserInteraction", status: "NOT_RUN", next: "Run the affected UI journey with the project's browser harness." });
  const native = { status: "NOT_CONFIGURED", sameProject: "UNVERIFIED", writeReady: false };
  if (endpoint) {
    native.endpoint = validatedEndpoint;
    const result = await probe("studioProCapabilities", state.mxcli.path, ["mcp", "capabilities", "-p", project, "--mcp", native.endpoint]);
    native.status = result.status === "PASSED" ? "REACHABLE_UNBOUND" : result.status;
    native.next = "A capability handshake does not prove which app is open. Native writes remain disabled until project identity, live state and recovery are qualified.";
  }
  return { checks, native, selectedBackend: "file", automaticFallback: false, knownIssues: knownIssues(state.mxcli.version),
    writeReady: state.writeReady === true && state.validator?.writeReady === true && isWriteQualified(state), modelChecksAreBehaviorTests: false };
}
