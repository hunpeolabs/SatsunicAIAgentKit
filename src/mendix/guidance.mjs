// One inventory for installation, recovery allowlists and context selection.
export const MENDIX_SKILLS = {
  "mendix-development": ["SKILL.md", "references/safe-changes.md", "references/verification.md"],
  "mendix-modeling": ["SKILL.md", "references/domain-and-access.md", "references/logic-and-ui.md", "references/engineering-decisions.md"],
  "mendix-debugging": ["SKILL.md"],
  "mendix-review": ["SKILL.md"]
};
export const MENDIX_RULES = ["mendix-model-safety.md", "mendix-engineering.md"];
export function mendixGuidanceKind(rel) {
  if (MENDIX_RULES.some(name => rel === `.ai/rules/${name}`)) return "core";
  for (const skill of Object.keys(MENDIX_SKILLS)) {
    if (!rel.startsWith(`.ai/skills-src/${skill}/`)) continue;
    return rel === `.ai/skills-src/${skill}/SKILL.md` ? (skill === "mendix-development" ? "core" : "specialist") : "reference";
  }
  return null;
}
export function isMendixTask(task, intentText) {
  return /\b(mendix|microflow|nanoflow|mpr|mxcli)\b/i.test(intentText)
    || (task.capability?.allowed_paths ?? []).some(rel => /(?:\.mpr(?:$|[/*])|(?:^|\/)mprcontents(?:\/|$))/i.test(String(rel).replaceAll("\\", "/")))
    || /^mendix-(development|modeling|debugging|review)\//.test(task.skill_routing?.skill ?? "");
}
