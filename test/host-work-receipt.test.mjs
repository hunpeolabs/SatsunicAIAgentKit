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
  let reads = 0;
  fs.openSync = function(value, ...args) {
    if (value !== file) return open(value, ...args);
    reads++;
    if (reads === 1 && phase === "before open") saveHostWorkResult(root, "receipt-owner", argv, result("REPLACED"));
    const fd = open(value, ...args);
    if (reads === 1 && phase === "after open") saveHostWorkResult(root, "receipt-owner", argv, result("REPLACED"));
    return fd;
  };
  let receipt;
  try { receipt = readHostWorkResult(root, "receipt-owner", argv); }
  finally { fs.openSync = open; }
  assert.equal(receipt.lines[0], result("REPLACED").lines[0]);
  assert.equal(reads, 2);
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
