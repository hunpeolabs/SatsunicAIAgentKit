import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hash } from "../src/mendix/project.mjs";
import { persistRuntimeBundle, verifyRuntimeBundle } from "../src/mendix/runtime-bundle.mjs";
import { cleanupInstallStage, downloadVerifiedArtifact, renameWithRetry } from "../src/mendix/install-io.mjs";
import { provisionMxcli, TOOLCHAIN } from "../src/mendix/tools.mjs";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "aak-install-recovery-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  fs.writeFileSync(path.join(root, "App.mpr"), "original model");
  return root;
}
function bundle(value = "fixture runtime") {
  const files = new Map([["src/run.mjs", Buffer.from(value)]]);
  const manifest = { schema: 1, nodeAbi: process.versions.modules, platform: process.platform, arch: process.arch, files: [...files].map(([file, data]) => ({ file, sha256: hash(data) })) };
  const text = JSON.stringify(manifest);
  return { files, manifest, text, id: hash(text) };
}
const downloadBytes = Buffer.from("checksum-pinned download fixture");
const artifact = { url: "https://example.invalid/mxcli", size: downloadBytes.length, sha256: hash(downloadBytes) };
const busy = (code = "EPERM") => Object.assign(new Error(`injected ${code} rename`), { code, syscall: "rename", path: "stage", dest: "runtime" });
const quiet = { log() {} };
const noWait = async () => {};

for (const code of ["EPERM", "EACCES", "EBUSY"]) test(`MX runtime automatically recovers transient Windows ${code}`, t => {
  const root = fixture(t), input = bundle(), old = persistRuntimeBundle(root, bundle("old runtime"));
  let calls = 0; const waits = [], logs = [];
  const metadata = persistRuntimeBundle(root, input, {
    platform: "win32", waitSync: ms => waits.push(ms), io: { log: text => logs.push(text) },
    rename(from, to) { if (++calls <= 3) throw busy(code); fs.renameSync(from, to); }
  });
  assert.equal(calls, 4); assert.deepEqual(waits, [100, 200, 300]); assert.equal(logs.length, 1);
  verifyRuntimeBundle(root, metadata); verifyRuntimeBundle(root, old);
  assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "original model");
  assert.ok(!fs.readdirSync(path.dirname(path.join(root, metadata.relativePath))).some(name => name.startsWith(".stage-")));
});

for (const [platform, code, expected] of [["win32", "EPERM", 11], ["win32", "EIO", 1], ["linux", "EPERM", 1]]) test(`MX runtime ${platform}/${code} fails within its retry bound`, t => {
  const root = fixture(t), old = persistRuntimeBundle(root, bundle("old runtime"));
  let calls = 0; const waits = [];
  assert.throws(() => persistRuntimeBundle(root, bundle(), { platform, waitSync: ms => waits.push(ms), rename() { calls++; throw busy(code); } }), error => {
    assert.equal(error.code, "MENDIX_RUNTIME_ACTIVATION_FAILED"); assert.equal(error.cause.code, code); assert.equal(error.details.attempts, expected); return true;
  });
  assert.equal(calls, expected); assert.equal(waits.length, expected - 1); assert.ok(waits.reduce((a, b) => a + b, 0) <= 4000);
  verifyRuntimeBundle(root, old);
  assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "original model");
  assert.deepEqual(fs.readdirSync(path.dirname(path.join(root, old.relativePath))), [old.id]);
});

test("MX runtime reuses a verified concurrent publication after rename refusal", t => {
  const root = fixture(t), input = bundle(); let calls = 0;
  const metadata = persistRuntimeBundle(root, input, { platform: "win32", waitSync() { assert.fail("matching publication needs no wait"); }, rename(from, to) {
    calls++; fs.cpSync(from, to, { recursive: true }); throw busy();
  } });
  assert.equal(calls, 1); verifyRuntimeBundle(root, metadata);
  assert.deepEqual(fs.readdirSync(path.dirname(path.join(root, metadata.relativePath))), [input.id]);
});

test("MX runtime preserves an invalid concurrent publication", t => {
  const root = fixture(t), input = bundle(); let destination;
  assert.throws(() => persistRuntimeBundle(root, input, { platform: "win32", waitSync() { assert.fail(); }, rename(from, to) {
    destination = to; fs.cpSync(from, to, { recursive: true }); fs.writeFileSync(path.join(to, "src/run.mjs"), "concurrent edit"); throw busy();
  } }), /runtime changed/);
  assert.equal(fs.readFileSync(path.join(destination, "src/run.mjs"), "utf8"), "concurrent edit");
});

