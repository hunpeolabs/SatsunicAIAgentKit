---
name: organize-project-structure
description: Choose and review package, module, folder and test placement before creating, moving or renaming code files, or when organizing a project tree. Follow the repository's ownership, dependency and build conventions without imposing a universal layout or reorganizing unrelated code.
---

# Organize Project Structure

Put code in the module that owns its behavior and can depend on it legitimately.
Use this skill for file creation, relocation and structure reviews across all kit
adapters. Read `.ai/rules/project-structure.md`; consult only relevant rows of
[placement decisions](references/placement-decisions.md). An explanation or
review request does not authorize moving files.

## Inspect before choosing a path

Identify the actual repository/workspace root and the owning package or build
target. Read applicable local instructions, architecture decisions, package/build
manifests and source/test inclusion rules. Inspect nearby implementations with
the same responsibility and their callers. Use available repository indexes;
when unavailable, inspect current source directly and state coverage limits.

Search for an existing implementation before creating a file. Apply the kit's
reuse guidance when extending existing code is sufficient. Names such as
`utils`, `shared` or `common` are not evidence of appropriate ownership.

Choose placement from:

- Domain/feature ownership and the responsibility of the code.
- Existing layer and dependency direction, including client/server separation.
- Package visibility, import/export contracts and runtime/build target.
- Established naming, casing, source, test, fixture and asset conventions.

Use representative source and configuration evidence to resolve conflicting
examples; an accidental legacy location is not a new convention. If important
ownership or public-contract choices remain ambiguous, explain the concrete
alternatives and ask only for that decision. Routine placement within established
conventions does not require a new approval round.

## Make the smallest structure change

Before writing, state the intended path, owning module, reason and a supporting
source/config reference in the task's existing plan or change note. For a small
change, a single sentence is enough; do not create a separate report or diagram.
Apply the same reasoning to tests and supporting resources.

Keep feature-private code within its owner. Create a shared module only for real
consumers with compatible contracts and an acceptable dependency direction.
Do not create parallel source roots, redundant packages, empty folder scaffolds
or a new architecture just to make the tree look uniform. In a fresh project,
use the selected toolchain's conventions and the smallest structure needed for
the requested behavior; do not select a framework merely to decide a path.

For authorized moves/renames, inspect all consumers before moving: static and
dynamic imports, public exports, package metadata, code generation, test discovery,
build/project files, resource paths and deployment configuration. Update affected
references together and preserve unrelated WIP. Do not silently turn a public
module move into an API break, rewrite immutable migrations, or move generated
output instead of its authoritative source. Broader restructuring stays outside
a bounded feature or bug fix unless the user requests it.

## Verify placement, not just existence

Use the actual project checks for the affected package and consumers. Verify:

- The new/moved source is included in the intended build/runtime target.
- Imports, visibility and exports resolve; boundary rules and cycle checks pass
  where configured. Inspect relevant dependency edges if no such check exists.
- The intended tests are discovered and execute; a green run with the new tests
  excluded is not placement evidence.
- Renames leave no broken old references, unintended duplicate implementation or
  casing conflict. Check dynamic/resource references separately where needed.

Report the final paths and ownership rationale, actual checks and any unresolved
consumer/build coverage. Authorized write paths establish permission, not correct
architectural placement. These instructions guide agents; they are not a new
runtime enforcement gate or proof of every host/model's behavior.
