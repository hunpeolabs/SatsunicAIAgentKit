#!/usr/bin/env node
import process from "node:process";

function readStdin() {
  return new Promise((resolve, reject) => {
    let value = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => { value += chunk; if (Buffer.byteLength(value) > 1024 * 1024) { reject(new Error("Hook input exceeds 1 MiB")); process.stdin.destroy(); } });
    process.stdin.on("end", () => resolve(value));
    process.stdin.on("error", reject);
  });
}

function output(decision, reason) {
  if (decision === "allow") { process.stdout.write("{}\n"); return; }
  if (decision === "ask" && process.env.AI_AGENT_KIT_ADAPTER === "codex") {
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: `Scoped authorization required: ${reason}. Native host permissions remain in force.` } })}\n`); return;
  }
  const permissionDecision = decision === "allow" ? "allow" : decision === "ask" ? "ask" : "deny";
  process.stdout.write(`${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision,
      permissionDecisionReason: reason
    }
  })}\n`);
}

try {
  const raw = await readStdin();
  const event = raw.trim() ? JSON.parse(raw) : {};
  const taskId = process.env.AI_AGENT_KIT_TASK_ID;
  if (!taskId && ["codex", "claude"].includes(process.env.AI_AGENT_KIT_ADAPTER)) {
    const { resolveChatTask, updateChatSession, bindChatTask, assertChatTaskAccess } = await import("@hunpeolabs/ai-agent-kit/dist/src/chat-session.mjs");
    const adapter = process.env.AI_AGENT_KIT_ADAPTER;
    const { session, id, target: executionRoot = process.cwd() } = resolveChatTask({ target: process.cwd(), adapter, event });
    const { parseHostWorkInvocation } = await import("@hunpeolabs/ai-agent-kit/dist/src/host-work-bridge.mjs");
    const invocation = parseHostWorkInvocation({ event, originRoot: session.root, executionRoot });
    const internalCommand = invocation?.argv;
    const { readOnlyTool, taskCorrectionTool, hookDecision } = await import("@hunpeolabs/ai-agent-kit/dist/src/hook-guards.mjs");
    const { readOnly, updatedInput, retryCommand } = readOnlyTool(event, adapter);
    let coordinationContext;
    if (retryCommand) { output("deny", `Use the bounded read-only status command: ${retryCommand}. This preserves native host permissions.`); process.exit(0); }
    if (!readOnly && id) {
      const { readDeliveryJson } = await import("@hunpeolabs/ai-agent-kit/dist/src/delivery-evidence.mjs");
      const task = readDeliveryJson(executionRoot, `.ai-agent-kit/runtime/tasks/${id}.json`);
      const readOnlyChatCommand = internalCommand?.[0] === "chats" && ["status", "compare", "mrs"].includes(internalCommand[1]);
      if (task.workflow_routing?.constraints?.read_only && !readOnlyChatCommand && !taskCorrectionTool(event, id)) {
        process.stdout.write(`${JSON.stringify(hookDecision("deny", "This task is read-only. Use read tools or request an explicit scope change."))}\n`);
        process.exit(0);
      }
    }
    if (!readOnly) {
      if (!internalCommand) {
        const { assertChatToolWorkspace } = await import("@hunpeolabs/ai-agent-kit/dist/src/chat-tool-routing.mjs");
        assertChatToolWorkspace({ session, event });
        assertChatTaskAccess({ target: process.cwd(), id: id ?? "unbound-probe", session, forMutation: true });
        if (id) bindChatTask({ target: process.cwd(), id, session });
        const { noteChatEdit } = await import("@hunpeolabs/ai-agent-kit/dist/src/chat-coordination.mjs");
        coordinationContext = noteChatEdit({ target: process.cwd(), session, event });
      }
      updateChatSession({ target: process.cwd(), adapter, sessionId: event.session_id, action: "tool" });
      if (id) {
        const { recoveryBlockers } = await import("@hunpeolabs/ai-agent-kit/dist/src/recovery.mjs");
        if (recoveryBlockers({ target: executionRoot, id }).length) throw new Error("Recovery requires resolution before another implementation action.");
      }
    }
    if (adapter === "codex" && event.tool_name === "Bash") {
      const { saveHostWorkResult, backgroundHostWork, runHostWorkJob } = await import("@hunpeolabs/ai-agent-kit/dist/src/host-work-bridge.mjs");
      const argv = internalCommand;
      if (argv) {
        if (backgroundHostWork(argv)) {
          const result = await runHostWorkJob({ root: invocation.root, adapter, sessionId: event.session_id, argv });
          saveHostWorkResult(invocation.root, event.session_id, argv, result);
          process.stdout.write("{}\n");
          process.exit(0);
        }
        const { main } = await import("@hunpeolabs/ai-agent-kit/dist/src/cli.mjs");
        const lines = []; let code;
        const previousRoot = process.cwd();
        const previous = { adapter: process.env.AAK_HOST_ADAPTER, session: process.env.AAK_HOST_SESSION_ID, bridge: process.env.AAK_HOST_WORK_BRIDGE };
        process.env.AAK_HOST_ADAPTER = adapter; process.env.AAK_HOST_SESSION_ID = event.session_id; process.env.AAK_HOST_WORK_BRIDGE = "1";
        try { process.chdir(invocation.root); code = await main(argv, { log: value => lines.push(String(value)), error: value => lines.push(String(value)) }); }
        catch (error) { lines.push(`AI Agent Kit: ${error.message}`); code = 1; }
        finally {
          process.chdir(previousRoot);
          for (const [key, value] of [["AAK_HOST_ADAPTER", previous.adapter], ["AAK_HOST_SESSION_ID", previous.session], ["AAK_HOST_WORK_BRIDGE", previous.bridge]]) {
            if (value === undefined) delete process.env[key]; else process.env[key] = value;
          }
        }
        saveHostWorkResult(invocation.root, event.session_id, argv, { code: code === 0 ? 0 : 1, lines });
      }
    }
    // Active-chat execution retains native host permissions and the existing
    // implementation/command hooks. Never auto-allow a host approval prompt.
    process.stdout.write(`${JSON.stringify(updatedInput || coordinationContext ? { hookSpecificOutput: { hookEventName: "PreToolUse", ...(updatedInput ? { updatedInput } : {}), ...(coordinationContext ? { additionalContext: coordinationContext } : {}) } } : {})}\n`);
    process.exit(0);
  }
  if (!taskId) { process.stdout.write("{}\n"); process.exit(0); }
  let governedTarget = process.cwd();
  if (["codex", "claude"].includes(process.env.AI_AGENT_KIT_ADAPTER) && event.session_id) {
    const { resolveChatTask } = await import("@hunpeolabs/ai-agent-kit/dist/src/chat-session.mjs");
    const { session, target } = resolveChatTask({ target: process.cwd(), adapter: process.env.AI_AGENT_KIT_ADAPTER, event, legacyId: taskId });
    governedTarget = target ?? governedTarget;
    const { readOnlyTool } = await import("@hunpeolabs/ai-agent-kit/dist/src/hook-guards.mjs");
    const { assertChatToolWorkspace } = await import("@hunpeolabs/ai-agent-kit/dist/src/chat-tool-routing.mjs");
    assertChatToolWorkspace({ session, event, readOnly: readOnlyTool(event, process.env.AI_AGENT_KIT_ADAPTER).readOnly });
  }
  const input = event.tool_input ?? event.input ?? {};
  const runtime = await import("@hunpeolabs/ai-agent-kit/dist/src/governed-runtime.mjs");
  const result = runtime.authorizeAction({
    target: governedTarget,
    id: taskId,
    adapter: process.env.AI_AGENT_KIT_ADAPTER ?? "unknown",
    tool: event.tool_name ?? event.tool ?? "unknown",
    path: input.file_path ?? input.path ?? input.notebook_path,
    command: input.command,
    domain: input.domain,
    risk: input.risk ?? "low",
    parameters: input
  });
  output(result.decision, `${result.reason_code}; receipt=${result.receipt_hash}`);
} catch (error) {
  output("deny", `Universal gateway unavailable or invalid: ${error instanceof Error ? error.message : String(error)}`);
}
