---
name: mendix-review
description: Review a Mendix change for requirement match, model integrity, access control, data impact and regression evidence. Use for requested review or assessing a Mendix change before handoff; it does not grant independent-review authority.
---

# Review a Mendix change

Start with [mendix-development](../mendix-development/SKILL.md) for binding and
rules. Review is read-only unless fixing findings is in the user's scope. Bind
the review to the actual before/after revision, intended behavior and candidate
diff; a generated plan or author summary is not the changed model.

Check the affected surface, loading only the matching modeling reference:

- [Domain/access](../mendix-modeling/references/domain-and-access.md): data shape,
  deletion/migration effects, role mappings and record/attribute restrictions.
- [Logic/UI](../mendix-modeling/references/logic-and-ui.md): return contracts,
  branches, transaction/error semantics, external effects, bindings and failures.

- [Engineering decisions](../mendix-modeling/references/engineering-decisions.md):
  module boundaries, measured performance, concurrency and release compatibility.

Check unexpected files and unsupported round trips, including preserved local
work and MPRv2 companion files. MDL equality does not prove hidden BSON metadata
was preserved. An allowed MPRv1 file can contain many unrelated documents.

Evaluate evidence separately: model consistency, intent assertions, behavior
regression, access-denied cases and UI/runtime observations. Confirm tests target
the changed revision and the requested outcome; zero executed assertions or
missing environments cannot establish a passing regression. Consult
[verification](../mendix-development/references/verification.md).

For each actionable finding, give the affected document/path, trigger, observable
consequence and a focused correction. Distinguish reproduced defects from
unverified risks and missing evidence. If no defect is found, say so with the
review scope and limitations; do not invent findings. Self-review does not satisfy
a project policy requiring a separate authenticated reviewer, and this skill
must not create that identity or sign its own independent approval.
