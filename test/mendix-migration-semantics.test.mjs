import test from "node:test";
import assert from "node:assert/strict";
import { SEMANTIC_DOMAINS, planSemantics, validateSemanticBaseline, compareSemanticObservations } from "../src/mendix-migrate/semantics.mjs";

const source = ".ai-agent-kit/mendix-migrate/reads/" + "b".repeat(64) + ".json";
function profile(domain = "defaults") {
  return { schema: 1, sourceRevision: "a".repeat(64), coverage: Object.fromEntries(Object.keys(SEMANTIC_DOMAINS).map(key => [key, { status: key === domain ? "COMPLETE" : "NOT_APPLICABLE", reason: `Inspected ${key} in this bounded fixture`, sources: [source] }])),
    facts: [{ id: "config-minimum", domain, owner: "App.Configuration", features: ["configuration"], sources: [source], settings: { value: "source-specific metadata, not inferred behavior" } }] };
}
function baseline(plan, value = null, comparison = "EXACT", origin = "SOURCE_RUNTIME") {
  return validateSemanticBaseline(plan, { schema: 1, planDigest: plan.digest, observations: plan.cases.map(item => ({ id: item.id, origin, expected: value, comparison, sources: [source], reason: "Frozen fixture observation; not an actual Mendix runtime" })) });
}
const outcomes = (plan, value) => plan.cases.map(item => ({ id: item.id, actual: value }));

test("unsafe numeric integers cannot turn rounded Long values into a passing comparison", () => {
  const plan = planSemantics(profile("integer"));
  assert.throws(() => baseline(plan, JSON.parse("9007199254740993")), /unsafe integer/);
  const frozen = baseline(plan, "9007199254740993");
  assert.throws(() => compareSemanticObservations(plan, frozen, outcomes(plan, JSON.parse("9007199254740993"))), /unsafe integer/);
  const result = compareSemanticObservations(plan, frozen, outcomes(plan, "9007199254740992"));
  assert.equal(result.counts.FAILED, 2);
  assert.equal(compareSemanticObservations(plan, frozen, outcomes(plan, "9007199254740993")).status, "PASSED");
});

