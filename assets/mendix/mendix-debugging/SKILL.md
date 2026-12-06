---
name: mendix-debugging
description: Diagnose Mendix model, runtime, permission, UI, or MCP/mxcli failures and verify a focused fix. Use for incorrect behavior, failed validation, stale reads or interrupted changes in an enabled kit project.
---

# Diagnose before changing the model

Start with [mendix-development](../mendix-development/SKILL.md) for binding and
rules. Establish expected versus observed behavior, triggering input, actor/role,
model version and revision. Use existing logs and tests first; request missing
reproduction details only if they affect the diagnosis.

Separate the failing layer:

| Observation | Next useful evidence |
| --- | --- |
| MCP tool missing or startup failure | Installed host configuration, reload/trust state and exact startup error; configuration is not activation proof. |
| Missing Java/validator/browser | `mendix_doctor`; distinguish prerequisite failure from a model defect. Do not start or provision a runtime implicitly. |
| Model consistency error | Exact validator diagnostic and affected document at this revision; separate baseline from newly introduced errors. |
| Wrong result, permission denial or UI failure | Focused reproduction, relevant model/callers, actor and runtime/browser evidence. |
| Stale reference or preview | Fresh relevant reads and a new preview; no force application. |
| Interrupted or uncertain mutation | Existing receipt/journal and `mendix_recover` in the original task/session; never repeat apply blindly. |

Form a falsifiable explanation and seek the smallest confirming observation.
Create or run a focused failing regression when the environment supports it;
do not report a reproduced defect from inspection alone. Known upstream issue
advice is a lead, not proof this app has that defect or that a workaround is safe.

For the fix, read [mendix-modeling](../mendix-modeling/SKILL.md) and its relevant
reference. Re-run the same regression and the adjacent failure/permission case.
Use [verification](../mendix-development/references/verification.md) to report
what was reproduced, what changed and what remains untested. Stop automatic
retries when tool output leaves a mutation's effect uncertain; keep evidence and
user edits intact while establishing the current state.
