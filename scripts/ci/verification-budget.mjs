const MINUTE_MS = 60 * 1000;

// Repository CI has four sequential test partitions plus the remaining pinned
// checks. These aggregate limits do not change any individual check's budget.
export const CI_VERIFICATION_TIMEOUT_MS = 40 * MINUTE_MS;
export const CI_HANDOFF_WRAPPER_TIMEOUT_MS = 45 * MINUTE_MS;

// Platform jobs include packed installation before their native source suite.
// These repository workflow limits do not change verification or model policy.
export const CI_PLATFORM_FULL_TIMEOUT_MINUTES = 90;
export const CI_PLATFORM_FOCUSED_TIMEOUT_MINUTES = 25;

export function assertCiVerificationBudget({ aggregateTimeoutMs = CI_VERIFICATION_TIMEOUT_MS, outerTimeoutMs = CI_HANDOFF_WRAPPER_TIMEOUT_MS } = {}) {
  if (![aggregateTimeoutMs, outerTimeoutMs].every(value => Number.isSafeInteger(value) && value > 0)) throw new Error("CI verification budgets must be positive safe integer milliseconds.");
  if (outerTimeoutMs <= aggregateTimeoutMs) throw new Error("The CI handoff wrapper must outlive its aggregate verification budget.");
  return { aggregate_timeout_ms: aggregateTimeoutMs, outer_timeout_ms: outerTimeoutMs };
}

assertCiVerificationBudget();
