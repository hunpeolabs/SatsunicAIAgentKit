// Conservative planning over agent-extracted facts. This is not a metamodel parser
// or an attestation that the supplied graph contains the entire application.
import { hash } from "../mendix/project.mjs";

const fail = message => { throw new Error(`Migration analysis: ${message}`); };
const text = (value, label) => { if (typeof value !== "string" || !value.trim() || value.length > 8000 || value.includes("\0")) fail(`invalid ${label}`); };
function rows(value, label, max) {
  if (!Array.isArray(value) || value.length > max) fail(`invalid or oversized ${label}`);
  return value;
}
function index(value, label, max) {
  const map = new Map();
  for (const row of rows(value, label, max)) {
    text(row?.id, `${label} id`);
    if (map.has(row.id)) fail(`duplicate ${label} id: ${row.id}`);
    map.set(row.id, row);
  }
  return map;
}
const coverageKeys = ["inventory", "entrypoints", "references", "dynamic"];
const edgeKinds = new Set(["CALL", "DATA", "PAGE", "EVENT", "SCHEDULE", "SECURITY", "INTEGRATION", "CUSTOM", "DYNAMIC"]);

export function analyzeGraph(input, validateEvidence = () => {}) {
  if (input?.schema !== 1 || !/^[a-f0-9]{64}$/.test(input.sourceRevision ?? "")) fail("invalid schema or source revision");
  const sources = value => {
    if (!rows(value, "source evidence", 100).length) fail("facts require source evidence");
    for (const ref of value) { text(ref, "evidence reference"); validateEvidence(ref); }
  };
  for (const key of coverageKeys) {
    const item = input.coverage?.[key];
    if (!["COMPLETE", "PARTIAL", "UNKNOWN"].includes(item?.status)) fail(`missing ${key} coverage`);
    text(item.reason, `${key} coverage rationale`); sources(item.sources);
  }
  const nodes = index(input.nodes, "node", 10000);
  if (!nodes.size) fail("empty graph is unknown, not complete");
  const adjacent = new Map([...nodes.keys()].map(id => [id, []]));
  const obligations = new Set();
  for (const node of nodes.values()) {
    text(node.kind, "node kind"); sources(node.sources);
    if (typeof node.entrypoint !== "boolean" || !["KEEP", "DROP", "REVIEW"].includes(node.disposition)) fail(`invalid disposition or entrypoint: ${node.id}`);
    text(node.reason, "decision rationale");
    for (const obligation of rows(node.obligations, "obligations", 100)) {
      text(obligation.id, "obligation id"); text(obligation.summary, "obligation summary");
      if (obligations.has(obligation.id)) fail(`duplicate obligation: ${obligation.id}`);
      obligations.add(obligation.id);
      if (!rows(obligation.features, "obligation features", 100).length || !rows(obligation.cases, "obligation cases", 100).length) fail(`unmapped obligation: ${obligation.id}`);
      if (new Set(obligation.features).size !== obligation.features.length || new Set(obligation.cases).size !== obligation.cases.length) fail(`duplicate feature/case: ${obligation.id}`);
      for (const feature of obligation.features) text(feature, "feature id");
      for (const testCase of obligation.cases) text(testCase, "case requirement");
    }
  }
  const roots = [...nodes.values()].filter(n => n.entrypoint).map(n => n.id);
  if (!roots.length) fail("no observed entrypoints; inspect navigation, startup, events, jobs and published APIs");
  const edges = rows(input.edges, "edges", 50000), edgeIds = new Set();
  for (const edge of edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to) || !edgeKinds.has(edge.kind)) fail("invalid edge endpoint or kind");
    sources(edge.sources);
    const id = JSON.stringify([edge.from, edge.to, edge.kind]);
    if (edgeIds.has(id)) fail("duplicate edge");
    edgeIds.add(id); adjacent.get(edge.from).push(edge.to);
  }
  const unknowns = index(input.unknowns, "unknown", 1000);
  for (const unknown of unknowns.values()) {
    text(unknown.description, "unknown description"); text(unknown.nextEvidence, "next evidence"); sources(unknown.sources);
    if (!["OPEN", "RESOLVED"].includes(unknown.status)) fail("invalid unknown status");
    for (const id of rows(unknown.affects, "unknown scope", 10000)) if (!nodes.has(id)) fail(`unknown scope node: ${id}`);
  }
  const reached = new Map(roots.map(id => [id, null])), queue = [...roots];
  for (let i = 0; i < queue.length; i++) for (const id of adjacent.get(queue[i])) if (!reached.has(id)) { reached.set(id, queue[i]); queue.push(id); }
  const complete = coverageKeys.every(key => input.coverage[key].status === "COMPLETE");
  const openUnknowns = [...unknowns.values()].filter(u => u.status === "OPEN").map(u => u.id);
  const blockers = [];
  if (!complete) blockers.push("INCOMPLETE_DISCOVERY");
  if (openUnknowns.length) blockers.push("RESIDUAL_UNKNOWNS");
  const decisions = [...nodes.values()].map(node => {
    const reachable = reached.has(node.id);
    const classification = reachable ? "REQUIRED" : complete && !openUnknowns.length ? "EXCLUSION_CANDIDATE" : "UNKNOWN";
    if (node.disposition === "REVIEW") blockers.push(`DECISION_REQUIRED:${node.id}`);
    if (node.disposition === "DROP" && classification !== "EXCLUSION_CANDIDATE") blockers.push(`UNSAFE_EXCLUSION:${node.id}`);
    if (node.disposition === "KEEP" && !node.obligations.length) blockers.push(`OBLIGATION_REQUIRED:${node.id}`);
    return { id: node.id, classification, disposition: node.disposition, predecessor: reached.get(node.id) ?? null, obligations: node.obligations };
  });
  return { schema: 1, digest: hash(JSON.stringify(input)), sourceRevision: input.sourceRevision, status: blockers.length ? "NEEDS_REVIEW" : "READY_FOR_DESIGN", blockers, coverage: input.coverage,
    counts: { nodes: nodes.size, edges: edges.length, entrypoints: roots.length, reachable: reached.size, obligations: obligations.size }, openUnknowns, decisions,
    limitations: ["Graph and coverage declarations are agent-authored from cited reads; hashes detect changes, not completeness or truth", "Static reachability does not prove runtime equivalence; exclusion candidates require reviewed rationale", "READY_FOR_DESIGN is not migration completion or independent review"] };
}

