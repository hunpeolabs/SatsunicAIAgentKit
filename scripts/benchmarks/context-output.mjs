import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { createTask } from "../../src/governed-runtime.mjs";
import { startChatSession, bindChatTask } from "../../src/chat-session.mjs";
import { presentOutput, storeOutput, readOutput, searchOutput, outputStats } from "../../src/context-output.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-output-bench-"));
try {
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\n");
  createTask({ target: root, id: "BENCH", goal: "Read exact fixture output", acceptanceCriteria: ["Retain required facts"], orchestrate: false });
  bindChatTask({ target: root, id: "BENCH", session: startChatSession({ target: root, adapter: "codex", sessionId: "bench" }) });
  const options = { target: root, id: "BENCH", adapter: "codex", sessionId: "bench", outputMode: "reference" };
  const cases = [
    { name: "small output", data: "all 3 tests passed", find: null },
    { name: "large log, failure at end", data: "PASS unrelated diagnostic\n".repeat(10000) + "FAIL sentinel E42\n", find: "E42" },
    { name: "one-line JSON, every record required", data: JSON.stringify(Array.from({ length: 1000 }, (_, id) => ({ id, value: "row " + id }))), find: null },
    { name: "Unicode source, complete read", data: "Tiếng Việt 🐈 中文\n".repeat(1000), find: null },
    { name: "oversized source fallback", data: "x".repeat(8 * 1024 * 1024 + 1), find: null }
  ];
  const rows = [];
  for (const c of cases) {
    const started = performance.now(), reply = presentOutput({ ...options, source: c.name }, c.data);
    let replyBytes = Buffer.byteLength(JSON.stringify(reply)), calls = 1;
    if (reply.context_output?.status === "STORED") {
      const ref = reply.context_output.ref;
      if (c.find) {
        const found = searchOutput({ ...options, ref, query: c.find }); calls++; replyBytes += Buffer.byteLength(JSON.stringify(found));
        assert.ok(found.hits.some(h => h.text.includes("FAIL sentinel E42")));
      } else {
        let offset = 0, actual = "";
        do {
          const page = readOutput({ ...options, ref, offset }); calls++; replyBytes += Buffer.byteLength(JSON.stringify(page));
          actual += page.text; offset = page.next_offset;
        } while (offset !== null);
        assert.equal(actual, c.data);
      }
    } else assert.equal(reply.result, c.data);
    rows.push({ case: c.name, correctness: "PASSED", source_bytes: Buffer.byteLength(c.data), reply_bytes_including_retrieval: replyBytes, calls,
      elapsed_ms: Math.round(performance.now() - started), mode: reply.context_output?.status ?? "INLINE" });
  }
  const first = storeOutput({ ...options, source: "repeat" }, "same output"), again = storeOutput({ ...options, source: "repeat" }, "same output");
  assert.equal(first.ref, again.ref);
  console.log(JSON.stringify({ evidence_class: "LOCAL_DETERMINISTIC_FIXTURES", node: process.version, rows, stats: outputStats(options),
    limitations: ["No model/provider calls or task-quality/cost conclusion.", "Full-read cases intentionally include retrieval overhead; output shrinking alone is not the goal.", "Elapsed times include host/task binding and local SQLite; they are not isolated search latency."] }, null, 2));
} finally { fs.rmSync(root, { recursive: true, force: true }); }
