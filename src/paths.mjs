import fs from "node:fs";
import path from "node:path";

export const APPROVED_CONFIG_PATHS = [
  ".ai/",
  ".agents/",
  ".claude/",
  ".codex/",
  ".github/",
  ".cursor/",
  ".windsurf/",
  ".amazonq/",
  ".junie/",
  ".cline/",
  ".clinerules/",
  ".continue/",
  ".ai-agent-kit/",
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  "CONVENTIONS.md",
  ".aider.conf.yml",
  "AI_AGENT_TEAM_GUIDE.md",
  ".mcp.json",
  ".gitignore"
];

export const PROTECTED_PATH_HINTS = [
  "src/",
  "app/",
  "services/",
  "modules/",
  "database/",
  "migrations/",
  "terraform/",
  "kubernetes/",
  "helm/"
];

export function normalizeRelPath(relPath) {
  if (typeof relPath !== "string" || relPath.length === 0 || relPath.includes("\0")) {
    throw new Error("Managed path must be a non-empty relative path");
  }
  const slashPath = relPath.replaceAll("\\", "/").replace(/^\.\//, "");
  if (slashPath.startsWith("/") || /^[A-Za-z]:\//.test(slashPath)) {
    throw new Error(`Managed path must remain inside the repository: ${relPath}`);
  }
  const normalized = path.posix.normalize(slashPath);
  if (normalized === ".." || normalized.startsWith("../")) {
    throw new Error(`Managed path must remain inside the repository: ${relPath}`);
  }
  return normalized;
}

export function hasSymlinkComponent(root, relPath) {
  const normalized = normalizeRelPath(relPath);
  let current = path.resolve(root);
  for (const part of normalized.split("/")) {
    current = path.join(current, part);
    try { if (fs.lstatSync(current).isSymbolicLink()) return true; }
    catch (error) { if (["ENOENT", "ENOTDIR"].includes(error.code)) return false; throw error; }
  }
  return false;
}

export function sameFilesystemPath(left, right, platform = process.platform) {
  const pathApi = platform === "win32" ? path.win32 : path;
  const normalize = (value) => pathApi.normalize(pathApi.resolve(String(value)));
  const normalizedLeft = normalize(left);
  const normalizedRight = normalize(right);
  if (platform === process.platform) {
    try {
      const canonicalLeft = fs.realpathSync.native(normalizedLeft);
      const canonicalRight = fs.realpathSync.native(normalizedRight);
      const leftStat = fs.statSync(canonicalLeft, { bigint: true });
      const rightStat = fs.statSync(canonicalRight, { bigint: true });
      if (leftStat.dev !== rightStat.dev || leftStat.ino !== rightStat.ino) return false;
      if (leftStat.ino !== 0n || rightStat.ino !== 0n) return true;
      return canonicalLeft === canonicalRight;
    } catch {
      return false;
    }
  }
  return platform === "win32"
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

export function isApprovedConfigPath(relPath) {
  const normalized = normalizeRelPath(relPath);
  return APPROVED_CONFIG_PATHS.some((allowed) => {
    if (allowed.endsWith("/")) return normalized.startsWith(allowed);
    return normalized === allowed;
  });
}

export function isProtectedApplicationPath(relPath, detectedProtectedPaths = []) {
  const normalized = normalizeRelPath(relPath);
  return [...PROTECTED_PATH_HINTS, ...detectedProtectedPaths].some((prefix) => normalized.startsWith(prefix));
}

// Native binding, worker dispatch and completion share one repository boundary.
export function assertTaskWorkspaceTarget(root, route) {
  if (!route?.target) return;
  root = fs.realpathSync(path.resolve(root));
  const routed = path.resolve(route.target);
  const reject = () => { throw new Error("Workflow target differs from the verified task repository; bind it to its own repository before execution."); };
  if (route.workspace_root && !sameFilesystemPath(route.workspace_root, root)) reject();
  // Find the root's lexical alias before resolving components. This preserves
  // macOS /var aliases and not-yet-created modules without hiding symlinks.
  let owner = routed;
  while (!sameFilesystemPath(owner, root)) {
    const parent = path.dirname(owner);
    if (parent === owner) reject();
    owner = parent;
  }
  if (fs.lstatSync(owner).isSymbolicLink()) reject();
  const relative = path.relative(owner, routed);
  if (relative && hasSymlinkComponent(owner, relative)) reject();
  for (let directory = path.resolve(root, relative); directory !== root; directory = path.dirname(directory)) {
    if (fs.existsSync(path.join(directory, ".git")) || fs.existsSync(path.join(directory, ".ai-agent-kit/installation.json"))) reject();
  }
}
