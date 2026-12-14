import crypto from "node:crypto";
import { discoverApplications, checkDirectory } from "./application-checks.mjs";
import { isKitOnlyPackage } from "./detect.mjs";
import { detectLanguagePipelines, manifestText } from "./language-pipelines.mjs";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { controlEvents } from "./managed-control.mjs";
import { readDeliveryJson, writeDeliveryJson } from "./delivery-evidence.mjs";
import { VERIFICATION_POLICY, installVerificationPolicy, validateVerificationPolicy } from "./verification.mjs";

function resourceDefaults(root) {
  const head = spawnSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: root, encoding: "utf8", timeout: 10000 });
  const commit = head.status === 0 ? head.stdout.trim() : "";
  return { quality_gates: { version: 1 }, resource_gates: { version: 1 }, ...(/^[a-f0-9]{40,64}$/.test(commit) ? { impact_base: commit } : {}) };
}

// Detect executable npm entry points, never infer that their assertions are sufficient.
export function detectNpmPipeline(root, { allowUnpinnedDetection = false, packageEnvironment = null } = {}) {
  const manifest = readDeliveryJson(root, "package.json");
  const locks = [["npm", "package-lock.json"], ["pnpm", "pnpm-lock.yaml"], ["yarn", "yarn.lock"]].filter(([, file]) => fs.existsSync(path.join(root, file)));
  const declared = manifest.packageManager?.split("@")[0];
  if (declared && !["npm", "pnpm", "yarn"].includes(declared)) throw new Error("Unsupported JavaScript package manager; configure its actual commands explicitly.");
  if (locks.length > 1 || declared && locks.length && locks[0][0] !== declared) throw new Error("Conflicting JavaScript package manager and lockfiles; select the authoritative project environment.");
  if (packageEnvironment && (declared && declared !== packageEnvironment.manager || locks.length && locks[0][0] !== packageEnvironment.manager)) throw new Error("Workspace and component package managers conflict.");
  const manager = declared ?? locks[0]?.[0] ?? packageEnvironment?.manager ?? "npm", hasLock = locks.length > 0 || Boolean(packageEnvironment);
  if (!hasLock && !allowUnpinnedDetection) throw new Error("Automatic pipeline setup requires a matching package lockfile; configure the project environment before pinning.");
  for (const [, file] of locks) manifestText(root, file, 16 * 1024 * 1024);

  const scripts = manifest.scripts ?? {};
  let names;
  if (scripts.check) {
    const parts = scripts.check.split(/\s*&&\s*/);
    const parsed = parts.map((part) => part.match(/^(?:npm|pnpm|yarn)\s+(?:run\s+)?([\w:.-]+)$/)?.[1]);
    names = parsed.every(Boolean) && parsed.every((name) => typeof scripts[name] === "string") ? [...new Set(parsed)] : ["check"];
  } else names = ["lint", "syntax", "typecheck", "test", "build"].filter((name) => scripts[name]);
  if (typeof scripts["check:release"] === "string" && !names.includes("check:release")) names.push("check:release");
  if (!names.some((name) => name === "check" || /test/.test(name))) throw new Error("No executable test/check script found. Configure meaningful project checks before installing policy.");
  return validateVerificationPolicy({
    schema_version: 1,
    ...resourceDefaults(root),
    review_required: true,
    protected_paths: ["pnpm-lock.yaml", "yarn.lock", "pnpm-workspace.yaml", ".npmrc", ".yarnrc.yml", "tsconfig.json", "playwright.config.ts", "playwright.config.js"],
    runner: { command: "codex", args: ["exec", "--sandbox", "workspace-write", "--json", "-"], timeout_ms: 600000, max_turns: 9, max_total_ms: 14400000 },
    checks: names.map((name) => ({ id: name.replaceAll(":", "-"), tier: name === "check:release" ? "release" : /^(lint|syntax|typecheck|test)$/.test(name) ? "fast" : "handoff", kind: /typecheck/.test(name) && !/node\s+--check|scripts\/typecheck\.mjs|npm run syntax/.test(scripts[name]) ? "typecheck" : /lint|syntax|typecheck/.test(name) ? "static" : /build|packed/.test(name) ? "build" : /security/.test(name) ? "security" : "test", required: true, commit: /^(lint|syntax|typecheck|test)$/.test(name) || !names.some(candidate => /^(lint|syntax|typecheck|test)$/.test(candidate)) && name !== "check:release", parser: "exit", command: manager, args: ["run", name], timeout_ms: name === "check:release" ? 3600000 : 600000, tool_version: hasLock ? `${manager}; ${locks[0]?.[1] ?? packageEnvironment.lock} pins dependencies` : `${manager}; dependency lock not yet present, review before pinning` }))
  });
}

