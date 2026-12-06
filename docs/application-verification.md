# Verification follows the changed application

New automatic policies discover supported app roots from bounded manifests and
bind each check to its app and working directory. The runner uses actual Git
changes (including new/deleted files), source extensions and known dependency
callers to select applicable app checks. It does not guess a different command
from the chat text or execute discovered commands before the policy is pinned.

For example, independent `backend/pom.xml` and `worker/pyproject.toml` produce
Maven checks in `backend` and Python checks in `worker`. A change to an app can
exclude an unrelated app only when impact evidence is complete. Unknown impact,
shared configuration or unresolved dependencies widens verification. A root-wide
check is always retained. Reports explain the changed app/language and why each
check ran or was excluded.

## Discovery and environment

- npm/pnpm/yarn, Maven/Gradle, Python, Go, Cargo, CMake, Dart/Flutter, Swift Package
  Manager and Mendix use their supported existing detection rules.
- Nested apps get stable check IDs and repository-relative working directories.
  Executable identity, receipts, protected inputs and staged checks use that cwd.
- `package.json` workspace members can inherit a matching ancestor lockfile and
  package manager. The declared workspace group stays in scope for package-name
  dependencies. This is intentionally broader than a proven per-package graph.
- Declared Maven modules use the parent reactor and its test sources.
- A root `requirements.txt` used only for tooling beside another app does not
  invent a Python application test obligation. Real Python test/source evidence
  retains Python checks. Generated kit files, dependencies, samples and fixtures
  do not create applications. Nested repositories and symlinks are not traversed.
- Missing executables or recognized missing pytest/ruff/mypy/JDK dependencies
  report `UNAVAILABLE`; they remain blocking setup problems. Other failures still
  require diagnosis. No SDK or dependency is silently installed by discovery.

## New code cannot inherit unrelated evidence

Before execution and completion, policies with an app inventory compare changed
sources to their bindings. A new application or source language without coverage
reports `SETUP_REQUIRED`. The pipeline stops before executing unrelated checks.
The agent prepares real test commands and uses the existing reviewed policy
migration. Automatic discovery is not authority to approve its own checks.

For a normal change to a covered app, the agent uses the existing handoff command:

```sh
node .ai/scripts/kit.mjs runtime check run --id TASK --tier handoff
node .ai/scripts/kit.mjs runtime task verify --id TASK
```

`selection.applications` includes status, changed path/app/language mappings,
affected apps, scope widening and setup blockers. Selected/excluded checks include
app/cwd and selection reasons. A later edit invalidates existing execution evidence.

## Compatibility and limits

Existing policies are preserved. Policies without `applications` remain
`LEGACY_UNSCOPED` and keep their previous execution obligations; migrate them once
to adopt component selection. Existing root commands keep their command and IDs.
Mendix minimum model/behavior obligations and migration admission remain enforced.
No native/model write capability is enabled by application detection.

Discovery is bounded to 10,000 entries, depth 12, 100 candidate roots and 40 final
applications; the existing policy limits checks/protected paths too. Ambiguity or
budget exhaustion requires explicit configuration, not a guessed pass. Complex
workspace layouts (including pnpm YAML-only membership), custom build systems,
Xcode schemes and unsupported languages require explicit checks. An uncovered language in changed helpers requires an explicit tooling check;
helpers are not silently certified by application tests. Cross-service behavioral dependencies
cannot always be inferred from imports; keep explicit integration/root checks.

This feature selects verification scope and execution environments. It does not
prove assertion quality, full semantic coverage or autonomous agent correctness.
