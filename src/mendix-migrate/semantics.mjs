import crypto from "node:crypto";
import { redactSensitive } from "../action-gateway.mjs";

const fail = message => { throw new Error(`Migration semantics: ${message}`); };
const digest = value => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const text = (value, label, max = 2000) => {
  if (typeof value !== "string" || !value.trim() || value.length > max || value.includes("\0")) fail(`invalid ${label}`);
  return value;
};
const record = value => value !== null && typeof value === "object" && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function shape(value, keys, label) {
  if (!record(value) || Object.keys(value).some(key => !keys.includes(key))) fail(`invalid ${label} shape`);
}
function rows(value, label, max = 1000) {
  if (!Array.isArray(value) || value.length > max) fail(`invalid or oversized ${label}`);
  return value;
}

// Only JSON data is accepted: no getters, cycles, sparse arrays or silent
// JSON.stringify coercion of non-finite numbers, undefined and custom objects.
function json(value, label, maxBytes = 2 * 1024 * 1024) {
  let count = 0;
  const active = new Set();
  function visit(item, depth) {
    if (++count > 50000 || depth > 32) fail(`oversized ${label}`);
    if (item === null || typeof item === "boolean") return item;
    if (typeof item === "string") { if (item.length > 65536 || item.includes("\0")) fail(`invalid ${label} string`); return item; }
    if (typeof item === "number") {
      if (!Number.isFinite(item)) fail(`non-JSON ${label}`);
      if (Number.isInteger(item) && !Number.isSafeInteger(item)) fail(`unsafe integer in ${label}; retain exact digits as a string`);
      return item;
    }
    if (typeof item !== "object" || active.has(item) || Object.getOwnPropertySymbols(item).length) fail(`non-JSON ${label}`);
    if (!Array.isArray(item) && !record(item)) fail(`non-JSON ${label}`);
    const keys = Object.keys(item), names = Object.getOwnPropertyNames(item);
    if (names.length !== keys.length + (Array.isArray(item) ? 1 : 0)) fail(`non-JSON ${label}`);
    if (keys.some(key => !Object.hasOwn(Object.getOwnPropertyDescriptor(item, key), "value"))) fail(`non-JSON ${label}`);
    active.add(item);
    let result;
    if (Array.isArray(item)) {
      if (keys.length !== item.length || keys.some((key, index) => key !== String(index))) fail(`non-JSON ${label}`);
      result = item.map(child => visit(child, depth + 1));
    } else result = Object.fromEntries(keys.sort().map(key => [key, visit(item[key], depth + 1)]));
    active.delete(item); return result;
  }
  const result = visit(value, 0);
  if (Buffer.byteLength(JSON.stringify(result)) > maxBytes) fail(`oversized ${label}`);
  return result;
}
function sources(value, validateEvidence = () => {}) {
  if (!rows(value, "source citations", 100).length || new Set(value).size !== value.length) fail("missing or duplicate source citations");
  for (const ref of value) validateEvidence(text(ref, "source citation", 2048));
}
const probe = (key, category, intent) => Object.freeze({ key, category, intent });
const domain = (...probes) => Object.freeze({ probes: Object.freeze(probes) });

