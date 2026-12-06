import test from "node:test";
import assert from "node:assert/strict";
import { analyzeGraph, analysisView, obligationRequirements, collectObligationProof } from "../src/mendix-migrate/analysis.mjs";
import { graph } from "./fixtures/mendix-migrate/analysis.mjs";

const fixture = () => graph("a".repeat(64), ".ai-agent-kit/mendix-migrate/reads/" + "b".repeat(64) + ".json");
test("trace includes page actions, event roots and cycles without removing reachable code", () => {
  const input = fixture(); input.edges.push({ ...input.edges[0], from: "Orders.Save", to: "Orders.Page", kind: "EVENT" });
  const result = analyzeGraph(input);
  assert.equal(result.status, "READY_FOR_DESIGN");
  assert.deepEqual(analysisView(result, { kind: "trace", node: "Orders.Save" }).trace, ["Orders.Page", "Orders.Save"]);
  input.nodes[1].disposition = "DROP";
  assert(analyzeGraph(input).blockers.includes("UNSAFE_EXCLUSION:Orders.Save"));
  input.nodes[2].entrypoint = true;
  assert(analyzeGraph(input).blockers.includes("UNSAFE_EXCLUSION:Orders.Legacy"));
});
test("case proof requires exact obligation identity, scope, success and actual assertion counts", () => {
  const requirements = obligationRequirements(fixture());
  const proof = { id: "create-order", case: "positive", status: "PASSED" }, check = { category: "behavior", features: ["orders"] };
  assert.equal(collectObligationProof({ assertions: 1, obligations: [proof] }, check, requirements).length, 1);
  assert.deepEqual(collectObligationProof({ assertions: 1 }, check, requirements), []);
  for (const row of [{ ...proof, id: "invented" }, { ...proof, case: "invented" }, { ...proof, status: "FAILED" }]) assert.throws(() => collectObligationProof({ assertions: 1, obligations: [row] }, check, requirements), /invalid/);
  assert.throws(() => collectObligationProof({ assertions: 2, obligations: [proof, proof] }, check, requirements), /duplicate/);
  assert.throws(() => collectObligationProof({ assertions: 1, obligations: [proof] }, { ...check, features: [] }, requirements), /scoped/);
  assert.throws(() => collectObligationProof({ assertions: 0, obligations: [proof] }, check, requirements), /assertions/);
  assert.deepEqual(collectObligationProof({ assertions: 1, obligations: [proof] }, { ...check, category: "build" }, requirements), []);
});
test("partial discovery and dynamic unknowns cannot justify exclusions", () => {
  for (const key of ["inventory", "entrypoints", "references", "dynamic"]) {
    const input = fixture(); input.coverage[key].status = "PARTIAL";
    assert(analyzeGraph(input).blockers.includes("UNSAFE_EXCLUSION:Orders.Legacy"));
  }
  const input = fixture(); input.unknowns.push({ id: "reflection", description: "Dynamic Java dispatch may invoke legacy flow", affects: ["Orders.Save"], status: "OPEN", sources: input.nodes[0].sources, nextEvidence: "Inspect dynamic action names and controlled runtime capture" });
  assert.equal(analyzeGraph(input).decisions[2].classification, "UNKNOWN");
  input.unknowns[0].status = "RESOLVED";
  assert.equal(analyzeGraph(input).status, "READY_FOR_DESIGN");
});
test("empty or malformed graphs, dangling facts and duplicate identities are rejected", () => {
  for (const mutate of [g => { g.nodes = []; }, g => { g.nodes.forEach(n => n.entrypoint = false); }, g => { g.nodes.push(g.nodes[0]); }, g => { g.edges[0].to = "missing"; }, g => { g.edges.push(g.edges[0]); }, g => { g.nodes[0].sources = []; }, g => { g.nodes[1].obligations[0].id = "create-order"; }, g => { g.unknowns = [{ id: "x", description: "unknown", status: "OPEN", affects: ["missing"], sources: g.nodes[0].sources, nextEvidence: "Inspect" }]; }]) {
    const input = fixture(); mutate(input); assert.throws(() => analyzeGraph(input), /Migration analysis/);
  }
});
test("required semantics need mapped obligations and evidence validation is delegated to bound task", () => {
  const input = fixture(); input.nodes[0].obligations = [];
  assert(analyzeGraph(input).blockers.includes("OBLIGATION_REQUIRED:Orders.Page"));
  assert.throws(() => analyzeGraph(fixture(), () => { throw Error("stale source read"); }), /stale source read/);
  input.nodes[1].disposition = "REVIEW";
  assert(analyzeGraph(input).blockers.includes("DECISION_REQUIRED:Orders.Save"));
});
test("retained node pages are bounded and trace never invents a route to unreachable code", () => {
  const result = analyzeGraph(fixture());
  const first = analysisView(result, { kind: "nodes", limit: 2 });
  assert.equal(first.rows.length, 2); assert.equal(first.nextOffset, 2);
  assert.equal(analysisView(result, { kind: "nodes", offset: 2, limit: 2 }).nextOffset, null);
  assert.deepEqual(analysisView(result, { kind: "trace", node: "Orders.Legacy" }).trace, []);
  assert.throws(() => analysisView(result, { limit: 101 }), /limit/);
  assert.throws(() => analysisView(result, { kind: "trace", node: "missing" }), /unknown/);
});

test("long feature traces page without materializing a quadratic set of full paths", () => {
  const input=fixture();input.nodes=[input.nodes[0]];input.edges=[];
  for(let n=1;n<=1000;n++){
    input.nodes.push({...input.nodes[0],id:'chain.'+n,entrypoint:false,obligations:[{id:'chain.'+n,summary:'Retain chained behavior',features:['orders'],cases:['positive']}]});
    input.edges.push({from:n===1?'Orders.Page':'chain.'+(n-1),to:'chain.'+n,kind:'CALL',sources:input.nodes[0].sources});
  }
  const result=analyzeGraph(input),page=analysisView(result,{kind:'trace',node:'chain.1000',limit:1});
  assert.equal(page.trace.length,1);assert.equal(page.totalTraceNodes,1001);assert.equal(page.nextOffset,1);
  assert.equal(analysisView(result,{kind:'trace',node:'chain.1000',offset:1000,limit:1}).trace[0],'chain.1000');
  assert.equal(analysisView(result,{kind:'nodes',limit:1}).rows[0].obligations,undefined);
  assert.equal(analysisView(result,{kind:'obligations',node:'Orders.Page',limit:1}).rows.length,1);
});
