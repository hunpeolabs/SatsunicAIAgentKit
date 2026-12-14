import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const root = path.resolve(process.argv[2]);
const output = path.resolve(process.argv[3]);
const { SEMANTIC_DOMAINS, planSemantics, validateSemanticBaseline, compareSemanticObservations } = await import(pathToFileURL(path.join(root, "mendix-migrate/semantics.mjs")));
const source = ".ai-agent-kit/mendix-migrate/reads/" + "b".repeat(64) + ".json";
const input = { schema: 1, sourceRevision: "a".repeat(64), coverage: Object.fromEntries(Object.keys(SEMANTIC_DOMAINS).map(key => [key, { status: key === "integer" ? "COMPLETE" : "NOT_APPLICABLE", reason: "Synthetic exact-digits fixture, not an observed Mendix application", sources: [source] }])), facts: [{ id: "long64", domain: "integer", owner: "Fixture.Long", features: ["long"], sources: [source], settings: { bits: 64, transport: "decimal strings outside safe integer range" } }] };
const plan = planSemantics(input);
const baseline = (value, comparison = "EXACT") => validateSemanticBaseline(plan, { schema: 1, planDigest: plan.digest, observations: plan.cases.map(row => ({ id: row.id, origin: "MODEL_DERIVED", expected: value, comparison, sources: [source], reason: "Synthetic module behavior qualification" })) });
const outcomes = value => plan.cases.map(row => ({ id: row.id, actual: value }));
let assertions = 0;
const check = (condition, message) => { assertions++; assert(condition, message); };
const reject = (action, message) => { assertions++; assert.throws(action, /unsafe integer/, message); };
reject(() => baseline(JSON.parse("9007199254740993")), "rounded positive Long must not become an expected value");
reject(() => baseline(JSON.parse("-9007199254740993")), "rounded negative Long must not become an expected value");
reject(() => compareSemanticObservations(plan, baseline(1), outcomes(JSON.parse("9007199254740993"))), "unsafe actual number must not compare as passed");
reject(() => baseline({ nested: JSON.parse("9223372036854775807") }), "nested unsafe numbers must reject too");
const unsafeProfile = structuredClone(input); unsafeProfile.facts[0].settings.maximum = JSON.parse("9223372036854775807");
reject(() => planSemantics(unsafeProfile), "source metadata must preserve exact digits too");
for (const value of [Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, 0.5]) check(compareSemanticObservations(plan, baseline(value), outcomes(value)).status === "PASSED", "ordinary finite JSON numbers remain supported");
for (const comparison of ["EXACT", "DECIMAL"]) {
  const result = compareSemanticObservations(plan, baseline("9007199254740993", comparison), outcomes("9007199254740992"));
  check(result.counts.FAILED === plan.cases.length, `${comparison} must distinguish adjacent Long digits`);
}
for (const value of ["9223372036854775807", "-9223372036854775808"]) check(compareSemanticObservations(plan, baseline(value, "DECIMAL"), outcomes(value)).status === "PASSED", "signed64 extrema strings compare without floating conversion");
const result = compareSemanticObservations(plan, baseline("9223372036854775807", "DECIMAL"), outcomes("9223372036854775807"));
check(result.sourceRuntimeParity.status === "UNVERIFIED", "module test must not claim observed Mendix runtime equivalence");
const report = { schema: 1, status: "PASSED", assertions, failures: 0, qualification: "SYNTHETIC_MODULE_GUARD_NOT_APP_MIGRATION", node: process.version, moduleRoot: root };
fs.writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report));
