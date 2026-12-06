import { TextDecoder } from "node:util";
import { OUTPUT_LIMITS, outputScope, storeOutput, readOutput, searchOutput, outputStats, purgeOutputs } from "./context-output.mjs";
import { resumeContext } from "./context-resume.mjs";

export const OUTPUT_ACTIONS = Object.freeze(["store", "read", "search", "stats", "purge", "resume"]);
const FLAGS = {
  store: ["--source", "--exit-code", "--stdin"], read: ["--ref", "--offset", "--limit"],
  search: ["--ref", "--query", "--offset"], stats: [], purge: ["--apply"], resume: ["--budget"]
};
export function parseOutputArgs(argv) {
  const action = argv[0];
  if (!OUTPUT_ACTIONS.includes(action)) throw new Error("Unknown context output action.");
  const options = { target: process.cwd() }, seen = new Set();
  for (let i = 1; i < argv.length; i++) {
    const flag = argv[i];
    if (!["--target", "--id", "--adapter", "--session-id", ...FLAGS[action]].includes(flag) || seen.has(flag)) throw new Error(`Unknown or duplicate context ${action} option: ${flag}`);
    seen.add(flag);
    const key = flag.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (["--stdin", "--apply"].includes(flag)) { options[key] = true; continue; }
    const value = argv[++i];
    if (value == null || value === "" || value.startsWith("--")) throw new Error(`${flag} requires a value.`);
    options[key] = value;
  }
  if (!options.id) throw new Error("Context output requires --id.");
  if (Boolean(options.adapter) !== Boolean(options.sessionId)) throw new Error("Provide both --adapter and --session-id, or use the host environment.");
  if (["read", "search"].includes(action) && !options.ref) throw new Error("Context read/search requires --ref.");
  if (action === "search" && !options.query) throw new Error("Context search requires --query.");
  if (action === "store" && !options.stdin) throw new Error("Context store requires --stdin; redirect an already saved log, retaining its original exit status.");
  return { action, options };
}

export async function runOutputCommand(action, options, deps = {}) {
  if (action === "store") {
    outputScope(options, deps.env); // Reject unbound input before reading it.
    const chunks = []; let bytes = 0;
    for await (const chunk of deps.input ?? process.stdin) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > OUTPUT_LIMITS.source) throw new Error("Input exceeds 8 MiB; original log must be retained. No output was stored.");
      chunks.push(buffer);
    }
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
    return storeOutput(options, text, deps);
  }
  const operation = { read: readOutput, search: searchOutput, stats: outputStats, purge: purgeOutputs, resume: resumeContext }[action];
  if (!operation) throw new Error("Unknown context output action.");
  return operation(options, deps);
}
