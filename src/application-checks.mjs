import fs from "node:fs";
import path from "node:path";

const ignored = new Set([".git", ".ai", ".ai-agent-kit", ".agents", ".claude", ".codex", "node_modules", "vendor", "target", "build", "dist", "coverage", ".build", ".dart_tool", ".venv", "venv", "__pycache__", ".next"]);
const samples = /(^|\/)(?:examples?|fixtures|testdata|docs)(\/|$)/i;
const tooling = /^(?:scripts|tools)\//;
const manifestLanguages = { "package.json": "javascript", "pom.xml": "java", "build.gradle": "java", "build.gradle.kts": "java", "pyproject.toml": "python", "requirements.txt": "python", "setup.cfg": "python", "setup.py": "python", "Pipfile": "python", "Cargo.toml": "rust", "go.mod": "go", "CMakeLists.txt": "cpp", "pubspec.yaml": "dart", "Package.swift": "swift" };
export const APPLICATION_LANGUAGES = ["javascript", "java", "python", "rust", "go", "cpp", "dart", "swift", "mendix", "csharp"];
export function applicationPath(value) {
  if (value === ".") return value;
  if (typeof value !== "string" || !value || value.length > 512 || value.includes("\\") || value.includes("\0") || /^[A-Za-z]:|^\//.test(value) || value.split("/").some(p => !p || p === "." || p === "..")) throw new Error("Application/check cwd must be a normalized repository-relative directory.");
  return value;
}
export function checkDirectory(root, check = {}) {
  const relative = applicationPath(check.cwd ?? ".");
  let directory = path.resolve(root);
  if (relative !== ".") for (const part of relative.split("/")) {
    directory = path.join(directory, part);
    const stat = fs.lstatSync(directory);
    if (stat.isSymbolicLink() || !stat.isDirectory() || fs.existsSync(path.join(directory, ".git"))) throw new Error("Check cwd crosses a symbolic link, file or nested repository.");
  }
  return directory;
}
export function sourceLanguage(file) {
  if (/\.(?:[cm]?[jt]sx?|html?|css|s[ac]ss)$/i.test(file)) return "javascript";
  if (/\.(?:java|kt|groovy)$/i.test(file)) return "java";
  if (/\.py$/i.test(file)) return "python";
  if (/\.rs$/i.test(file)) return "rust";
  if (/\.go$/i.test(file)) return "go";
  if (/\.(?:c|cc|cpp|cxx|h|hpp|hxx)$/i.test(file)) return "cpp";
  if (/\.dart$/i.test(file)) return "dart";
  if (/\.swift$/i.test(file)) return "swift";
  if (/\.(?:mpr|mxunit)$/i.test(file)) return "mendix";
  if (/\.cs$/i.test(file)) return "csharp";
  return null;
}
export function applicationFiles(root) {
  const files = []; let visited = 0;
  function walk(dir, depth) {
    if (depth > 12) throw new Error("Application discovery depth exceeded; configure a component explicitly.");
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (++visited > 10000) throw new Error("Application discovery file budget exceeded.");
      if (ignored.has(entry.name) || entry.isSymbolicLink()) continue;
      const absolute = path.join(dir, entry.name), relative = path.relative(root, absolute).split(path.sep).join("/");
      if (samples.test(relative)) continue;
      if (entry.isDirectory()) { if (!fs.existsSync(path.join(absolute, ".git"))) walk(absolute, depth + 1); }
      else if (entry.isFile()) files.push(relative);
    }
  }
  walk(root, 0); return files;
}
export function discoverApplications(root) {
  const files = applicationFiles(root), candidates = new Map();
  function add(directory, language, manifest) {
    if (!candidates.has(directory) && candidates.size >= 100) throw new Error("Application candidate budget exceeded.");
    const app = candidates.get(directory) ?? { root: directory, languages: [], manifests: [] };
    if (!app.languages.includes(language)) app.languages.push(language);
    if (manifest) app.manifests.push(manifest);
    candidates.set(directory, app);
  }
  for (const file of files) {
    if (/(^|\/)(?:test|tests)(\/|$)/.test(file)) continue;
    const name = path.posix.basename(file), directory = path.posix.dirname(file);
    let language = manifestLanguages[name] ?? (/\.mpr$/i.test(name) ? "mendix" : /\.csproj$/i.test(name) ? "csharp" : null);
    if (!language) continue;
    if (name === "package.json") {
      const absolute = path.join(root, file);
      if (fs.statSync(absolute).size > 256 * 1024) throw new Error("Package manifest exceeds discovery budget.");
      const pkg = JSON.parse(fs.readFileSync(absolute, "utf8"));
      const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
      if (pkg.workspaces && !Object.keys(pkg.scripts ?? {}).length && !Object.keys(pkg.dependencies ?? {}).length) continue;
      if (!Object.keys(pkg.scripts ?? {}).length && deps.every(dep => dep === "@hunpeolabs/ai-agent-kit") && !pkg.workspaces) continue;
    }
    add(directory, language, file);
  }
  // Standalone Python tests are evidence; bundled examples and kit tools are not.
  if (files.some(file => /^(?:tests?\/)?(?:test_[^/]+|[^/]+_test)\.py$/.test(file))) add(".", "python");
  for (const app of candidates.values()) {
    const prefix = app.root === "." ? "" : `${app.root}/`;
    const local = files.filter(file => file.startsWith(prefix) && ![...candidates.keys()].some(other => other !== app.root && other.startsWith(prefix) && other !== "." && file.startsWith(`${other}/`))).map(file => file.slice(prefix.length));
    const onlyRequirements = app.manifests.filter(file => manifestLanguages[path.posix.basename(file)] === "python").every(file => path.posix.basename(file) === "requirements.txt");
    if (app.languages.includes("python") && [...candidates.values()].some(candidate => candidate.languages.some(lang => lang !== "python")) && onlyRequirements && !local.some(file => file.endsWith(".py") && !tooling.test(file))) app.languages = app.languages.filter(lang => lang !== "python");
    app.languages.sort(); app.manifests.sort();
  }
  const isMavenModule = app => [...candidates.values()].some(parent => {
    if (parent.root === app.root || !parent.manifests.includes(parent.root === "." ? "pom.xml" : `${parent.root}/pom.xml`) || !app.manifests.includes(`${app.root}/pom.xml`)) return false;
    const prefix = parent.root === "." ? "" : `${parent.root}/`;
    if (!app.root.startsWith(prefix)) return false;
    const file = path.join(root,prefix,"pom.xml");
    if (fs.statSync(file).size > 256*1024) throw new Error("Maven manifest exceeds discovery budget.");
    return [...fs.readFileSync(file,"utf8").matchAll(/<module>\s*([^<]+?)\s*<\/module>/g)].some(match => app.root === prefix + match[1].trim());
  });
  const apps = [...candidates.values()].filter(app => app.languages.length && !isMavenModule(app) && ![...candidates.values()].some(parent => parent.root !== app.root && parent.languages.includes("mendix") && (parent.root === "." || app.root.startsWith(`${parent.root}/`)) && /^(?:javasource|javascriptsource|widgets|theme|themesource|deployment)(?:\/|$)/.test(parent.root === "." ? app.root : app.root.slice(parent.root.length + 1))));
  if (apps.length > 40) throw new Error("Too many applications for automatic verification; configure explicit component checks.");
  return apps.sort((a, b) => a.root.localeCompare(b.root));
}
export function validateApplicationPolicy(policy) {
  if (policy.applications != null) {
    if (!Array.isArray(policy.applications) || !policy.applications.length || policy.applications.length > 40) throw new Error("applications must be a bounded application list.");
    const roots = new Set();
    for (const app of policy.applications) {
      applicationPath(app.root);
      if (app.workspace_root != null) applicationPath(app.workspace_root);
      if (roots.has(app.root) || !Array.isArray(app.languages) || !app.languages.length || new Set(app.languages).size !== app.languages.length || app.languages.some(lang => !APPLICATION_LANGUAGES.includes(lang))) throw new Error("Invalid or duplicate application binding.");
      roots.add(app.root);
      if (!policy.checks.some(check => check.application === app.root && check.required)) throw new Error("Every application needs required checks.");
    }
  }
  for (const check of policy.checks) {
    if (check.cwd != null) applicationPath(check.cwd);
    if (check.application != null && !policy.applications?.some(app => app.root === check.application)) throw new Error("Check application must belong to the pinned application inventory.");
    if (check.application != null && !check.mendix_contract && (check.cwd ?? ".") !== check.application) throw new Error("Application check must execute in its bound application directory.");
  }
}
function owner(file, apps) {
  return apps.filter(app => app.root === "." || file.startsWith(`${app.root}/`)).sort((a, b) => (b.root === "." ? 0 : b.root.length) - (a.root === "." ? 0 : a.root.length))[0];
}
export function applicationImpact(root, policy, impact) {
  if (!policy.applications) return { status: "LEGACY_UNSCOPED", changed: [], affected: [], blockers: [], widen: true };
  if (impact.changed_paths.length > 5000 || impact.affected_paths.length > 10000) return { status: "SETUP_REQUIRED", changed: [], affected: [], blockers: ["Changed application scope exceeds the inspection budget; configure a bounded component check."], widen: true };
  const blockers = [], changed = [], affected = new Set(); let widen = impact.unknown;
  let live;
  try { live = discoverApplications(root); } catch (error) { return { status: "SETUP_REQUIRED", changed, affected: [], blockers: [error.message], widen: true }; }
  for (const file of impact.changed_paths) {
    if (file.split("/").some(part => ignored.has(part)) || samples.test(file)) continue;
    const app = owner(file, [...live, ...policy.applications]);
    const language = sourceLanguage(file);
    changed.push({ path: file, application: app?.root ?? null, language });
    if (!app) { widen = true; if (language) blockers.push(`Changed source ${file} has no application binding. Configure its real checks.`); continue; }
    const relative = app.root === "." ? file : file.slice(app.root.length + 1);
    const pinned = policy.applications.find(item => item.root === app.root);
    if (!pinned) blockers.push(`New application ${app.root}: configure and pin its checks before completion.`);
    else if (language && !pinned.languages.includes(language) && !(pinned.languages.includes("mendix") && ["java", "javascript"].includes(language))) blockers.push(`${tooling.test(relative) ? "Changed tooling language" : "New language"} ${language} in ${app.root}: configure its real checks before completion; do not assume an application test suite.`);
    if (/\.(?:json|toml|xml|ya?ml|gradle|kts|lock)$|(?:^|\/)(?:Dockerfile|Makefile)$/.test(file)) widen = true;
  }
  for (const file of impact.affected_paths) {
    const app = owner(file, policy.applications);
    if (app) affected.add(app.root);
    else if (!samples.test(file)) widen = true;
  }
  // Package-name imports can hide workspace dependencies. Keep the whole
  // declared workspace group until dependency resolution can prove a narrower set.
  for (const app of policy.applications) if (affected.has(app.root) && app.workspace_root != null) for (const sibling of policy.applications) if (sibling.workspace_root === app.workspace_root) affected.add(sibling.root);
  return { status: blockers.length ? "SETUP_REQUIRED" : "READY", changed, affected: [...affected].sort(), blockers: [...new Set(blockers)], widen };
}
