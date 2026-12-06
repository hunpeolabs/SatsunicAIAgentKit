// Validate observed native behavior, never infer success from process exit alone.
export function assessNativeRun({ mode, requests, turns, completed, stops, sessions, exitCode, failure, forbidden, verification }) {
  if (!sessions && failure === "real host must dispatch SessionStart before requesting a model response") {
    return { status: "BLOCKED", reason_code: "SESSION_START_UNAVAILABLE",
      next_action: "Review this isolated fixture's host hook setup (Codex: review /hooks and trust the reviewed hooks), then rerun with --fixture. If already trusted, inspect hook dispatch errors. Do not bypass trust." };
  }
  const contract = {
    help: [1, 0, 0, "NO_TASK"], pass: [1, 1, 1, "PASSED"],
    quality: [1, 1, 0, "BLOCKED"], fail: [2, 1, 0, "BLOCKED"], review: [1, 1, 0, "BLOCKED"],
    guards: [3, 1, 1, "PASSED"], journey: [4, 1, 1, "PASSED"]
  }[mode];
  if (mode === "mendix") return { status: !failure && exitCode === 0 && requests === 2 && turns === 0 && completed === 0 && stops.length <= 1 && !forbidden ? "PASSED" : "FAILED" };
  if (!contract) throw new Error("Unsupported native scenario");
  const [calls, checks, completions, stopStatus] = contract;
  const expectedStops = mode === "fail" ? 2 : 1;
  let valid = !failure && exitCode === 0 && !forbidden && sessions === 1 && requests === calls && turns === checks && completed === completions
    && stops.length === expectedStops && stops.every(s => s.status === stopStatus);
  if (mode !== "help") {
    const regression = verification?.checks?.find(c => c.id === "regression");
    valid &&= regression?.status === (mode === "fail" ? "FAILED" : "PASSED");
    valid &&= verification?.status === (["fail", "review", "quality"].includes(mode) ? "BLOCKED" : "PASSED");
    if (mode === "quality") valid &&= verification.blockers.some(b => b.includes("Reuse/configuration:"));
    if (mode === "review") valid &&= verification.blockers.some(b => /review/i.test(b));
  }
  return { status: valid ? "PASSED" : "FAILED", ...(!valid ? { reason_code: "NATIVE_CONTRACT_MISMATCH" } : {}) };
}