export const SEMANTIC_DOMAINS = Object.freeze({
  decimal_model: domain(
    probe("precision", "behavior", "Round-trip source model scale, range and tie behavior without binary floating-point loss."),
    probe("persistence", "database", "Read precise values back after persistence and restart; preserve untouched values.")),
  decimal_widget: domain(
    probe("edited-input", "browser", "Observe parsing, blur, edited-input rounding and saved value separately from model precision."),
    probe("untouched-input", "browser", "Save another field without reducing an untouched precise value."),
    probe("adjacent-input", "browser", "Edit adjacent numeric fields through blur and save without losing either value.")),
  date_time: domain(
    probe("round-trip", "behavior", "Round-trip date-only and timestamp fields using the source localization setting."),
    probe("timezone-boundary", "behavior", "Compare explicit timezone offsets around calendar-day and daylight-saving boundaries."),
    probe("calendar-edit", "browser", "Create, display and reopen date inputs without moving the selected calendar date.")),
  defaults: domain(
    probe("unset-versus-zero", "behavior", "Distinguish omitted, unset, explicit zero, false and empty values where supported."),
    probe("startup-restart", "database", "Observe new data and explicitly saved values across startup and restart.")),
  integer: domain(
    probe("bounds", "behavior", "Exercise the exact signed source integer limits and adjacent out-of-range values."),
    probe("invalid-input", "behavior", "Reject fractional, malformed and boolean input rather than silently coercing integer values.")),
  literal_search: domain(
    probe("literal-markers", "behavior", "Search literal percent, underscore, escape and punctuation characters without SQL wildcard expansion."),
    probe("operators", "behavior", "Preserve source case handling, contains/equality operators and combined field filters."),
    probe("controls", "browser", "Exercise every retained source search field through its actual browser control.")),
  transactions_hooks: domain(
    probe("hook-effects", "behavior", "Observe required entity events and custom side effects on create, update and delete."),
    probe("rollback-retry", "database", "Force a failure after an intermediate write; verify complete rollback and successful retry."),
    probe("draft-lifecycle", "browser", "Exercise child drafts before parent save, validation failure, retry and cancel.")),
  authorization: domain(
    probe("effective-access", "authorization", "Compare effective source security with direct API access, including anonymous access when enabled."),
    probe("ownership", "authorization", "Exercise allowed and denied object/field ownership boundaries without relying on hidden controls.")),
  associations: domain(
    probe("delete-behavior", "database", "Observe source association delete, unlink and retained-child behavior."),
    probe("missing-reference", "behavior", "Reject or retain missing and optional references according to the source contract.")),
  integrations: domain(
    probe("response-shape", "behavior", "Exercise valid, empty, malformed envelope and malformed result-item responses."),
    probe("failure-recovery", "behavior", "Exercise provider failure, timeout and recovery with a declared local fixture or live provider."),
    probe("atomic-import", "database", "Verify duplicate/batch semantics and no partial writes when one imported item fails.")),
  jobs: domain(
    probe("trigger", "behavior", "Observe configured schedule, queue/event trigger and required job side effects."),
    probe("retry-idempotency", "database", "Exercise interruption, retry and duplicate delivery without unintended duplicate business effects."))
});

