# Mendix skills and engineering rules

The opt-in Mendix extension installs four small skills and two scoped rules for
Codex and/or Claude Code. Ask in your normal chat; no extra account, prompt
framework or document download is needed. These additions are unreleased.

| Skill | Use |
| --- | --- |
| `mendix-development` | Bind the app/version/revision, select tools and route to relevant guidance. |
| `mendix-modeling` | Implement a feature or diagnosed fix, with domain/access, logic/UI and engineering-decision references. |
| `mendix-debugging` | Separate infrastructure, model, runtime and UI failures; reproduce before changing. |
| `mendix-review` | Review actual changes, requirement fit, compatibility and evidence without granting review authority. |

`mendix-model-safety.md` governs model boundaries, receipts, version qualification
and recovery. `mendix-engineering.md` governs intent, authorization, data impact,
regression evidence and honest completion reporting. Existing project conventions
remain applicable. Neither rule enables unsupported writes.

## Practical engineering knowledge

The modeling references cover module ownership and callable contracts; role,
entity and attribute access; transaction and error semantics; client/offline
boundaries; bounded retrieval and batch processing; concurrency and idempotency;
Marketplace dependencies; existing-data migrations; page bindings and failure
states; authored action/widget source; and operational recovery.

Each engineering decision links a trigger to a choice and evidence. There are no
universal activity-count limits, index-everything rules, automatic vendor upgrades,
or unconditional retries. References link to official Mendix documentation;
confirm the detected version before applying version-dependent behavior.

Examples of normal requests:

- “Fix totals when quantity is zero; keep existing order permissions.”
- “This page is slow with 20,000 orders; find the bottleneck before optimizing.”
- “Review whether another user's order can be read through this microflow.”
- “The payment call timed out: determine whether retry can duplicate the charge.”
- “Assess this module upgrade and list affected customizations before changing it.”

## Loading and compatibility

Canonical resources live in `.ai/skills-src`; only selected hosts receive copies
under `.agents/skills` or `.claude/skills`. Rules live under `.ai/rules`. All
relative skill/reference links resolve within each installed skill root.

For an enabled integration, context compilation selects the development entry
and both rules for Mendix words, scoped `.mpr`/`mprcontents` paths, or an explicit
Mendix skill route. Specialists and references are read on demand; an explicit
skill route includes that specialist. Unrelated tasks do not auto-load these
resources. A budget too small for mandatory context blocks the pack.

Installer and recovery share one resource inventory. Repeated setup preserves
local edits through existing three-way merge; an unknown/conflicting file stops
setup without overwriting it. Ordinary bootstrap leaves extension-owned skills
alone. Schema-1 state and old tool/receipt interfaces are retained.

After release, refresh an already enabled extension explicitly with
`ai-agent-kit update --apply --mendix`. The current candidate can be installed from
its built local package. This document does not imply that published npm 2.1.0
contains these changes. Reload the selected host after updating skills/config.

## Evidence boundaries

Installer, rollback, compiled-context and package checks establish availability
and compatibility for those scenarios. They do not prove an LLM always follows a
skill or that real tasks use fewer tokens. No paid-model benchmark is claimed.
Production/native writes remain disabled; Studio Pro and Windows acceptance are
not available in this environment. No dependency is downloaded merely to read
these bundled references.
