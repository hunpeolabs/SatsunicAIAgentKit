import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { saveHostWorkResult, readHostWorkResult } from "../src/host-work-bridge.mjs";

const argv = ["chats", "status"];
const result = value => ({ code: 0, lines: [JSON.stringify({ status: value })] });
function fixture(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "aak-host-receipt-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q"], { cwd: root });
  saveHostWorkResult(root, "receipt-owner", argv, result("INITIAL"));
  const directory = path.join(root, ".git", "ai-agent-kit", "chat-work");
  const file = path.join(directory, fs.readdirSync(directory).find(name => name.endsWith(".json")));
  return { root, file };
}

test("receipt TTL observes the completed read while explicit clock boundaries remain exact", t => {
  const { root } = fixture(t), native = fs.realpathSync.native, now = Date.now;
  let clock = now(), wrote = false, receipt;
  Date.now = () => clock;
  fs.realpathSync.native = function(...args) {
    if (!wrote) { wrote = true; clock++; saveHostWorkResult(root, "receipt-owner", argv, result("CONCURRENT")); }
    return native(...args);
  };
  try { receipt = readHostWorkResult(root, "receipt-owner", argv); }
  finally { fs.realpathSync.native = native; Date.now = now; }
  assert.equal(receipt.lines[0], result("CONCURRENT").lines[0]);
  assert.equal(readHostWorkResult(root, "receipt-owner", argv, clock - 1), null);
  assert.ok(readHostWorkResult(root, "receipt-owner", argv, clock + 30000));
  assert.equal(readHostWorkResult(root, "receipt-owner", argv, clock + 30001), null);
  for (const invalid of [-1, NaN, Infinity, null, "1"]) assert.throws(() => readHostWorkResult(root, "receipt-owner", argv, invalid), /Invalid host work observation time/);
});

