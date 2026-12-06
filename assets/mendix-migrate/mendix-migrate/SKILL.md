---
name: mendix-migrate
description: Reverse-engineer a Mendix application and rebuild its business functionality using the user's chosen frontend, backend language and database. Use for Mendix migration, conversion or rewrite requests, including continuation of that work.
---

# Rebuild a Mendix application

Work in the current coding-agent conversation. The user selects the target stack;
retain answered choices and scope. Research-only requests remain read-only.
Use the installed source MCP tools and the stable local helper
`node .ai-agent-kit/mendix-migrate/cli.mjs` from the source workspace. Its commands
are an internal agent interface, not a terminal checklist for the user.

Read `.ai/rules/mendix-migrate.md`, then
[rebuild](references/rebuild.md) for discovery, design and durable checkpoints.
Use [analysis](references/analysis.md) to extract a cited graph, trace entrypoints,
classify exclusions conservatively and map retained semantics to acceptance cases.
Read [semantics](references/semantics.md) before target design: extract applicable
source settings, inspect generated probes and freeze expected outcomes before
implementation checkpoints. During repair, use its counterexamples and source
owner traces to choose the next change.
Before completion read [verification](references/verification.md).

Confirm the selected app, version and revision. Bind an explicitly selected empty
target directory separate from the source. Record frontend, backend and database
from the conversation, asking only for unresolved material choices. The presence
of Java in the source does not select Java for the target. Normal source project
rules about preserving Mendix apply to development, not to the user's explicitly
requested rewrite into a separate target.

Extract business capabilities and evidence before designing the target. Do not
copy Mendix module boundaries, runtime scaffolding or metadata into the new app
by default. Keep required authorization, transactions, calculations, integrations
and background behavior. Explain any exclusion or intentional behavior change.

Build complete user journeys with actual frontend, backend and database. Adapt
to the selected stack using its current official documentation and existing kit
language guidance. Do not silently substitute an easier stack or leave business
features as mocks. Resume after interruption from retained task state and inspect
drift before changing files. Preserve developer edits.

The helper records local progress and runs checks; it cannot grant host/session
permissions, approve policy or provide independent review. Use the target's
ordinary kit verification and required review as well. Passing a scaffold build
does not prove a completed migration.
