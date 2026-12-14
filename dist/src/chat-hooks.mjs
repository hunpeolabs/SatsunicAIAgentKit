import fs from "node:fs";
import { startChatSession, bindChatTask, updateChatSession, resolveChatTask } from "./chat-session.mjs";
import { runStopVerification } from "./managed-runner.mjs";
import { verificationDecision } from "./verification.mjs";
import { deliveryDigest, deliveryScopeSnapshot } from "./delivery-evidence.mjs";
import { controlMutation } from "./managed-control.mjs";
import { coordinateChatTask } from "./chat-coordination.mjs";

export async function readHookEvent(input = process.stdin) {
  let raw = "";
  for await (const chunk of input) {
    raw += chunk;
    if (Buffer.byteLength(raw) > 1024 * 1024) throw new Error("Hook input exceeds 1 MiB.");
  }
  const event = raw.trim() ? JSON.parse(raw) : {};
  if (!event || typeof event !== "object" || Array.isArray(event)) throw new Error("Invalid hook event.");
  return event;
}
export function runChatLifecycle({ target, adapter, event, env = process.env }) {
  if (event.hook_event_name === "SessionStart") {
    let session = startChatSession({ target, adapter, sessionId: event.session_id });
    if (env.AI_AGENT_KIT_TASK_ID) session = bindChatTask({ target, id: env.AI_AGENT_KIT_TASK_ID, session });
    if (adapter === "claude" && env.CLAUDE_ENV_FILE) {
      // Host-provided session file; values already validated as shell-safe IDs.
      fs.appendFileSync(env.CLAUDE_ENV_FILE, `\nexport AAK_HOST_ADAPTER=claude\nexport AAK_HOST_SESSION_ID=${session.session_id}\n`);
    }
    return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: `AI Agent Kit chat binding is ready. This conversation owns the task. Delegate scoped investigation, implementation or review when useful; delegated agents share this task's workspace and existing authority. Preserve one owner and avoid duplicate top-level execution. ${session.task_id ? `Resume task ${session.task_id}.${session.execution_root ? ` Its execution workspace is ${session.execution_root}, branch ${session.workspace.branch}. Use absolute paths and command workdir there for every implementation action and verification. Keep one task per branch/MR.` : ""}` : "Help needs no task. Before engineering work use the internal work router; it binds this conversation automatically and prepares a separate task workspace when Git has a commit."} Independent chats may continue in parallel. When tasks overlap, compare actual changes, synchronize compatible intent and run checks automatically; ask the developer only for contradictory requirements, missing authority or exhausted bounded repair. Optional repository indexes may be DEGRADED: use native source inspection when unavailable. Use node .ai/scripts/kit.mjs for internal runtime operations. Host=${adapter}; session=${session.session_id}. Keep task IDs and commands internal. After compaction or resume, use context resume for the bound task; read any READ_REQUIRED snapshot before continuing. context read/search recover saved output references. These are observations, not permissions or completion evidence. Before each user-facing message, select its profile from .ai/core/output-contract.md, then apply .ai/skills-src/humanize-writing/SKILL.md in agent-output mode. Preserve required facts and blockers after editing. This reminder does not certify writing quality.` } };
  }
  if (["Interrupt", "SessionEnd"].includes(event.hook_event_name)) {
    updateChatSession({ target, adapter, sessionId: event.session_id, action: "interrupt" });
    return {};
  }
  throw new Error("Unsupported chat lifecycle event.");
}
export function stopHookOutput(report, event = {}) {
  if (["PASSED", "SUPERVISED", "NO_TASK"].includes(report.status)) return {};
  const reason = `Verification remains BLOCKED: ${(report.blockers ?? ["Verifier unavailable"]).join("; ")}. Preserve task state and report the blocker; do not claim verified completion.`;
  if (report.coordination?.merge_ready === false && !event.stop_hook_active) return { decision: "block", reason: `${reason} Continue the reported coordination/repair automatically within the existing task scope; use chats coordinate for work beyond the hook time budget. No human decision is implied.` };
  const deterministicFailure = report.checks?.some(c => c.required && c.status === "FAILED" && !["ci", "review"].includes(c.kind));
  // Stop "block" actually starts another model turn. Never loop on prerequisites,
  // missing review, budget exhaustion, or the host's repeated Stop continuation.
  if (deterministicFailure && !event.stop_hook_active && report.checks.every(c => !c.required || ["PASSED", "FAILED", "DEFERRED", "NOT_APPLICABLE"].includes(c.status))) return { decision: "block", reason };
  return process.env.AI_AGENT_KIT_ADAPTER === "codex" ? { systemMessage: reason } : { continue: false, stopReason: reason, systemMessage: reason };
}
function evaluateChatStop({ target, adapter, event, env = process.env, onProgress }) {
  const resolved = resolveChatTask({ target, adapter, event, legacyId: env.AI_AGENT_KIT_TASK_ID });
  const { id, session } = resolved;
  target = resolved.target ?? target;
  if (!id) {
    if (session && (!session.tool_observed || session.initial_content === deliveryDigest(deliveryScopeSnapshot(target)))) return { status: "NO_TASK" };
    return { status: "BLOCKED", blockers: ["Tools were used without an engineering task binding. No verified completion is available."] };
  }
  // A status/help reply after completion must not consume another retry budget.
  // Freshness and candidate identity are still checked, never inferred from chat.
  if (session && session.status !== "INTERRUPTED") {
    const current = verificationDecision({ target, id });
    if (current.status === "PASSED") return current;
  }
  if (session?.status === "INTERRUPTED") return { status: "BLOCKED", blockers: ["Task is interrupted; resume it through the work router before verification."] };
  const evidence = verificationDecision({ target, id });
  if (evidence.status === "BLOCKED" && evidence.checks.length && evidence.checks.every(c => !c.required || ["PASSED", "DEFERRED", "NOT_APPLICABLE"].includes(c.status))) return evidence;
  if (event.stop_hook_active && evidence.checks.some(c => c.required && c.status === "FAILED")) return evidence;
  const report = runStopVerification({ target, id, token: env.AAK_SUPERVISOR_TOKEN, onProgress });
  return report;
}
export function runChatStop(options) {
  let report = evaluateChatStop(options);
  const { session } = resolveChatTask({ target: options.target, adapter: options.adapter, event: options.event, legacyId: (options.env ?? process.env).AI_AGENT_KIT_TASK_ID });
  if (session?.workspace && report.status === "PASSED") {
    const coordination = coordinateChatTask({ session, onProgress: options.onProgress, deadline: Date.now() + 120000 });
    report = { ...report, coordination };
    if (!coordination.merge_ready) report = { ...report, local_verification_status: "PASSED", status: "BLOCKED", blockers: [...(report.blockers ?? []), coordination.next_action] };
  }
  if (session && report.status === "PASSED" && session.status !== "COMPLETE") updateChatSession({ target: options.target, adapter: options.adapter, sessionId: options.event.session_id, action: "complete" });
  controlMutation(options.target, (_, append) => append("chat.stop", { adapter: options.adapter, session_id: options.event.session_id ?? null, task_id: report.task_id ?? null, status: report.status }));
  return report;
}
