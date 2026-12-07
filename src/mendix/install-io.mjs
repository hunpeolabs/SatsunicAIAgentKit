import fs from "node:fs";
import crypto from "node:crypto";

const WINDOWS_BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);
const NETWORK_RETRY = new Set(["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET"]);
const HTTP_RETRY = new Set([408, 500, 502, 503, 504]);

// Keep the synchronous publication API: callers must not activate a runtime
// before its complete directory has been renamed. At most four seconds of waits.
export function renameWithRetry(from, to, { platform = process.platform, rename = fs.renameSync, waitSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms), io } = {}) {
  for (let attempt = 0; ; attempt++) {
    try { rename(from, to); return; }
    catch (error) {
      error.attempts = attempt + 1;
      if (platform !== "win32" || !WINDOWS_BUSY.has(error.code) || attempt === 10) throw error;
      if (attempt === 0) io?.log(`Windows temporarily blocked Mendix file activation (${error.code}); retrying automatically...`);
      waitSync(Math.min(100 * (attempt + 1), 500));
    }
  }
}

export function cleanupInstallStage(stage, failure) {
  try { fs.rmSync(stage, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
  catch (error) {
    if (!failure) throw error;
    // Preserve the original failure if Windows also holds the staging files.
    failure.cleanup = { code: error.code, message: error.message, path: stage };
  }
}

// The budget is shared by all attempts. A large transfer may keep progressing
// beyond three minutes; a stalled connection does not consume the whole budget.
export async function downloadVerifiedArtifact(artifact, stage, { fetcher = fetch, io, timeoutMs = 15 * 60 * 1000, idleTimeoutMs = 60 * 1000, now = Date.now, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  const deadline = now() + timeoutMs;
  let failure, attempts = 0, size = 0;
  for (let attempt = 1; attempt <= 3 && now() < deadline; attempt++) {
    attempts = attempt; size = 0;
    const controller = new AbortController();
    const timeout = message => controller.abort(new DOMException(message, "TimeoutError"));
    const totalTimer = setTimeout(() => timeout("mxcli download time budget exhausted"), Math.max(1, deadline - now()));
    let idleTimer;
    const progress = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => timeout("mxcli download stalled without progress"), idleTimeoutMs); };
    io?.log(`Downloading mxcli (${Math.ceil(artifact.size / 1e6)} MB, attempt ${attempt}/3)...`);
    progress();
    try {
      const response = await fetcher(artifact.url, { signal: controller.signal });
      controller.signal.throwIfAborted();
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
      }
      progress();
      const out = fs.openSync(stage, "wx", 0o700), digest = crypto.createHash("sha256");
      let reported = 0;
      try {
        for await (const chunk of response.body) {
          controller.signal.throwIfAborted();
          if (now() >= deadline) throw new DOMException("mxcli download time budget exhausted", "TimeoutError");
          size += chunk.length;
          if (size > artifact.size) throw new Error("mxcli download exceeded its pinned size.");
          if (chunk.length) progress();
          digest.update(chunk);
          for (let offset = 0; offset < chunk.length;) offset += fs.writeSync(out, chunk, offset, chunk.length - offset);
          const percent = Math.floor(size / artifact.size * 4) * 25;
          if (percent > reported) { reported = percent; io?.log(`mxcli download: ${percent}%`); }
        }
      } finally { fs.closeSync(out); }
      controller.signal.throwIfAborted();
      if (now() >= deadline) throw new DOMException("mxcli download time budget exhausted", "TimeoutError");
      if (size !== artifact.size || digest.digest("hex") !== artifact.sha256) throw new Error("Downloaded mxcli does not match the pinned checksum; it was not executed.");
      return;
    } catch (error) {
      failure = controller.signal.aborted ? controller.signal.reason : error;
      controller.abort();
      cleanupInstallStage(stage, failure);
    } finally {
      clearTimeout(totalTimer); clearTimeout(idleTimer); controller.abort();
    }
    const retryable = failure.name === "TimeoutError" || NETWORK_RETRY.has(failure.code ?? failure.cause?.code) || HTTP_RETRY.has(failure.status);
    if (!retryable || failure.cleanup || attempt === 3 || now() >= deadline) break;
    io?.log(`mxcli download interrupted (${failure.message}); retrying automatically...`);
    await wait(Math.min(attempt * 500, Math.max(0, deadline - now())));
  }
  const error = new Error(`mxcli download failed after ${attempts} attempt(s): ${failure?.message ?? "time budget exhausted"}. Received ${size}/${artifact.size} bytes on the last attempt. Existing tools were preserved.`, { cause: failure });
  error.code = "MENDIX_DOWNLOAD_FAILED";
  error.details = { operation: "mxcli-download", url: artifact.url, attempts, receivedBytes: size, expectedBytes: artifact.size, timeoutMs, idleTimeoutMs };
  if (failure?.cleanup) error.cleanup = failure.cleanup;
  throw error;
}