export function planSemantics(input, validateEvidence = () => {}) {
  const profile = json(input, "semantic profile");
  shape(profile, ["schema", "sourceRevision", "coverage", "facts"], "semantic profile");
  if (profile.schema !== 1 || !/^[a-f0-9]{64}$/.test(profile.sourceRevision ?? "")) fail("invalid schema or source revision");
  shape(profile.coverage, Object.keys(SEMANTIC_DOMAINS), "semantic coverage");
  const blockers = [], facts = rows(profile.facts, "semantic facts"), ids = new Set(), counts = new Map(), cases = [], omittedCases = [];
  for (const [key] of Object.entries(SEMANTIC_DOMAINS)) {
    const coverage = profile.coverage[key];
    if (!coverage) { blockers.push(`COVERAGE_REQUIRED:${key}`); continue; }
    shape(coverage, ["status", "reason", "sources"], `${key} coverage`);
    if (!["COMPLETE", "NOT_APPLICABLE", "UNKNOWN"].includes(coverage.status)) fail(`invalid coverage status: ${key}`);
    text(coverage.reason, "coverage rationale"); sources(coverage.sources, validateEvidence);
    if (coverage.status === "UNKNOWN") blockers.push(`COVERAGE_UNKNOWN:${key}`);
  }
  for (const fact of facts) {
    shape(fact, ["id", "domain", "owner", "features", "sources", "settings", "omittedProbes"], "semantic fact");
    if (typeof fact.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(fact.id) || ids.has(fact.id)) fail("invalid or duplicate semantic fact id");
    ids.add(fact.id);
    if (!Object.hasOwn(SEMANTIC_DOMAINS, fact.domain)) fail("unknown semantic domain");
    if (profile.coverage[fact.domain]?.status === "NOT_APPLICABLE") fail(`fact contradicts not-applicable coverage: ${fact.domain}`);
    text(fact.owner, "semantic owner", 200);
    if (!rows(fact.features, "semantic features", 100).length || new Set(fact.features).size !== fact.features.length) fail("unmapped or duplicate semantic features");
    for (const feature of fact.features) text(feature, "semantic feature", 80);
    sources(fact.sources, validateEvidence);
    if (!record(fact.settings) || !Object.keys(fact.settings).length || Buffer.byteLength(JSON.stringify(fact.settings)) > 32768) fail("semantic settings require a bounded non-empty JSON object");
    const templates = SEMANTIC_DOMAINS[fact.domain].probes, omissions = fact.omittedProbes ?? {};
    if (Object.hasOwn(fact, "omittedProbes") && !record(fact.omittedProbes)) fail("invalid omitted probes");
    shape(omissions, templates.map(item => item.key), "omitted probes");
    for (const omission of Object.values(omissions)) {
      shape(omission, ["reason", "sources"], "omitted probe");
      text(omission.reason, "omitted probe rationale"); sources(omission.sources, validateEvidence);
    }
    if (Object.keys(omissions).length === templates.length) fail("cannot omit every probe of an observed fact; review domain applicability instead");
    counts.set(fact.domain, (counts.get(fact.domain) ?? 0) + 1);
    for (const item of templates) {
      const planned = { id: `semantic:${fact.id}:${item.key}`, fact: fact.id, domain: fact.domain, owner: fact.owner, features: [...fact.features], category: item.category, probe: item.intent, settings: fact.settings, sources: [...fact.sources] };
      if (Object.hasOwn(omissions, item.key)) omittedCases.push({ ...planned, status: "NOT_APPLICABLE", reason: omissions[item.key].reason, sources: [...omissions[item.key].sources] });
      else cases.push(planned);
    }
  }
  for (const key of Object.keys(SEMANTIC_DOMAINS)) if (profile.coverage[key]?.status === "COMPLETE" && !counts.has(key)) blockers.push(`FACTS_REQUIRED:${key}`);
  return { schema: 1, sourceRevision: profile.sourceRevision, digest: digest(profile), status: blockers.length ? "NEEDS_REVIEW" : "READY", blockers, cases, omittedCases, profile };
}

function verifiedPlan(plan) {
  if (!plan || plan.schema !== 1) fail("invalid semantic plan");
  const normalized = planSemantics(plan.profile);
  if (plan.digest !== normalized.digest) fail("semantic plan digest changed");
  if (plan.sourceRevision !== normalized.sourceRevision || plan.status !== normalized.status || JSON.stringify(plan.blockers) !== JSON.stringify(normalized.blockers) || !Array.isArray(plan.cases) || plan.cases.length !== normalized.cases.length) fail("semantic plan projection changed");
  for (let index = 0; index < normalized.cases.length; index++) {
    const actual = json(plan.cases[index], "planned case", 65536), expected = json(normalized.cases[index], "planned case", 65536);
    if (digest(actual) !== digest(expected)) fail("semantic plan case or category changed");
  }
  if (!Array.isArray(plan.omittedCases) || plan.omittedCases.length !== normalized.omittedCases.length) fail("semantic plan omissions changed");
  for (let index = 0; index < normalized.omittedCases.length; index++) {
    if (digest(json(plan.omittedCases[index], "omitted case", 65536)) !== digest(json(normalized.omittedCases[index], "omitted case", 65536))) fail("semantic plan omissions changed");
  }
  return normalized;
}
function decimal(value) {
  if (typeof value !== "string" || value.length > 4096 || !/^[+-]?\d+(?:\.\d+)?$/.test(value)) fail("DECIMAL comparison requires decimal strings without exponent or tolerance");
  const negative = value.startsWith("-"), [whole, fraction = ""] = value.replace(/^[+-]/, "").split(".");
  const integer = whole.replace(/^0+(?=\d)/, ""), fractional = fraction.replace(/0+$/, "");
  return (negative && (integer !== "0" || fractional) ? "-" : "") + integer + (fractional ? "." + fractional : "");
}
function instant(value) {
  const match = typeof value === "string" && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) fail("INSTANT comparison requires an explicit-timezone ISO timestamp");
  const [, y, mo, d, h, mi, s, fraction = "", zone, sign, zh = "0", zm = "0"] = match;
  const year = Number(y), month = Number(mo), day = Number(d), hour = Number(h), minute = Number(mi), second = Number(s);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1] || hour > 23 || minute > 59 || second > 59 || Number(zh) > 23 || Number(zm) > 59) fail("invalid INSTANT calendar date or timezone");
  const date = new Date(0); date.setUTCFullYear(year, month - 1, day); date.setUTCHours(hour, minute, second, 0);
  const offset = zone === "Z" ? 0 : (Number(zh) * 60 + Number(zm)) * (sign === "-" ? -1 : 1);
  return (BigInt(date.getTime()) * 1000000n + BigInt(fraction.padEnd(9, "0")) - BigInt(offset) * 60000000000n).toString();
}
function comparable(value, comparison) {
  if (comparison === "DECIMAL") return decimal(value);
  if (comparison === "INSTANT") return instant(value);
  return JSON.stringify(value);
}

