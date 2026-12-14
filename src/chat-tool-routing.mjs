import fs from "node:fs";
import path from "node:path";

function inside(root, value) {
  const resolved = path.resolve(value); const relative = path.relative(root, resolved);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return false;
  if (relative.split(path.sep).includes(".git")) return false;
  let component = root;
  for (const part of relative.split(path.sep).filter(Boolean)) {
    component = path.join(component, part);
    try { if (fs.lstatSync(component).isSymbolicLink()) return false; }
    catch (error) { if (!["ENOENT", "ENOTDIR"].includes(error.code)) throw error; }
  }
  let parent = resolved;
  while (!fs.existsSync(parent)) { const next = path.dirname(parent); if (parent === next) return false; parent = next; }
  const canonical = fs.realpathSync(parent);
  const canonicalRelative = path.relative(root, canonical);
  return canonicalRelative !== ".." && !canonicalRelative.startsWith(`..${path.sep}`) && !path.isAbsolute(canonicalRelative);
}

// Route native tools by their explicit path/workdir, never by silently granting
// permission or rewriting an arbitrary shell program. A retry is agent work;
// it is not a request for the developer to coordinate conversations.
export function assertChatToolWorkspace({ session, event, readOnly = false }) {
  if (!session?.execution_root || readOnly) return;
  const root = fs.realpathSync(session.execution_root);
  const input = event.tool_input ?? {};
  const fail = () => { throw new Error(`Continue automatically in this task's workspace ${root} on branch ${session.workspace.branch}. Resubmit file tools with absolute paths there and commands with that workdir (or cd to it). Keep other task changes and MRs separate; no developer decision is needed.`); };
  const resolveInput = value => {
    if (typeof value !== "string" || !value || value.includes("\0")) fail();
    const absolute = path.resolve(event.cwd ?? session.root, value);
    if (!inside(root, absolute)) fail();
  };
  if (event.tool_name === "apply_patch") {
    const patch = input.command ?? input.patch;
    if (typeof patch !== "string") fail();
    const paths = [...patch.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)].map(match => match[1]);
    if (!paths.length) fail();
    paths.forEach(resolveInput); return;
  }
  const paths = [input.file_path, input.path, input.notebook_path, ...(input.edits ?? []).map(edit => edit.file_path ?? edit.path)].filter(value => value != null);
  if (paths.length) { paths.forEach(resolveInput); return; }
  if (event.tool_name === "Bash") {
    const workdir = input.workdir ?? input.cwd;
    if (workdir) { if (!inside(root, path.resolve(event.cwd ?? session.root, workdir))) fail(); return; }
    if (event.cwd && fs.realpathSync(event.cwd) === root) return;
    // This recognizes only the leading directory selection, not shell safety.
    // Existing command guards and native sandbox/permissions still apply.
    const match = typeof input.command === "string" && input.command.match(/^cd (?:"([^"$`\\\r\n]+)"|'([^'\r\n]+)'|([^\s;&|$`\\]+)) && /);
    if (!match || !inside(root, path.resolve(event.cwd ?? session.root, match[1] ?? match[2] ?? match[3]))) fail();
    return;
  }
  if (["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(event.tool_name)) fail();
  // A browser/MCP capability without file/workdir semantics cannot be relocated
  // by this hook. Preserve its existing governance and native host permissions;
  // do not invent a retry loop for a tool that has no directory argument.
}
