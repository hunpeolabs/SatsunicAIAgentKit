import { hash } from "./project.mjs";

// Process-local read results, never authority or application memory. Revision and
// toolchain changes discard the entire cache. Eviction is explicit to callers.
export function createReadCache({ maxBytes = 8 * 1024 * 1024, maxEntries = 128 } = {}) {
  let revision, bytes = 0; const entries = new Map(), refs = new Map();
  return {
    reset(next) { if (next !== revision) { entries.clear(); refs.clear(); bytes = 0; revision = next; } },
    get(key) { const item = entries.get(key); if (item?.warningsRef && !refs.has(item.warningsRef)) { entries.delete(key); refs.delete(item.ref); bytes -= item.bytes; return undefined; } if (item) { entries.delete(key); entries.set(key, item); } return item; },
    put(key, value) {
      const size = Buffer.byteLength(value.text);
      if (size > maxBytes) throw new Error("Read result exceeds cache budget; narrow the query.");
      const old = entries.get(key); if (old) { entries.delete(key); refs.delete(old.ref); bytes -= old.bytes; }
      while (entries.size >= maxEntries || bytes + size > maxBytes) { const [k, item] = entries.entries().next().value; entries.delete(k); refs.delete(item.ref); bytes -= item.bytes; }
      const item = { ...value, bytes: size, ref: hash(`${revision}\0${key}\0${value.text}`) };
      entries.set(key, item); refs.set(item.ref, item); bytes += size; return item;
    },
    ref(ref) { const item = refs.get(ref); if (!item) throw new Error("Read reference expired or model changed; repeat the original read, never a mutation."); return item; }
  };
}
export function pageRows(rows, { offset = 0, limit = 30, fields } = {}) {
  if (!Array.isArray(rows)) throw new Error("Unexpected model listing response: expected an array.");
  const selected = rows.slice(offset, offset + limit);
  return { items: fields ? selected.map(row => Object.fromEntries(fields.filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]]))) : selected,
    total: rows.length, offset, limit, hasMore: offset + limit < rows.length, nextOffset: offset + limit < rows.length ? offset + limit : null };
}
export function textWindow(item, { offset = 0, maxChars = 12000 } = {}) {
  // Offsets are UTF-16 string indices, matching the returned nextOffset exactly.
  let end = Math.min(item.text.length, offset + maxChars);
  if (end < item.text.length && /[\uD800-\uDBFF]/.test(item.text[end - 1])) end--;
  return { text: item.text.slice(offset, end), resultRef: item.ref, offset, totalChars: item.text.length,
    hasMore: end < item.text.length, nextOffset: end < item.text.length ? end : null, offsetUnit: "utf16", warnings: item.warnings ?? "", ...(item.warningsRef ? { warningsRef: item.warningsRef, warningsTruncated: true } : {}) };
}
export const coverage = { status: "PARTIAL", source: "mxcli catalog and describe", absenceProvesUnused: false,
  limitations: ["Dynamic references and unsupported model constructs may be absent.", "An MDL description is not a lossless representation of every stored model property."] };
export function relatedNames(mdl, target) {
  return [...new Set(mdl.match(/\b[A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*/g) ?? [])].filter(name => name !== target && !name.startsWith("System.")).sort();
}
export function taskGuidance(type, version) {
  const common = [`Use the installed mxcli grammar for Mendix ${version}; do not convert the project.`, "Prefer a local ALTER. Preserve access rules and unrelated model properties.", "Validate a candidate and run the requested behavior regression before completion."];
  const specific = {
    microflow: ["Check null/empty input, branches, transaction boundaries and caller expectations."],
    nanoflow: ["Check client/offline behavior and server calls."],
    page: ["Check data bindings, roles, navigation and the affected browser interaction."],
    entity: ["Check associations, access rules, persistence and migration impact."],
  };
  return [...common, ...(specific[type] ?? ["Inspect references and the relevant failure path."])];
}