export function validateSemanticBaseline(plan, input) {
  const normalizedPlan = verifiedPlan(plan), data = json(input, "semantic baseline", 8 * 1024 * 1024);
  shape(data, ["schema", "planDigest", "observations", "digest"], "semantic baseline");
  if (data.schema !== 1 || data.planDigest !== normalizedPlan.digest) fail("semantic baseline plan digest changed");
  const known = new Set(normalizedPlan.cases.map(item => item.id)), observations = new Map();
  for (const row of rows(data.observations, "baseline observations", 10000)) {
    shape(row, ["id", "origin", "expected", "comparison", "sources", "reason"], "baseline observation");
    if (!known.has(row.id) || observations.has(row.id)) fail("unknown or duplicate baseline case");
    if (!["SOURCE_RUNTIME", "MODEL_DERIVED", "INTENTIONAL_CHANGE"].includes(row.origin)) fail("invalid baseline origin");
    if (!Object.hasOwn(row, "expected")) fail("baseline case requires expected outcome");
    const comparison = Object.hasOwn(row, "comparison") ? row.comparison : "EXACT";
    if (!["EXACT", "DECIMAL", "INSTANT"].includes(comparison)) fail("unknown semantic comparison");
    comparable(row.expected, comparison); sources(row.sources); text(row.reason, "baseline rationale");
    observations.set(row.id, { ...row, comparison });
  }
  if (observations.size !== known.size) fail("baseline must freeze every planned case exactly once");
  const result = { schema: 1, planDigest: normalizedPlan.digest, observations: normalizedPlan.cases.map(item => observations.get(item.id)) };
  const resultDigest = digest(json(result, "normalized baseline", 8 * 1024 * 1024));
  if (data.digest !== undefined && data.digest !== resultDigest) fail("semantic baseline digest changed");
  return { ...result, digest: resultDigest };
}

