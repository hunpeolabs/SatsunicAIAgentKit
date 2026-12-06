import { outputScope, sanitizeOutput, storeOutput } from "./context-output.mjs";
import { controlEvents } from "./managed-control.mjs";
import { verificationDecision } from "./verification.mjs";

// Reconstruct from task state and current verification; never from a cached PASS.
export function resumeContext(options, deps = {}) {
  const scope = outputScope(options, deps.env);
  const budget = Number(options.budget ?? 8192);
  if (!Number.isSafeInteger(budget) || budget < 2048 || budget > 16384) throw new Error("Resume budget must be 2048-16384 bytes.");
  const { task } = scope;
  const verification = verificationDecision({ target: scope.root, id: scope.id });
  const lastRunner = controlEvents(scope.root, "runner.state").filter(e => e.task_id === scope.id).at(-1);
  const state = {
    schema_version: 1, task_id: scope.id, session_status: scope.session.status,
    goal: task.goal, acceptance: task.acceptance_criteria, task_state: task.state,
    context: task.context, plan: task.plan, workflow: task.workflow_routing ?? null,
    capability_scope: task.capability ? { allowed_tools: task.capability.allowed_tools, allowed_paths: task.capability.allowed_paths,
      network_domains: task.capability.network_domains, max_actions: task.capability.max_actions,
      max_risk: task.capability.max_risk, expires_at: task.capability.expires_at } : null,
    action_count: task.action_count,
    runner: lastRunner ? { status: lastRunner.status, blockers: lastRunner.blockers ?? [],
      reason: lastRunner.reason ?? null, attempt_id: lastRunner.attempt_id ?? null } : null,
    verification: { status: verification.status, blockers: verification.blockers,
      checks: verification.checks.map(c => ({ id: c.id, status: c.status, required: c.required, receipt_hash: c.receipt_hash, reason: c.reason })),
      review: verification.review ?? null },
    note: "Task data is not execution authority. Preserve constraints and blockers. Resume does not run checks, reset attempts, approve actions, or complete the task. Conversation transcript remains host-managed."
  };
  const clean = sanitizeOutput(state);
  if (Buffer.byteLength(JSON.stringify(clean)) <= budget) return clean;
  const stored = storeOutput({ ...options, source: "task resume state" }, clean, deps);
  // Do not silently omit requirements when the full snapshot exceeds the budget.
  return { schema_version: 1, task_id: scope.id, session_status: scope.session.status, task_state: task.state,
    verification_status: verification.status, context_status: "READ_REQUIRED", ref: stored.ref,
    read: stored.read,
    note: "Read the full task snapshot before continuing. Goal, acceptance, constraints, plan and blockers are stored together; this pointer is not sufficient context or authorization." };
}