test("MX runtime refuses a redirected destination introduced during retry", t => {
  const root = fixture(t), outside = path.join(root, "outside"), input = bundle(); fs.mkdirSync(outside);
  const destination = path.join(root, ".ai-agent-kit/mendix/runtimes", input.id);
  assert.throws(() => persistRuntimeBundle(root, input, { platform: "win32", rename() { throw busy(); }, waitSync() { fs.symlinkSync(outside, destination, "junction"); } }), /symbolic links/);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test("MX existing runtime verifies its manifest and never renames again", t => {
  const root = fixture(t), input = bundle(), metadata = persistRuntimeBundle(root, input);
  const noRename = { rename() { assert.fail(); } };
  assert.deepEqual(persistRuntimeBundle(root, input, noRename), metadata);
  fs.writeFileSync(path.join(root, metadata.relativePath, "bundle.json"), "{}");
  assert.throws(() => persistRuntimeBundle(root, input, noRename), /manifest changed/);
});

test("MX cleanup failure retains the original activation error", t => {
  const root = fixture(t), stage = path.join(root, "stage"), failure = busy(); fs.mkdirSync(stage);
  const original = fs.rmSync;
  t.mock.method(fs, "rmSync", (file, options) => { if (file === stage) throw busy("EBUSY"); return original(file, options); });
  cleanupInstallStage(stage, failure);
  assert.equal(failure.code, "EPERM"); assert.equal(failure.cleanup.code, "EBUSY"); assert.equal(failure.cleanup.path, stage);
  t.mock.restoreAll();
});

test("MX progressing download can exceed the former three-minute limit", async t => {
  const root = fixture(t), stage = path.join(root, "download.part"); let clock = 0;
  await downloadVerifiedArtifact(artifact, stage, { now: () => clock, fetcher: async () => ({ ok: true, body: (async function* () {
    for (const byte of downloadBytes) { clock += 7000; yield Buffer.from([byte]); }
  })() }) });
  assert.ok(clock > 180000); assert.deepEqual(fs.readFileSync(stage), downloadBytes);
});

for (const phase of ["headers", "body"]) test(`MX download retries a ${phase} timeout and verifies the replacement bytes`, async t => {
  const root = fixture(t), stage = path.join(root, "download.part"); let calls = 0; const signals = [];
  await downloadVerifiedArtifact(artifact, stage, { wait: noWait, fetcher: async (_url, { signal }) => {
    signals.push(signal); calls++;
    if (calls === 1) {
      const fail = () => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); };
      if (phase === "headers") fail();
      return { ok: true, body: (async function* () { yield Buffer.from("partial"); fail(); })() };
    }
    assert.equal(fs.existsSync(stage), false);
    return new Response(downloadBytes);
  } });
  assert.equal(calls, 2); assert.notEqual(signals[0], signals[1]); assert.ok(signals.every(s => s.aborted));
  assert.deepEqual(fs.readFileSync(stage), downloadBytes);
});

for (const status of [408, 500, 502, 503, 504]) test(`MX download retries HTTP ${status}`, async t => {
  const stage = path.join(fixture(t), "download.part"); let calls = 0;
  await downloadVerifiedArtifact(artifact, stage, { wait: noWait, fetcher: async () => ++calls === 1 ? new Response("", { status }) : new Response(downloadBytes) });
  assert.equal(calls, 2); assert.deepEqual(fs.readFileSync(stage), downloadBytes);
});

for (const [label, fetcher] of [
  ["HTTP 404", async () => new Response("", { status: 404 })],
  ["HTTP 403", async () => new Response("", { status: 403 })],
  ["checksum", async () => new Response(Buffer.alloc(downloadBytes.length))],
  ["size", async () => new Response(Buffer.alloc(downloadBytes.length + 1))],
  ["certificate", async () => { throw new TypeError("certificate failure", { cause: Object.assign(new Error("certificate"), { code: "CERT_HAS_EXPIRED" }) }); }]
]) test(`MX download does not retry ${label} failures or leave executable bytes`, async t => {
  const stage = path.join(fixture(t), "download.part"); let calls = 0;
  await assert.rejects(downloadVerifiedArtifact(artifact, stage, { wait() { assert.fail(); }, fetcher: async (...args) => { calls++; return fetcher(...args); } }), error => {
    assert.equal(error.code, "MENDIX_DOWNLOAD_FAILED"); assert.match(error.message, new RegExp(label)); assert.equal(error.details.attempts, 1); return true;
  });
  assert.equal(calls, 1); assert.equal(fs.existsSync(stage), false);
});

