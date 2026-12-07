# Application logging and error handling

The canonical `logging-and-error-handling` skill and rule apply across AI Agent
Kit adapters. They guide agents writing or reviewing application code; they do
not create conversation transcripts or change the kit's runtime logging.

The shared engineering principles load the rule for runtime changes. Feature,
bug-fix, code-review and observability skills compose the skill when relevant.
Dedicated English/Vietnamese requests can also select it through the skill router.
General feature/fix/review requests retain their primary workflow.

Canonical assets:

- [Skill](../assets/enterprise-ai-agent-os/.ai/skills-src/logging-and-error-handling/SKILL.md)
- [Situation guide](../assets/enterprise-ai-agent-os/.ai/skills-src/logging-and-error-handling/references/situations.md)
- [Rule](../assets/enterprise-ai-agent-os/.ai/rules/logging-and-error-handling.md)

The guide covers validation, permission denial, conflicts, dependencies, ambiguous
writes, transactions, jobs/batches, cancellation, resources, UI/async work,
configuration/defects and diagnostic sink failures. Apply only relevant rows.
Use existing loggers and typed error conventions; pure functions do not need
artificial logs or try/catch wrappers.

Bootstrap/update installs the shared `.ai` sources and generates skill resources
for selected adapters using the existing synchronizer. Adapters without native
skill discovery use their existing shared-file instructions. Generated mirrors
must not be edited directly. No `AGENTS.md` change is needed for this capability.

Examples: "Add structured logging and exception handling to the worker" or
"Thêm logging và xử lý ngoại lệ cho luồng thanh toán". A request to review stays
read-only; the skill never authorizes deployment or a new telemetry service.

These are agent guidance, not executable enforcement or a guarantee of host
behavior. Validate actual application success, failure and recovery paths after
applying them. Asset, routing and adapter checks establish distribution only.