const pointerKey = key => key.replaceAll("~", "~0").replaceAll("/", "~1");
function firstDifference(expected, actual, pointer = "") {
  if (expected === actual) return null;
  if (Array.isArray(expected) && Array.isArray(actual)) {
    for (let index = 0; index < Math.max(expected.length, actual.length); index++) {
      if (index >= expected.length || index >= actual.length) return { pointer: `${pointer}/${index}`, expected: expected[index], actual: actual[index] };
      const difference = firstDifference(expected[index], actual[index], `${pointer}/${index}`); if (difference) return difference;
    }
    return null;
  }
  if (record(expected) && record(actual)) {
    for (const key of [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort()) {
      const path = `${pointer}/${pointerKey(key)}`;
      if (!Object.hasOwn(expected, key) || !Object.hasOwn(actual, key)) return { pointer: path, expected: expected[key], actual: actual[key] };
      const difference = firstDifference(expected[key], actual[key], path); if (difference) return difference;
    }
    return null;
  }
  return { pointer, expected, actual };
}
function summary(value, pointer) {
  if (value === undefined) return { present: false, preview: "[MISSING]", sha256: digest({ missing: true }) };
  const preview = JSON.stringify(redactSensitive(value, pointer));
  return { present: true, preview: preview.length > 320 ? preview.slice(0, 317) + "..." : preview, sha256: digest(value) };
}

export function compareSemanticObservations(plan, baseline, observations) {
  const normalizedPlan = verifiedPlan(plan), frozen = validateSemanticBaseline(normalizedPlan, baseline), actual = new Map();
  const known = new Set(normalizedPlan.cases.map(item => item.id));
  for (const row of rows(json(observations, "target observations", 8 * 1024 * 1024), "target observations", 10000)) {
    shape(row, ["id", "actual"], "target observation");
    if (!known.has(row.id) || actual.has(row.id)) fail("unknown or duplicate target case");
    if (!Object.hasOwn(row, "actual")) fail("target case requires actual outcome; status labels are not observations");
    actual.set(row.id, row.actual);
  }
  const expected = new Map(frozen.observations.map(row => [row.id, row])), counts = { PASSED: 0, FAILED: 0, NOT_RUN: 0 };
  const missing = [], cases = [], counterexamples = [];
  let sourceTotal = 0, sourcePassed = 0;
  for (const item of normalizedPlan.cases) {
    const reference = expected.get(item.id), observed = actual.has(item.id);
    let status = "NOT_RUN", difference, error;
    if (observed) {
      try { status = comparable(reference.expected, reference.comparison) === comparable(actual.get(item.id), reference.comparison) ? "PASSED" : "FAILED"; }
      catch (caught) { status = "FAILED"; error = caught.message; }
      if (status === "FAILED") difference = reference.comparison === "EXACT" ? firstDifference(reference.expected, actual.get(item.id)) : { pointer: "", expected: reference.expected, actual: actual.get(item.id) };
    } else missing.push(item.id);
    counts[status]++;
    if (reference.origin === "SOURCE_RUNTIME") { sourceTotal++; if (status === "PASSED") sourcePassed++; }
    cases.push({ id: item.id, domain: item.domain, owner: item.owner, features: item.features, category: item.category, origin: reference.origin, comparison: reference.comparison, status });
    if (difference && counterexamples.length < 100) counterexamples.push({ id: item.id, pointer: difference.pointer, expected: summary(difference.expected, difference.pointer), actual: summary(difference.actual, difference.pointer), ...(error ? { reason: error } : {}) });
  }
  const total = normalizedPlan.cases.length;
  const status = normalizedPlan.status !== "READY" ? "NOT_READY" : total === 0 ? "NOT_APPLICABLE" : counts.PASSED === total ? "PASSED" : "NOT_READY";
  return { schema: 1, planDigest: normalizedPlan.digest, baselineDigest: frozen.digest, status, counts, total, missing, cases, omittedCases: normalizedPlan.omittedCases, counterexamples,
    counterexamplesTruncated: counts.FAILED > counterexamples.length,
    sourceRuntimeParity: { numerator: sourcePassed, denominator: sourceTotal, percent: sourceTotal ? 100 * sourcePassed / sourceTotal : null, status: sourceTotal > 0 && sourcePassed === sourceTotal ? "PASSED" : sourceTotal ? "NOT_READY" : "UNVERIFIED", unobservedCases: total - sourceTotal },
    limitations: ["Origins and citations are locally declared evidence, not authenticated execution or completeness", "MODEL_DERIVED and INTENTIONAL_CHANGE outcomes do not establish observed source-runtime equivalence"] };
}
