# Project structure and file placement

AI Agent Kit's shared `organize-project-structure` skill and `project-structure`
rule guide agents before creating, moving or renaming code, tests and resources.
They follow the target project's conventions across languages and frameworks.

- [Canonical skill](../assets/enterprise-ai-agent-os/.ai/skills-src/organize-project-structure/SKILL.md)
- [Placement decisions](../assets/enterprise-ai-agent-os/.ai/skills-src/organize-project-structure/references/placement-decisions.md)
- [Shared rule](../assets/enterprise-ai-agent-os/.ai/rules/project-structure.md)

Agents inspect package ownership, existing implementations, dependencies and build
configuration before selecting a path. They explain the placement briefly and
check imports, exports, build inclusion, test discovery and affected consumers.
Private helpers stay local unless real compatible consumers justify sharing.
Reorganization preserves public contracts and stays within the requested scope.

The core engineering guidance activates the rule for file additions and moves.
Implementation, bug-fix, code-review and architecture-review skills compose the
placement skill where relevant. Dedicated English/Vietnamese structure requests
can also route directly to it. Existing feature/fix/review routes stay primary.
Read-only questions and reviews never authorize a reorganization.

Bootstrap/update installs canonical `.ai` assets and generates resources for the
selected adapters through the existing synchronization mechanism. This is a kit
capability; it requires no change to `AGENTS.md` or host-specific SDK.

This addition supplies guidance and review criteria, not a universal directory
schema or new executable placement gate. Existing allowed-path controls govern
permission. Actual placement quality still depends on repository evidence and
project checks; distribution tests do not certify every model's decisions.