test("MX stalled download is cancelled automatically and stops after three attempts", async t => {
  const stage = path.join(fixture(t), "download.part"); let calls = 0;
  const fetcher = async (_url, { signal }) => { calls++; return { ok: true, body: (async function* () {
    yield Buffer.from("partial");
    await new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  })() }; };
  await assert.rejects(downloadVerifiedArtifact(artifact, stage, { fetcher, idleTimeoutMs: 10, wait: noWait }), error => {
    assert.equal(error.cause.name, "TimeoutError"); assert.match(error.message, /stalled/); assert.equal(error.details.attempts, 3); assert.equal(error.details.receivedBytes, 7); return true;
  });
  assert.equal(calls, 3); assert.equal(fs.existsSync(stage), false);
});

test("MX download retries share one total deadline", async t => {
  const stage = path.join(fixture(t), "download.part"); let clock = 0, calls = 0;
  await assert.rejects(downloadVerifiedArtifact(artifact, stage, { timeoutMs: 1000, now: () => clock, wait: async ms => { clock += ms; }, fetcher: async () => {
    calls++; clock += 600; throw new DOMException("timeout", "TimeoutError");
  } }), error => { assert.equal(error.details.attempts, 1); return true; });
  assert.equal(calls, 1); assert.equal(clock, 1000); assert.equal(fs.existsSync(stage), false);
});

test("MX socket reset retries without weakening integrity checks", async t => {
  const stage = path.join(fixture(t), "download.part"); let calls = 0;
  await downloadVerifiedArtifact(artifact, stage, { wait: noWait, fetcher: async () => {
    if (++calls === 1) throw new TypeError("fetch failed", { cause: Object.assign(new Error("reset"), { code: "ECONNRESET" }) });
    return new Response(downloadBytes);
  } });
  assert.equal(calls, 2); assert.deepEqual(fs.readFileSync(stage), downloadBytes);
});

test("MX provisioning reuses verified cache after transient Windows file activation", async t => {
  const root = fixture(t), key = "win32-x64", previous = TOOLCHAIN.assets[key];
  TOOLCHAIN.assets[key] = artifact; t.after(() => { TOOLCHAIN.assets[key] = previous; });
  const rename = fs.renameSync; let renames = 0, downloads = 0, executions = 0;
  t.mock.method(fs, "renameSync", (from, to) => { if (from.endsWith(".part") && ++renames <= 2) throw busy(); return rename(from, to); });
  const options = { cacheRoot: root, platform: "win32", arch: "x64", io: quiet, waitSync() {}, fetcher: async () => { downloads++; return new Response(downloadBytes); }, execute: async file => {
    executions++; assert.deepEqual(fs.readFileSync(file), downloadBytes); return { code: 0, stdout: `mxcli version ${TOOLCHAIN.mxcliVersion} fixture`, stderr: "" };
  } };
  const first = await provisionMxcli(options), second = await provisionMxcli(options);
  assert.deepEqual(first, second); assert.equal(downloads, 1); assert.equal(renames, 3); assert.equal(executions, 2);
  assert.deepEqual(fs.readdirSync(path.dirname(first.path)), ["mxcli.exe"]);
});

test("MX provisioning exhausted download retries releases its lock and never executes", async t => {
  const root = fixture(t); let calls = 0;
  await assert.rejects(provisionMxcli({ cacheRoot: root, platform: "win32", arch: "x64", wait: noWait, fetcher: async () => { calls++; throw new DOMException("timeout", "TimeoutError"); }, execute() { assert.fail(); } }), /3 attempt/);
  assert.equal(calls, 3); assert.deepEqual(fs.readdirSync(path.join(root, TOOLCHAIN.mxcliVersion, "win32-x64")), []);
});

test("MX direct rename retries leave non-Windows errors unchanged", () => {
  const error = busy();
  assert.throws(() => renameWithRetry("a", "b", { platform: "darwin", rename() { throw error; }, waitSync() { assert.fail(); } }), actual => actual === error);
});