function detectExistingPipeline(root, options = {}) {
  root = path.resolve(root);
  const nodePolicy = fs.existsSync(path.join(root, "package.json")) && !isKitOnlyPackage(readDeliveryJson(root, "package.json")) ? detectNpmPipeline(root, options) : null;
  if (fs.existsSync(path.join(root, "pom.xml"))) {
    const testRoot = path.join(root, "src/test"); let count = 0; let inspected = 0;
    const visit = directory => {
      if (!fs.existsSync(directory)) return;
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (++inspected > 5000) throw new Error("Maven test discovery exceeded its bounded scope; configure policy explicitly.");
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) visit(path.join(directory, entry.name));
        else if (/\.(java|kt)$/.test(entry.name)) {
          const source = path.join(directory, entry.name);
          if (fs.statSync(source).size <= 128 * 1024 && /@(?:Test|ParameterizedTest|RepeatedTest|SpringBootTest)|extends\s+TestCase/.test(fs.readFileSync(source, "utf8"))) count++;
        }
      }
    };
    visit(testRoot);
    const pom = manifestText(root, "pom.xml");
    for (const match of pom.matchAll(/<module>\s*([^<]+?)\s*<\/module>/g)) visit(path.join(checkDirectory(root, {cwd:match[1].trim()}),"src/test"));
    if (!count) throw new Error("Maven manifest found but no readable src/test Java/Kotlin implementation. Configure real test commands explicitly.");
    const wrapper = path.join(root, "mvnw"); let command = "mvn";
    if (fs.existsSync(wrapper) && fs.lstatSync(wrapper).isFile() && !fs.lstatSync(wrapper).isSymbolicLink() && (fs.statSync(wrapper).mode & 0o111)) command = "./mvnw";
    return validateVerificationPolicy({ schema_version: 1, ...resourceDefaults(root), review_required: true,
      runner: { command: "codex", args: ["exec", "--sandbox", "workspace-write", "--json", "-"], timeout_ms: 600000, max_turns: 9, max_total_ms: 14400000 },
      protected_paths: [...(nodePolicy?.protected_paths ?? []), "pom.xml", "src/test", ".mvn", ...(command === "./mvnw" ? ["mvnw"] : [])],
      checks: [...(nodePolicy?.checks ?? []), { id: "maven-tests", tier: "fast", command, args: ["-B", "-ntp", "test"], kind: "test", required: true, commit: true, parser: "exit", timeout_ms: 600000, tool_version: "Maven/JDK resolved at execution; pom.xml pins project dependencies" },
        { id: "maven-package", tier: "handoff", command, args: ["-B", "-ntp", "package", "-DskipTests"], kind: "build", required: true, commit: false, parser: "exit", timeout_ms: 600000, tool_version: "Maven/JDK resolved at execution; pom.xml pins project dependencies" }] });
  }
  return nodePolicy;
}

function detectSinglePipeline(root, options = {}) {
  root = path.resolve(root);
  const existing = detectExistingPipeline(root, options);
  const additional = detectLanguagePipelines(root, options);
  if (!existing && !additional.length) throw new Error("No supported executable pipeline detected. Ask the agent to configure the project's real checks in .ai/verification.json. Automatic detection supports npm, Maven/Gradle, Python, Cargo, CMake C/C++, Dart/Flutter, Swift packages and Mendix model checks. Xcode schemes and custom build systems need explicit project checks.");
  if (!additional.length) return existing;
  return validateVerificationPolicy({
    schema_version: 1, ...resourceDefaults(root), review_required: true,
    ...(existing ?? {}),
    protected_paths: [...new Set([...(existing?.protected_paths ?? []), ...additional.flatMap(item => item.protected_paths)])],
    checks: [...(existing?.checks ?? []), ...additional.flatMap(item => item.checks)]
  });
}

