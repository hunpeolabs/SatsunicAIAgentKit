import crypto from "node:crypto";
import { deliveryFile, deliveryId, writeDeliveryJson } from "./delivery-evidence.mjs";

const hash = value => crypto.createHash("sha256").update(value).digest("hex");
const PAGE_BYTES = 256 * 1024;

// Keep large aggregate diagnostics out of hook receipts without dropping them.
// Each page uses the existing bounded, path-checked runtime JSON writer.
export function persistChatCoordinationReport({ target, id, report }) {
  deliveryId(id);
  const body = Buffer.from(`${JSON.stringify(report, null, 2)}\n`);
  if (body.length > 128 * 1024 * 1024) throw new Error("Coordination diagnostics exceed the 128 MiB report budget; preserve the existing check receipts and inspect task groups separately.");
  const sha256 = hash(body);
  if (body.length <= 2 * 1024 * 1024) {
    const relative = `.ai-agent-kit/runtime/chat-coordination/${id}.json`;
    writeDeliveryJson(target, relative, report);
    return { details_path: deliveryFile(target, relative), details_format: "json", sha256, bytes: body.length };
  }
  const directory = `.ai-agent-kit/runtime/chat-coordination/${id}-${sha256}`;
  const parts = [];
  for (let offset = 0; offset < body.length;) {
    let end = Math.min(offset + PAGE_BYTES, body.length);
    while (end < body.length && (body[end] & 0xc0) === 0x80) end--;
    const data = body.subarray(offset, end);
    const file = `part-${String(parts.length).padStart(4, "0")}.json`;
    writeDeliveryJson(target, `${directory}/${file}`, { data: data.toString("utf8") });
    parts.push({ file, bytes: data.length, sha256: hash(data) });
    offset = end;
  }
  const relative = `${directory}/manifest.json`;
  writeDeliveryJson(target, relative, { schema_version: 1, format: "paged-json", bytes: body.length, sha256, parts, reconstruction: "Read each part in order, concatenate its data string as UTF-8, then verify bytes and SHA-256 before parsing the JSON report." });
  return { details_path: deliveryFile(target, relative), details_format: "paged-json", sha256, bytes: body.length, parts_count: parts.length };
}