for (const phase of ["before open", "after open"]) test(`receipt reader retries a genuine atomic writer ${phase}`, t => {
  const { root, file } = fixture(t), open = fs.openSync;
  let reads = 0, blocked;
  fs.openSync = function(value, ...args) {
    if (value !== file) return open(value, ...args);
    reads++;
    if (reads === 1 && phase === "before open") saveHostWorkResult(root, "receipt-owner", argv, result("REPLACED"));
    const fd = open(value, ...args);
    if (reads === 1 && phase === "after open") {
      try { saveHostWorkResult(root, "receipt-owner", argv, result("REPLACED")); }
      catch (error) {
        // This synchronous fixture keeps the descriptor open throughout the
        // writer's bounded retries. Windows may deny replacement until close;
        // both the original receipt and the later publication must stay valid.
        if (process.platform !== "win32" || !["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
        blocked = error;
      }
    }
    return fd;
  };
  let receipt;
  try { receipt = readHostWorkResult(root, "receipt-owner", argv); }
  finally { fs.openSync = open; }
  assert.equal(receipt.lines[0], result(blocked ? "INITIAL" : "REPLACED").lines[0]);
  assert.equal(reads, blocked ? 1 : 2);
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter(name => name.endsWith(".tmp")), []);
  if (blocked) {
    saveHostWorkResult(root, "receipt-owner", argv, result("AFTER_CLOSE"));
    assert.equal(readHostWorkResult(root, "receipt-owner", argv).lines[0], result("AFTER_CLOSE").lines[0]);
  }
});

test("receipt writers bound Windows sharing retries and preserve the previous receipt on failure", t => {
  const { root, file } = fixture(t), rename = fs.renameSync;
  const publish = (status, deps) => saveHostWorkResult(root, "receipt-owner", argv, result(status), deps);
  const observe = () => JSON.parse(readHostWorkResult(root, "receipt-owner", argv).lines[0]).status;
  const waits = []; let attempts = 0;
  publish("AFTER_CONTENTION", { platform: "win32", wait: ms => waits.push(ms), renameSync: (...args) => {
    if (++attempts < 3) throw Object.assign(new Error("reader holds destination"), { code: "EPERM" });
    return rename(...args);
  } });
  assert.equal(attempts, 3); assert.deepEqual(waits, [50, 50]); assert.equal(observe(), "AFTER_CONTENTION");
  for (const [platform, code, count] of [["win32", "EBUSY", 21], ["win32", "EIO", 1], ["linux", "EPERM", 1]]) {
    attempts = 0; waits.length = 0;
    const error = Object.assign(new Error("replacement denied"), { code });
    assert.throws(() => publish("MUST_NOT_REPLACE", { platform, wait: ms => waits.push(ms), renameSync: () => { attempts++; throw error; } }), value => value === error);
    assert.equal(attempts, count); assert.equal(waits.length, count - 1);
    assert.equal(waits.reduce((sum, ms) => sum + ms, 0), (count - 1) * 50);
    assert.equal(observe(), "AFTER_CONTENTION");
    assert.deepEqual(fs.readdirSync(path.dirname(file)).filter(name => name.endsWith(".tmp")), []);
  }
});

test("receipt publication retains both replacement and temporary-cleanup failures", t => {
  const { root, file } = fixture(t), unlink = fs.unlinkSync;
  const replacement = Object.assign(new Error("replacement denied"), { code: "EBUSY" });
  const cleanup = Object.assign(new Error("temporary cleanup denied"), { code: "EACCES" });
  let retained;
  fs.unlinkSync = function(value, ...args) {
    if (value.startsWith(`${file}.`) && value.endsWith(".tmp")) { retained = value; throw cleanup; }
    return unlink(value, ...args);
  };
  try {
    assert.throws(() => saveHostWorkResult(root, "receipt-owner", argv, result("MUST_NOT_REPLACE"), {
      platform: "win32", wait: () => {}, renameSync: () => { throw replacement; }
    }), error => error instanceof AggregateError && error.cause === replacement && error.errors[0] === replacement && error.errors[1] === cleanup);
  } finally { fs.unlinkSync = unlink; }
  assert.equal(readHostWorkResult(root, "receipt-owner", argv).lines[0], result("INITIAL").lines[0]);
  assert.ok(retained && fs.existsSync(retained));
  unlink(retained);
});

test("receipt replacement retries stop after three changing regular files", t => {
  const { root, file } = fixture(t), open = fs.openSync;
  let reads = 0;
  fs.openSync = function(value, ...args) {
    if (value === file) { reads++; saveHostWorkResult(root, "receipt-owner", argv, result(`REPLACED-${reads}`)); }
    return open(value, ...args);
  };
  try { assert.throws(() => readHostWorkResult(root, "receipt-owner", argv), /changed during atomic replacement/); }
  finally { fs.openSync = open; }
  assert.equal(reads, 3);
});

for (const kind of ["symlink", "hardlink", "oversize", "timestamp"]) test(`unsafe ${kind} receipts fail without replacement retries`, { skip: kind === "symlink" && process.platform === "win32" }, t => {
  const { root, file } = fixture(t), open = fs.openSync;
  if (kind === "symlink") { const outside = path.join(root, "outside.json"); fs.renameSync(file, outside); fs.symlinkSync(outside, file); }
  if (kind === "hardlink") fs.linkSync(file, path.join(root, "outside.json"));
  if (kind === "oversize") fs.writeFileSync(file, "x".repeat(65537));
  if (kind === "timestamp") { const receipt = JSON.parse(fs.readFileSync(file, "utf8")); receipt.issued_at = "not a timestamp"; fs.writeFileSync(file, JSON.stringify(receipt)); }
  let reads = 0;
  fs.openSync = function(value, ...args) { if (value === file) reads++; return open(value, ...args); };
  try { assert.throws(() => readHostWorkResult(root, "receipt-owner", argv), /Unsafe host work result|Invalid host work result/); }
  finally { fs.openSync = open; }
  assert.equal(reads, kind === "timestamp" ? 1 : 0);
});
