import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { persistChatCoordinationReport } from "../src/chat-coordination-report.mjs";

test("large coordination reports reconstruct exact Unicode data through bounded owned pages", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-coordination-report-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const report = { status: "INSPECTION_REQUIRED", merge_ready: false, diagnostic: "Việt Nam 🚀\n\"\\".repeat(160_000), results: [{ status: "CHECKS_FAILED", exit_code: 7 }] };
  const saved = persistChatCoordinationReport({ target: root, id: "TASK", report });
  assert.equal(saved.details_format, "paged-json");
  const manifest = JSON.parse(fs.readFileSync(saved.details_path));
  const hash = body => crypto.createHash("sha256").update(body).digest("hex");
  const chunks = manifest.parts.map(part => {
    const file = path.join(path.dirname(saved.details_path), part.file);
    assert.ok(fs.statSync(file).size < 2 * 1024 * 1024);
    const data = Buffer.from(JSON.parse(fs.readFileSync(file)).data);
    assert.equal(data.length, part.bytes); assert.equal(hash(data), part.sha256);
    return data;
  });
  const body = Buffer.concat(chunks);
  assert.equal(body.length, manifest.bytes); assert.equal(hash(body), saved.sha256);
  assert.deepEqual(JSON.parse(body), report);
  assert.deepEqual(persistChatCoordinationReport({ target: root, id: "TASK", report }), saved);
  const small = persistChatCoordinationReport({ target: root, id: "SMALL", report: { status: "CURRENT", merge_ready: true } });
  assert.equal(small.details_format, "json"); assert.equal(JSON.parse(fs.readFileSync(small.details_path)).merge_ready, true);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "aak-coordination-report-outside-"));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.symlinkSync(outside, path.join(path.dirname(small.details_path), `ESCAPE-${saved.sha256}`), "dir");
  assert.throws(() => persistChatCoordinationReport({ target: root, id: "ESCAPE", report }), /[Ss]ymbolic|symlink/);
  assert.deepEqual(fs.readdirSync(outside), []);
});