function workspaceEnvironment(root, directory) {
  if (directory === ".") return null;
  let parent = path.posix.dirname(directory);
  while (true) {
    const name = parent === "." ? "package.json" : `${parent}/package.json`;
    const text = manifestText(root, name);
    if (text) {
      const pkg = JSON.parse(text), members = Array.isArray(pkg.workspaces) ? pkg.workspaces : pkg.workspaces?.packages;
      const relative = parent === "." ? directory : directory.slice(parent.length + 1);
      if (Array.isArray(members) && members.some(pattern => typeof pattern === "string" && /^[A-Za-z0-9_@./*-]+$/.test(pattern) && !pattern.includes("..") && new RegExp(`^${pattern.split("*").map(part => part.replace(/[.]/g, "\\.")).join("[^/]*")}$`).test(relative))) {
        const locks = [["npm","package-lock.json"],["pnpm","pnpm-lock.yaml"],["yarn","yarn.lock"]].filter(([,file]) => fs.existsSync(path.join(root,parent,file)));
        const manager = pkg.packageManager?.split("@")[0] ?? locks[0]?.[0];
        if (locks.length !== 1 || manager !== locks[0][0]) throw new Error("Workspace needs one matching package-manager lockfile.");
        const lock = parent === "." ? locks[0][1] : `${parent}/${locks[0][1]}`;
        manifestText(root,lock,16*1024*1024);
        return {manager,lock,root:parent,protected_paths:[name,lock,...[".npmrc",".yarnrc.yml","pnpm-workspace.yaml"].map(file=>parent === "." ? file : `${parent}/${file}`)]};
      }
    }
    if (parent === ".") return null;
    parent = path.posix.dirname(parent);
  }
}

export function detectProjectPipeline(root, options = {}) {
  root = path.resolve(root);
  const applications = discoverApplications(root);
  if (!applications.length) return detectSinglePipeline(root, options);
  const checks = [], protectedPaths = new Set(); let primary;
  for (const app of applications) {
    const local = path.join(root, app.root);
    const environment = app.languages.includes("javascript") ? workspaceEnvironment(root,app.root) : null;
    if (environment) { app.workspace_root = environment.root; for (const file of environment.protected_paths) protectedPaths.add(file); }
    const policy = detectSinglePipeline(local, { ...options, packageEnvironment:environment, python: app.languages.includes("python") });
    primary ??= policy;
    const prefix = app.root === "." ? "" : `${app.root}/`;
    for (const item of policy.protected_paths ?? []) protectedPaths.add(prefix + item);
    for (const check of policy.checks) {
      const nested = app.root !== ".";
      checks.push({ ...check, ...(nested ? { id: `app-${crypto.createHash("sha256").update(app.root).digest("hex").slice(0, 8)}-${check.id}`, cwd: app.root } : {}), application: app.root,
        ...(check.mendix_contract ? { cwd: ".", mendix_contract: { ...check.mendix_contract, project: prefix + check.mendix_contract.project } } : {}) });
    }
  }
  return validateVerificationPolicy({ ...primary, ...resourceDefaults(root), applications: applications.map(({ root: directory, languages, workspace_root }) => ({ root: directory, languages, ...(workspace_root == null ? {} : {workspace_root}) })), protected_paths: [...protectedPaths], checks });
}

export function installDetectedPipeline(options) {
  const root = path.resolve(options.target ?? process.cwd()); const source = options.file ?? VERIFICATION_POLICY;
  const previous = fs.existsSync(path.join(root, source)) ? readDeliveryJson(root, source) : null;
  if (previous && !(previous.checks?.length === 1 && previous.checks[0].command === "configure-project-checks" && previous.checks[0].tool_version === "UNCONFIGURED")) throw new Error("Existing user policy is preserved. Use policy install without --detect or independently approved migration.");
  const policy = detectProjectPipeline(root);
  // Never change even a starter file if an operator has already pinned its content.
  if (controlEvents(root, "verification.policy").length) throw new Error("An existing pinned policy requires independent migration.");
  writeDeliveryJson(root, source, policy);
  return installVerificationPolicy({ ...options, target: root, file: source });
}
