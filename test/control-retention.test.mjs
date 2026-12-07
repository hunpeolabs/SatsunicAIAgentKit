import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import Database from "better-sqlite3";
import { TeamControlStore } from "../src/team-control-store.mjs";
import { installVerificationPolicy, loadVerificationPolicy } from "../src/verification.mjs";
import { controlEvents } from "../src/managed-control.mjs";
import { deliveryDigest } from "../src/delivery-evidence.mjs";

test("50k-event retention preserves policy, historical ownership and in-flight authority with an intact physical chain", t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "aak-control-retention-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.mkdirSync(path.join(root, ".ai"));
  const policy = { schema_version: 1, review_required: false, checks: [{ id: "behavior", kind: "test", command: process.execPath, args: ["-e", "process.exit(0)"], parser: "exit", timeout_ms: 5000, tool_version: process.version, required: true, commit: true }] };
  fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify(policy));
  installVerificationPolicy({ target: root });
  const store = new TeamControlStore({ target: root });
  const file = store.location.database_file;
  let earlyBinding;
  store.mutate(snapshot => {
    earlyBinding = store.appendEvent(snapshot, "chat.binding", { root, task_id: "A", session_key: "session" });
    store.appendEvent(snapshot, "chat.workspace", { workspace: { origin_root: root, task_id: "A", session_key: "session", branch: "chat-A" } });
    store.appendEvent(snapshot, "chat.session", { root, task_id: "A", session_key: "session", status: "ACTIVE" });
    store.appendEvent(snapshot, "chat.session", { root, task_id: "A", session_key: "session", status: "COMPLETE" });
    store.appendEvent(snapshot, "chat.binding", { root, task_id: "B", session_key: "session" });
    store.appendEvent(snapshot, "chat.session", { root, task_id: "B", session_key: "session", status: "ACTIVE" });
    store.appendEvent(snapshot, "delivery.unit", { task_id: "A", unit: { task_id: "A", id: "change", branch: "chat-A", status: "PR_OPEN" } });
    store.appendEvent(snapshot, "delivery.authorization", { task_id: "A", unit_ids: ["change"], operations: ["push", "draft-pr"], repository: "example/repo" });
    store.appendEvent(snapshot, "delivery.lease", { task_id: "A", unit_id: "change", status: "ACTIVE", pid: 999999 });
    store.appendEvent(snapshot, "runner.turn", { task_id: "A", number: 1 });
    store.appendEvent(snapshot, "runner.turn", { task_id: "A", number: 2 });
    store.appendEvent(snapshot, "runner.state", { task_id: "A", status: "READY" });
    store.appendEvent(snapshot, "decision.request", { task_id: "A", request_id: "request", request_hash: "request-hash" });
    store.appendEvent(snapshot, "decision.resolved", { task_id: "A", request_id: "request", request_hash: "request-hash", response_id: "original-response", principal: "approver" });
    store.appendEvent(snapshot, "verification.execution", { task_id: "A", check_id: "behavior", receipt_hash: "receipt", record_digest: "proof" });
    store.appendEvent(snapshot, "recovery.issue", { task_id: "A", issue: { issue_id: "issue", status: "RCA_REQUIRED", attempts: [1, 2] } });
    store.appendEvent(snapshot, "future.authority.type", { scope: "unknown authority must survive" });
    for (let index = 0; index < 50_050; index++) store.appendEvent(snapshot, "chat.stop", { task_id: `history-${index}`, status: "PASSED" });
  });
  const snapshot = store.inspect();
  assert.deepEqual(snapshot.events.find(event => event.event_hash === earlyBinding.event_hash), earlyBinding);
  assert.equal(snapshot.events.filter(event => event.type === "chat.session" && event.task_id === "A").at(-1).status, "COMPLETE");
  assert.equal(snapshot.events.filter(event => event.type === "chat.session").at(-1).task_id, "B");
  for (const type of ["verification.policy", "chat.workspace", "chat.binding", "delivery.unit", "delivery.authorization", "delivery.lease", "decision.request", "decision.resolved", "verification.execution", "recovery.issue", "future.authority.type"]) assert.ok(snapshot.events.some(event => event.type === type), `${type} retained`);
  assert.equal(snapshot.events.filter(event => event.type === "runner.turn").length, 2);
  assert.equal(snapshot.events.find(event => event.type === "runner.state").status, "READY");
  assert.equal(snapshot.events.find(event => event.type === "decision.resolved").response_id, "original-response");
  const checkpoint = snapshot.events.find(event => event.type === "CONTROL_RETENTION_CHECKPOINT");
  assert.ok(checkpoint); assert.ok(checkpoint.through_sequence > earlyBinding.sequence);
  assert.throws(() => store.mutate(current => { current.events.find(event => event.type === "chat.binding").task_id = "STOLEN"; }), /hash|Immutable/);
  assert.throws(() => store.mutate(current => {
    const event = current.events.find(item => item.type === "chat.binding"); event.task_id = "REHASHED-THEFT";
    const record = { ...event }; delete record.event_hash; event.event_hash = deliveryDigest(record);
  }), /Immutable control event hash changed/);
  assert.throws(() => store.mutate(current => store.appendEvent(current, "CONTROL_RETENTION_CHECKPOINT", {})), /store-owned/);
  store.mutate(current => {
    for (let index = 0; index < 25_050; index++) store.appendEvent(current, "chat.stop", { task_id: `more-${index}`, status: "PASSED" });
  });
  const repeated = store.inspect();
  assert.equal(repeated.events.filter(event => event.type === "CONTROL_RETENTION_CHECKPOINT").length, 1);
  assert.equal(repeated.events.find(event => event.type === "chat.binding" && event.task_id === "A").event_hash, earlyBinding.event_hash);
  assert.equal(repeated.events.filter(event => event.type === "runner.turn").length, 2);
  store.close();
  assert.equal(loadVerificationPolicy(root).checks[0].id, "behavior");
  assert.equal(controlEvents(root, "chat.binding").find(event => event.task_id === "A").session_key, "session");
  const database = new Database(file);
  const physical = database.prepare("SELECT sequence, previous_hash, event_hash, record_json FROM events ORDER BY sequence").all();
  assert.equal(database.pragma("user_version", { simple: true }), 2, "schema-1 readers must reject checkpoint stores");
  assert.ok(physical.length <= 50_000); assert.ok(physical.length < 30_000);
  for (let index = 1; index < physical.length; index++) assert.equal(physical[index].previous_hash, physical[index - 1].event_hash);
  const currentCheckpoint = repeated.events.find(event => event.type === "CONTROL_RETENTION_CHECKPOINT");
  assert.equal(physical[0].previous_hash, currentCheckpoint.through_hash);
  const stored = physical.find(row => JSON.parse(row.record_json).type === "CONTROL_RETENTION_CHECKPOINT");
  const tampered = JSON.parse(stored.record_json); tampered.retained_events[0].event_hash = "0".repeat(64);
  const copy = { ...tampered }; delete copy.event_hash; tampered.event_hash = deliveryDigest(copy);
  database.prepare("UPDATE events SET event_hash=?, record_json=? WHERE sequence=?").run(tampered.event_hash, JSON.stringify(tampered), stored.sequence);
  let priorHash = tampered.event_hash;
  for (const row of physical.filter(row => row.sequence > stored.sequence)) {
    const event = JSON.parse(row.record_json); event.previous_hash = priorHash;
    const original = { ...event }; delete original.event_hash; event.event_hash = deliveryDigest(original);
    database.prepare("UPDATE events SET previous_hash=?, event_hash=?, record_json=? WHERE sequence=?").run(event.previous_hash, event.event_hash, JSON.stringify(event), event.sequence);
    priorHash = event.event_hash;
  }
  // Rehashing the enclosing checkpoint cannot launder a broken original receipt.
  database.close();
  const reader = new TeamControlStore({ target: root });
  try { assert.throws(() => reader.inspect(), /Retained control event hash mismatch/); }
  finally { reader.close(); }
});
