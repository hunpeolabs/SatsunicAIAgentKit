import { LANGUAGE_CHOICES, parseLanguages } from "./language-picker.mjs";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { detectProfile } from "./detect.mjs";
import { hasSymlinkComponent, assertTaskWorkspaceTarget } from "./paths.mjs";

const definitions = {
  python: ["python"], java: ["java"], "typescript-javascript": ["node", "javascript", "typescript"],
  go: ["go"], rust: ["rust"], "c-cpp": ["c", "cpp"], dart: ["dart", "flutter"],
  swift: ["swift"], mendix: ["mendix"], "frontend-html-css": ["htmlCss", "react", "angular"]
};
const profilePath = name => `.ai/quality-profiles/${name}.yaml`;
const modelCheck = ".ai/scripts/check_mendix_model.mjs";
export const LANGUAGE_ASSETS = [...Object.keys(definitions).map(profilePath), modelCheck];
const hash = value => crypto.createHash("sha256").update(value).digest("hex");

export function previousLanguageProfiles(installation) {
  return [...new Set([...(installation?.languageSelection?.profiles ?? []), ...(installation?.managedFiles ?? []).map(entry => entry.path.match(/^\.ai\/quality-profiles\/([^/]+)\.yaml$/)?.[1]).filter(name => name && Object.hasOwn(definitions, name))])];
}
export function selectLanguageSupport(detection, previousProfiles = [], requestedLanguages = []) {
  const requested = requestedLanguages.length ? parseLanguages(requestedLanguages) : [];
  const explicitProfiles = requested.map(id => LANGUAGE_CHOICES.find(choice => choice.id === id).profile);
  const detected = Object.entries(definitions).filter(([, keys]) => keys.some(key => detection.technologies?.[key])).map(([name]) => name).sort();
  const profiles = [...new Set([...detected, ...explicitProfiles, ...(detection.incomplete ? previousProfiles.filter(name => Object.hasOwn(definitions, name)) : [])])].sort();
  const paths = profiles.map(profilePath);
  if (profiles.includes("mendix")) paths.push(modelCheck);
  return { schema_version: 1, mode: "project", requested_languages: requested, detection_incomplete: Boolean(detection.incomplete), profiles, paths, omitted: LANGUAGE_ASSETS.filter(file => !paths.includes(file)), sdk_installation: "NONE", detection_scope: "Bounded project scan; generated kit files and dependency directories excluded" };
}
export function includeLanguageAsset(file, selection) {
  return !LANGUAGE_ASSETS.includes(file) || selection.paths.includes(file);
}
export function filterLanguageAssets(files, selection) {
  for (const file of [...files.keys()]) if (!includeLanguageAsset(file, selection)) files.delete(file);
  // Installed manifests describe the installed contract, not the entire package catalog.
  const manifest = files.get(".ai/manifest.yaml");
  if (manifest) files.set(".ai/manifest.yaml", manifest.split("\n").filter(line => {
    const file = line.match(/^\s*-\s+"(\.ai\/[^"]+)"\s*$/)?.[1];
    return !file || includeLanguageAsset(file, selection);
  }).join("\n"));
  return files;
}
export function inspectLanguageSupport(root, { installationRoot = root } = {}) {
  try {
    if (!root) return { status: "NOT_INSTALLED", missing: [] };
    if (!fs.existsSync(root)) {
      if (!installationRoot || !fs.existsSync(installationRoot)) return { status: "NOT_INSTALLED", missing: [] };
      assertTaskWorkspaceTarget(installationRoot, { target: root });
      root = installationRoot; // A new module inherits its existing workspace's guidance.
    }
    // The route supplies the owning workspace; never search arbitrary ancestors.
    installationRoot = path.resolve(installationRoot ?? root);
    root = path.resolve(root);
    const lexicalRelative = path.relative(installationRoot, root);
    const linkedTarget = lexicalRelative && !lexicalRelative.startsWith("..") && !path.isAbsolute(lexicalRelative) && hasSymlinkComponent(installationRoot, lexicalRelative);
    // Native canonicalization also resolves Windows short/long path aliases.
    installationRoot = fs.realpathSync.native(installationRoot);
    root = fs.realpathSync.native(root);
    const relative = path.relative(installationRoot, root);
    if (linkedTarget || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) || (relative && hasSymlinkComponent(installationRoot, relative))) {
      return { status: "INSPECTION_FAILED", missing: [], reason: "Task target is outside its installation workspace", next_action: "Resolve the task to its own repository before implementation." };
    }
    // A nested repository owns its own configuration, even inside a workspace.
    for (let directory = root; directory !== installationRoot; directory = path.dirname(directory)) {
      if (fs.existsSync(path.join(directory, ".git")) || fs.existsSync(path.join(directory, ".ai-agent-kit/installation.json"))) {
        installationRoot = directory; break;
      }
    }
    const metadata = ".ai-agent-kit/installation.json";
    if (hasSymlinkComponent(installationRoot, metadata)) throw new Error("Unsafe installation metadata path");
    if (!fs.existsSync(path.join(installationRoot, metadata))) {
      // Installed assets surviving a lost manifest are incomplete setup, not an opt-out.
      if (fs.existsSync(path.join(installationRoot, ".ai/manifest.yaml"))) throw new Error("Installation metadata is missing while kit assets remain. Restore .ai-agent-kit/installation.json from a known-good backup.");
      return { status: "NOT_INSTALLED", missing: [] };
    }
    const installed = JSON.parse(fs.readFileSync(path.join(installationRoot, ".ai-agent-kit/installation.json"), "utf8"));
    const selection = selectLanguageSupport(detectProfile(root), previousLanguageProfiles(installed), installed.languageSelection?.requested_languages ?? []);
    const missing = selection.paths.filter(file => !fs.existsSync(path.join(installationRoot, file)) || hasSymlinkComponent(installationRoot, file) || !fs.lstatSync(path.join(installationRoot, file)).isFile());
    return { status: missing.length ? "REFRESH_REQUIRED" : selection.detection_incomplete ? "PARTIAL_SCAN" : "READY", installation_root: installationRoot, detection_incomplete: selection.detection_incomplete, profiles: selection.profiles, missing,
      next_action: missing.length ? "Use the installed version-bound runtime to apply a local kit update before implementation. It adds detected language guidance without downloading SDKs or changing the pinned verification policy. Keep the user in this chat." : selection.detection_incomplete ? "Inspect the intended component; this bounded scan cannot establish complete language coverage." : null };
  } catch (error) { return { status: "INSPECTION_FAILED", missing: [], reason: error.message, next_action: `Restore readable, valid installation metadata and project paths before implementation. ${error.message}` }; }
}