export function obligationRequirements(analysis) {
  if (!analysis) return [];
  const report = analyzeGraph(analysis);
  return report.decisions.filter(node => node.disposition === "KEEP").flatMap(node => node.obligations.flatMap(obligation => obligation.cases.map(testCase => ({ id: obligation.id, case: testCase, features: obligation.features }))));
}

export function collectObligationProof(report, check, requirements) {
  if (check.category !== "behavior") return [];
  const required = new Map(requirements.map(row => [JSON.stringify([row.id, row.case]), row]));
  const seen = new Set(), proofs = [];
  for (const proof of rows(report?.obligations ?? [], "executed obligation results", 10000)) {
    const key = JSON.stringify([proof?.id, proof?.case]), requirement = required.get(key);
    if (!requirement || seen.has(key) || proof.status !== "PASSED" || requirement.features.some(id => !check.features.includes(id))) fail("invalid, duplicate, failed or incorrectly scoped obligation result");
    seen.add(key); proofs.push(key);
  }
  if (proofs.length > report.assertions) fail("obligation cases exceed executed assertions");
  return proofs;
}

export function analysisView(report, { kind = "summary", offset = 0, limit = 25, node } = {}) {
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) fail("invalid view page (limit 1-100)");
  if (kind === "trace") {
    const result = report.decisions.find(row => row.id === node);
    if (!result) fail("unknown trace node");
    const indexed = new Map(report.decisions.map(row => [row.id, row])), trace = [];
    if (result.classification === "REQUIRED") { let id = result.id; while (id !== null) { trace.push(id); id = indexed.get(id).predecessor; } trace.reverse(); }
    return { digest: report.digest, sourceRevision: report.sourceRevision, id: result.id, classification: result.classification, disposition: result.disposition, trace: trace.slice(offset, offset + limit), totalTraceNodes: trace.length, nextOffset: offset + limit < trace.length ? offset + limit : null, obligationCount: result.obligations.length, limitations: report.limitations };
  }
  if (kind === "nodes") return { digest: report.digest, sourceRevision: report.sourceRevision, rows: report.decisions.slice(offset, offset + limit).map(({ obligations, ...row }) => ({ ...row, obligationCount: obligations.length })), total: report.decisions.length, nextOffset: offset + limit < report.decisions.length ? offset + limit : null, limitations: report.limitations };
  if (kind === "obligations") {
    const result = report.decisions.find(row => row.id === node);
    if (!result) fail("unknown obligation node");
    return { digest: report.digest, sourceRevision: report.sourceRevision, rows: result.obligations.slice(offset, offset + limit), total: result.obligations.length, nextOffset: offset + limit < result.obligations.length ? offset + limit : null, limitations: report.limitations };
  }
  if (kind !== "summary") fail("view must be summary, nodes, obligations or trace");
  const { decisions, ...summary } = report;
  return { ...summary, blockers: report.blockers.slice(offset, offset + limit), blockerCount: report.blockers.length, nextBlockerOffset: report.blockers.length > offset + limit ? offset + limit : null };
}
