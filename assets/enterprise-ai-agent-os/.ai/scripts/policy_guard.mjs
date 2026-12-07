#!/usr/bin/env node
import { approvalGuard, patchApprovalGuard, commandGuard, hookDecision } from "@hunpeolabs/ai-agent-kit/dist/src/hook-guards.mjs";
import { readHookEvent } from "@hunpeolabs/ai-agent-kit/dist/src/chat-hooks.mjs";
import { resolveChatTask } from "@hunpeolabs/ai-agent-kit/dist/src/chat-session.mjs";
try {
  const event = await readHookEvent();
  const target = event.session_id ? resolveChatTask({ target: process.cwd(), adapter: process.env.AI_AGENT_KIT_ADAPTER, event, legacyId: process.env.AI_AGENT_KIT_TASK_ID }).target ?? process.cwd() : process.cwd();
  const output = process.argv.includes("--approval") ? (event.tool_name === "apply_patch" ? patchApprovalGuard(target, event.tool_input?.command) : approvalGuard(target, event.tool_input)) : commandGuard(event.tool_input?.command);
  process.stdout.write(`${JSON.stringify(output)}\n`);
} catch (error) { process.stdout.write(`${JSON.stringify(hookDecision("deny", error.message))}\n`); }