// Retire only unchanged package-owned language files. Customized/unverified files
// remain on disk and retain ownership history; deletion is never inferred from a name.
export function retiredLanguageDecision(root, entry) {
  if (!LANGUAGE_ASSETS.includes(entry.path)) return null;
  const preserve = reason => ({ path: entry.path, mode: entry.mode, action: "PRESERVE_RETIRED", reason });
  if (hasSymlinkComponent(root, entry.path)) return preserve("unused language asset has a symlink; preserved");
  const file = path.join(root, entry.path);
  if (!fs.existsSync(file)) return { path: entry.path, mode: entry.mode, action: "FORGET_MISSING_LANGUAGE", reason: "unused language asset is already absent" };
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink > 1 || stat.size > 2 * 1024 * 1024) return preserve("unused language asset is not a bounded regular file");
  const local = fs.readFileSync(file, "utf8");
  if (entry.baseKind !== "upstream" || entry.generatedFrom !== `package:assets/enterprise-ai-agent-os/${entry.path}` || !entry.baseSha256 || hash(local) !== entry.baseSha256) return preserve("unused language asset has local edits or unverified ownership");
  return { path: entry.path, mode: entry.mode, action: "REMOVE_UNUSED_LANGUAGE", reason: "unchanged package-owned language support is no longer needed; backup retained", local };
}