test("semantic registry creates stable mapped cases and category-specific probes", () => {
  assert.equal(Object.keys(SEMANTIC_DOMAINS).length, 11);
  const seen = [];
  for (const key of Object.keys(SEMANTIC_DOMAINS)) {
    const plan = planSemantics(profile(key), ref => seen.push(ref));
    assert.equal(plan.status, "READY");
    assert(plan.cases.length >= 2);
    for (const item of plan.cases) {
      assert.equal(item.domain, key); assert.equal(item.owner, "App.Configuration");
      assert.deepEqual(item.features, ["configuration"]); assert(item.probe.length > 20);
      assert(["behavior", "browser", "database", "authorization"].includes(item.category));
      assert(item.id.startsWith("semantic:config-minimum:"));
    }
    assert.equal(planSemantics(JSON.parse(JSON.stringify(plan.profile))).digest, plan.digest);
  }
  assert(seen.length > 11);
  const input = profile(); const plan = planSemantics(input); input.facts[0].settings.value = "edited";
  assert.notEqual(planSemantics(input).digest, plan.digest);
  assert.notEqual(plan.profile.facts[0].settings.value, "edited");
});
test("unknown and missing coverage block readiness; complete categories need facts", () => {
  const input = profile(); input.coverage.jobs.status = "UNKNOWN";
  assert(planSemantics(input).blockers.includes("COVERAGE_UNKNOWN:jobs"));
  delete input.coverage.jobs;
  assert(planSemantics(input).blockers.includes("COVERAGE_REQUIRED:jobs"));
  input.coverage.integrations.status = "COMPLETE";
  assert(planSemantics(input).blockers.includes("FACTS_REQUIRED:integrations"));
  input.coverage.defaults.status = "NOT_APPLICABLE";
  assert.throws(() => planSemantics(input), /contradicts/);
  const empty = profile(); empty.facts = []; empty.coverage.defaults.status = "NOT_APPLICABLE";
  const plan = planSemantics(empty);
  assert.equal(plan.cases.length, 0);
  const comparison = compareSemanticObservations(plan, baseline(plan), []);
  assert.equal(comparison.status, "NOT_APPLICABLE");
  assert.deepEqual(comparison.counts, { PASSED: 0, FAILED: 0, NOT_RUN: 0 });
  assert.equal(comparison.sourceRuntimeParity.status, "UNVERIFIED");
  assert.deepEqual(comparison.omittedCases, []);
  empty.coverage.jobs.status = "UNKNOWN";
  const unknown = planSemantics(empty);
  assert.equal(compareSemanticObservations(unknown, baseline(unknown), []).status, "NOT_READY");
  delete empty.coverage.jobs;
  const incomplete = planSemantics(empty);
  assert.equal(compareSemanticObservations(incomplete, baseline(incomplete), []).status, "NOT_READY");
});
test("cited probe omissions are explicit not-applicable cases and never passing outcomes", () => {
  const input = profile("transactions_hooks"), omissionSource = source.replace("b".repeat(64), "c".repeat(64)), seen = [];
  input.facts[0].omittedProbes = { "draft-lifecycle": { reason: "This observed event hook has no browser parent-child form", sources: [omissionSource] } };
  const plan = planSemantics(input, ref => seen.push(ref));
  assert.equal(plan.status, "READY"); assert.equal(plan.cases.length, 2); assert.equal(plan.omittedCases.length, 1);
  assert.equal(plan.omittedCases[0].status, "NOT_APPLICABLE");
  assert.equal(plan.omittedCases[0].category, "browser"); assert.deepEqual(plan.omittedCases[0].sources, [omissionSource]);
  assert(seen.includes(omissionSource));
  const result = compareSemanticObservations(plan, baseline(plan, true), outcomes(plan, true));
  assert.equal(result.status, "PASSED"); assert.equal(result.counts.PASSED, 2); assert.equal(result.total, 2);
  assert.equal(result.omittedCases.length, 1); assert.equal(result.sourceRuntimeParity.denominator, 2);
  assert.throws(() => compareSemanticObservations(plan, baseline(plan, true), [...outcomes(plan, true), { id: plan.omittedCases[0].id, actual: true }]), /unknown/);
  const changed = structuredClone(input); changed.facts[0].omittedProbes["draft-lifecycle"].reason = "Changed cited applicability";
  assert.notEqual(planSemantics(changed).digest, plan.digest);
  const tampered = structuredClone(plan); tampered.omittedCases[0].reason = "Changed after planning";
  assert.throws(() => compareSemanticObservations(tampered, baseline(plan, true), outcomes(plan, true)), /omissions changed/);
});
test("omissions cannot hide an entire observed fact or bypass unknown coverage", () => {
  for (const omittedProbes of [null, [], { absent: { reason: "Unknown key", sources: [source] } }, { bounds: { reason: "", sources: [source] } }, { bounds: { reason: "No citation", sources: [] } }, { bounds: { reason: "No citation property" } }, { bounds: { reason: "Wrong status", sources: [source], status: "PASSED" } }]) {
    const input = profile("integer"); input.facts[0].omittedProbes = omittedProbes;
    assert.throws(() => planSemantics(input), /Migration semantics/);
  }
  const all = profile("integer");
  all.facts[0].omittedProbes = Object.fromEntries(SEMANTIC_DOMAINS.integer.probes.map(item => [item.key, { reason: "Claimed inapplicable", sources: [source] }]));
  assert.throws(() => planSemantics(all), /cannot omit every/);
  const partial = profile("integer"); partial.facts[0].omittedProbes = { bounds: { reason: "Cited fixture omission", sources: [source] } };
  partial.coverage.integer.status = "UNKNOWN";
  let plan = planSemantics(partial);
  assert.equal(plan.status, "NEEDS_REVIEW"); assert(plan.blockers.includes("COVERAGE_UNKNOWN:integer"));
  assert.equal(compareSemanticObservations(plan, baseline(plan, true), outcomes(plan, true)).status, "NOT_READY");
  delete partial.coverage.jobs; plan = planSemantics(partial);
  assert(plan.blockers.includes("COVERAGE_REQUIRED:jobs"));
});
test("malformed, duplicate, unmapped or uncited facts and categories reject", () => {
  for (const mutate of [
    p => p.facts.push(p.facts[0]), p => { p.facts[0].owner = ""; }, p => { p.facts[0].features = []; },
    p => { p.facts[0].features = ["configuration", "configuration"]; }, p => { p.facts[0].sources = []; },
    p => { p.facts[0].domain = "unknown"; }, p => { p.facts[0].category = "build"; },
    p => { p.coverage.unknown = p.coverage.defaults; }, p => { p.coverage.defaults.status = "PASSED"; },
    p => { p.facts[0].settings = {}; }, p => { p.facts[0].settings = []; }, p => { p.sourceRevision = "unbound"; }
  ]) { const input = profile(); mutate(input); assert.throws(() => planSemantics(input), /Migration semantics/); }
  assert.throws(() => planSemantics(profile(), () => { throw Error("stale evidence"); }), /stale evidence/);
});
test("non-JSON data, getters, sparse arrays, cycles, excessive depth and size reject", () => {
  for (const value of [undefined, NaN, Infinity, new Date(), 1n, () => {}, Symbol("bad")]) {
    const input = profile(); input.facts[0].settings.value = value;
    assert.throws(() => planSemantics(input), /non-JSON/);
  }
  const cycle = profile(); cycle.facts[0].settings.self = cycle;
  assert.throws(() => planSemantics(cycle), /non-JSON/);
  const sparse = profile(); sparse.facts[0].settings.value = new Array(2);
  assert.throws(() => planSemantics(sparse), /non-JSON/);
  const getter = profile(); Object.defineProperty(getter.facts[0].settings, "read", { enumerable: true, get() { throw Error("getter executed"); } });
  assert.throws(() => planSemantics(getter), /non-JSON/);
  const oversized = profile(); oversized.facts[0].settings.value = "x".repeat(65537);
  assert.throws(() => planSemantics(oversized), /string/);
  const nested = profile(); let cursor = nested.facts[0].settings;
  for (let index = 0; index < 40; index++) { cursor.next = {}; cursor = cursor.next; }
  assert.throws(() => planSemantics(nested), /oversized/);
});
test("actual null versus explicit zero fails with a concrete counterexample", () => {
  const plan = planSemantics(profile()), frozen = baseline(plan, null);
  const result = compareSemanticObservations(plan, frozen, outcomes(plan, 0));
  assert.equal(result.status, "NOT_READY"); assert.equal(result.counts.FAILED, plan.cases.length);
  assert.equal(result.counterexamples[0].pointer, "");
  assert.equal(result.counterexamples[0].expected.preview, "null");
  assert.equal(result.counterexamples[0].actual.preview, "0");
  assert.notEqual(result.counterexamples[0].expected.sha256, result.counterexamples[0].actual.sha256);
});
test("EXACT preserves UI rounding and types while DECIMAL canonicalizes only exact digits", () => {
  const plan = planSemantics(profile("decimal_widget"));
  assert.equal(compareSemanticObservations(plan, baseline(plan, "1.12"), outcomes(plan, "1.12345678")).counts.PASSED, 0);
  assert.equal(compareSemanticObservations(plan, baseline(plan, "1.12"), outcomes(plan, "1.12000000")).counts.PASSED, 0);
  assert.equal(compareSemanticObservations(plan, baseline(plan, "1.12", "DECIMAL"), outcomes(plan, "+0001.12000000")).status, "PASSED");
  assert.equal(compareSemanticObservations(plan, baseline(plan, "-0.000", "DECIMAL"), outcomes(plan, "0")).status, "PASSED");
  assert.equal(compareSemanticObservations(plan, baseline(plan, "-0001.2300", "DECIMAL"), outcomes(plan, "-1.23")).status, "PASSED");
  assert.equal(compareSemanticObservations(plan, baseline(plan, "-000.0001", "DECIMAL"), outcomes(plan, "0.0001")).status, "NOT_READY");
  const precise = "9007199254740993.12345678901234567890";
  assert.equal(compareSemanticObservations(plan, baseline(plan, precise, "DECIMAL"), outcomes(plan, "9007199254740993.12345678901234567891")).counts.FAILED, plan.cases.length);
  for (const value of [1.12, "1e2", "NaN", " 1.12", "1.", ".12"]) assert.throws(() => baseline(plan, value, "DECIMAL"), /decimal strings/);
  assert.equal(compareSemanticObservations(plan, baseline(plan, "1.12", "DECIMAL"), outcomes(plan, 1.12)).status, "NOT_READY");
});
test("INSTANT compares explicit offsets and nanoseconds without accepting date-only or invalid dates", () => {
  const plan = planSemantics(profile("date_time")), frozen = baseline(plan, "2024-05-01T00:00:00.123456789Z", "INSTANT");
  assert.equal(compareSemanticObservations(plan, frozen, outcomes(plan, "2024-04-30T19:00:00.123456789-05:00")).status, "PASSED");
  assert.equal(compareSemanticObservations(plan, frozen, outcomes(plan, "2024-04-30T19:00:00.123456788-05:00")).counts.FAILED, plan.cases.length);
  assert.equal(compareSemanticObservations(plan, baseline(plan, "2024-05-01"), outcomes(plan, "2024-04-30")).status, "NOT_READY");
  for (const value of ["2024-05-01", "2024-05-01T00:00:00", "2023-02-29T00:00:00Z", "2024-02-30T00:00:00Z", "2024-01-01T24:00:00Z", "2024-01-01T00:00:00+24:00"]) assert.throws(() => baseline(plan, value, "INSTANT"), /INSTANT/);
  assert.equal(compareSemanticObservations(plan, frozen, outcomes(plan, "2024-05-01")).status, "NOT_READY");
  assert.equal(compareSemanticObservations(plan, baseline(plan, "0099-01-01T00:00:00Z", "INSTANT"), outcomes(plan, "0098-12-31T23:00:00-01:00")).status, "PASSED");
  assert.equal(compareSemanticObservations(plan, baseline(plan, "2024-01-01T00:00:00+23:59", "INSTANT"), outcomes(plan, "2023-12-31T00:01:00Z")).status, "PASSED");
  assert.equal(compareSemanticObservations(plan, baseline(plan, "2024-01-01T00:00:00-23:59", "INSTANT"), outcomes(plan, "2024-01-01T23:59:00Z")).status, "PASSED");
});
test("missing observations remain NOT_RUN in the frozen denominator", () => {
  const plan = planSemantics(profile()), frozen = baseline(plan, { value: 10 });
  const result = compareSemanticObservations(plan, frozen, outcomes(plan, { value: 10 }).slice(1));
  assert.equal(result.total, plan.cases.length); assert.equal(result.counts.NOT_RUN, 1);
  assert.deepEqual(result.missing, [plan.cases[0].id]); assert.equal(result.status, "NOT_READY");
  assert.equal(result.sourceRuntimeParity.denominator, plan.cases.length);
  assert.equal(result.sourceRuntimeParity.numerator, plan.cases.length - 1);
});
test("fabricated PASSED flags, unknown IDs, duplicate cases and missing actual values cannot establish comparison", () => {
  const plan = planSemantics(profile()), frozen = baseline(plan, 10), first = outcomes(plan, 10)[0];
  for (const observations of [[{ id: first.id, status: "PASSED" }], [{ id: first.id, actual: 0, status: "PASSED" }], [{ id: first.id, actual: 10, origin: "SOURCE_RUNTIME" }], [{ id: first.id, actual: 10, category: "authorization" }], [{ id: "unknown", actual: 10 }], [first, first], [{ id: first.id }]]) assert.throws(() => compareSemanticObservations(plan, frozen, observations), /Migration semantics/);
  const initial = frozen.observations.map(({ ...row }) => row);
  for (const mutate of [a => a.pop(), a => a.push(a[0]), a => { a[0].id = "unknown"; }, a => { a[0].comparison = "TOLERANCE"; }, a => { a[0].comparison = null; }, a => { a[0].origin = "PASSED"; }, a => { delete a[0].expected; }]) {
    const observations = structuredClone(initial); mutate(observations);
    assert.throws(() => validateSemanticBaseline(plan, { schema: 1, planDigest: plan.digest, observations }), /Migration semantics/);
  }
});
test("baseline freezes comparison settings, source revision and stable JSON key order", () => {
  const plan = planSemantics(profile()), frozen = baseline(plan, { b: 2, a: 1 });
  assert.equal(compareSemanticObservations(plan, frozen, outcomes(plan, { a: 1, b: 2 })).status, "PASSED");
  const reordered = { schema: 1, planDigest: plan.digest, observations: [...frozen.observations].reverse() };
  assert.equal(validateSemanticBaseline(plan, reordered).digest, frozen.digest);
  const wrongDigest = { ...frozen, planDigest: "0".repeat(64) };
  assert.throws(() => compareSemanticObservations(plan, wrongDigest, []), /plan digest/);
  const changed = structuredClone(frozen); changed.observations[0].comparison = "DECIMAL"; changed.observations[0].expected = "1.12";
  assert.throws(() => validateSemanticBaseline(plan, changed), /baseline digest/);
  const changedPlan = structuredClone(plan); changedPlan.profile.sourceRevision = "c".repeat(64);
  assert.throws(() => compareSemanticObservations(changedPlan, frozen, []), /plan digest/);
  const changedCategory = structuredClone(plan); changedCategory.cases[0].category = "build";
  assert.throws(() => compareSemanticObservations(changedCategory, frozen, []), /category changed/);
});
test("only SOURCE_RUNTIME cases count as observed source equivalence", () => {
  const plan = planSemantics(profile()), data = baseline(plan, 10, "EXACT", "MODEL_DERIVED");
  let result = compareSemanticObservations(plan, data, outcomes(plan, 10));
  assert.equal(result.status, "PASSED"); assert.equal(result.sourceRuntimeParity.denominator, 0);
  assert.equal(result.sourceRuntimeParity.percent, null); assert.equal(result.sourceRuntimeParity.status, "UNVERIFIED");
  const mixed = { schema: 1, planDigest: plan.digest, observations: data.observations.map((row, index) => ({ ...row, origin: index ? "INTENTIONAL_CHANGE" : "SOURCE_RUNTIME" })) };
  result = compareSemanticObservations(plan, validateSemanticBaseline(plan, mixed), outcomes(plan, 10));
  assert.equal(result.sourceRuntimeParity.denominator, 1); assert.equal(result.sourceRuntimeParity.unobservedCases, plan.cases.length - 1);
});
test("counterexamples expose bounded JSON pointers and redact sensitive previews", () => {
  const plan = planSemantics(profile()), expected = { "a/b~c": [{ password: "source-sensitive-value", visible: "x".repeat(1000) }] };
  const actual = { "a/b~c": [{ password: "target-sensitive-value", visible: "y".repeat(1000) }] };
  const result = compareSemanticObservations(plan, baseline(plan, expected), outcomes(plan, actual));
  assert.equal(result.counterexamples[0].pointer, "/a~1b~0c/0/password");
  assert.equal(result.counterexamples[0].expected.preview, '"[REDACTED]"');
  assert.equal(result.counterexamples[0].actual.preview, '"[REDACTED]"');
  assert(!JSON.stringify(result).includes("source-sensitive-value"));
  const long = compareSemanticObservations(plan, baseline(plan, "x".repeat(1000)), outcomes(plan, "y".repeat(1000)));
  assert.equal(long.counterexamples[0].expected.preview.length, 320);
  const missing = compareSemanticObservations(plan, baseline(plan, { key: 1 }), outcomes(plan, {}));
  assert.equal(missing.counterexamples[0].pointer, "/key"); assert.equal(missing.counterexamples[0].actual.present, false);
  const parentSecret = compareSemanticObservations(plan, baseline(plan, { credentials: { value: "before" } }), outcomes(plan, { credentials: { value: "after" } }));
  assert.equal(parentSecret.counterexamples[0].actual.preview, '"[REDACTED]"');
});
test("large failure sets retain all counts while bounding counterexamples", () => {
  const input = profile();
  input.facts = Array.from({ length: 101 }, (_, index) => ({ ...input.facts[0], id: `configuration-${index}` }));
  const plan = planSemantics(input), result = compareSemanticObservations(plan, baseline(plan, 1), outcomes(plan, 0));
  assert.equal(result.total, 202); assert.equal(result.counts.FAILED, 202);
  assert.equal(result.counterexamples.length, 100); assert.equal(result.counterexamplesTruncated, true);
});
