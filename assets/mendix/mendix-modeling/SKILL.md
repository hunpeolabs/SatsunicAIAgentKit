---
name: mendix-modeling
description: Design and implement scoped Mendix domain-model, microflow, nanoflow, page, integration, or action changes in an enabled kit project. Use for feature work and the implementation phase of a diagnosed fix.
---

# Model a Mendix change

Start with [mendix-development](../mendix-development/SKILL.md) for binding,
rules and read/write capabilities. Load only the task-specific reference below.

Turn the request into a concrete example: actor/role, input or initial state,
expected result and relevant failure outcome. Resolve only missing business
decisions that change implementation; retain already-authorized scope. Inspect
one comparable local feature for naming, module boundaries and error handling.

- Entities, associations, roles or data retrieval: read
  [domain and access](references/domain-and-access.md).
- Microflows, nanoflows, pages, integrations or actions: read
  [logic and UI](references/logic-and-ui.md).
- Module boundaries, performance, dependencies, concurrency or release impact:
  read [engineering decisions](references/engineering-decisions.md).

Identify the smallest affected documents and callers. Prefer focused supported
ALTER operations to whole-document describe/exec round trips. Use grammar from
the pinned tool and features available in the detected model version; a newer
web example does not establish local support. Do not fabricate MDL or UUIDs.

Read [safe changes](../mendix-development/references/safe-changes.md) before
preview. For supported writes, bind exact changed file paths and useful model
postconditions to the intended behavior; preserve neighboring descriptions when
relevant. Inspect scope and semantic diff before applying the returned receipt.
If writes are disabled, finish the analysis and proposed change without applying
it through another tool. Label that result proposed, not implemented.

Re-read the changed models and execute the applicable checks from
[verification](../mendix-development/references/verification.md). A data-model
change needs a data-impact decision, not an implicit runtime migration.
