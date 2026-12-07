# Verification in existing projects

Keep the user in their agent chat. Detect the existing toolchain, prepare the
project checks, resolve local prerequisites within the user's permissions, and
show progress and a final report. Do not ask users to learn kit commands.

## Selective installation

The shared core is always installed. Only detected language profiles are copied
into the project; the small offline catalog remains in the version-bound kit
package. No language SDK, compiler, linter, browser or database is installed just
because the kit supports it. Generic workflow skills are shared across languages
and loaded into task context only when relevant.

At task intake, inspect `language_support`. When it is `REFRESH_REQUIRED`, use
`.ai/scripts/kit.mjs update --apply` through the agent's normal tool permission to
refresh from the installed package. This is a local operation, not a registry
upgrade. Do it before implementation; preserve read-only requests. The user stays
in chat and does not need to run another command. Recheck the reported status.
Updates add newly detected language guidance and retire unchanged kit-owned
profiles for removed languages, with a backup. Customized or unverified files are
preserved and reported. Existing pinned verification policy is never replaced;
review new language checks through its normal migration flow.

An empty project starts with the shared core. After the project creates its
language manifests or source files, refresh once. Do not infer an entire stack
from a request mentioning a language. In monorepos, all observed components can
receive guidance; each task still selects its component's verification commands.

## Supported setup

| Stack | Automatic project detection | Verification proposal |
| --- | --- | --- |
| JavaScript / TypeScript | package.json and npm, pnpm or Yarn lockfile | Existing check script or lint, syntax, typecheck, test, build scripts; preserve their arguments and configuration |
| Python | pyproject.toml, requirements.txt, setup.cfg/setup.py, Pipfile or root test layout | Existing uv/Poetry/Pipenv environment, local .venv or active Python; pytest or unittest, declared Ruff and mypy |
| Python + Playwright | pytest-playwright dependency | Run pytest with failure traces; browser fixtures and application startup remain project-owned |
| Rust | Cargo.toml and test functions | Workspace format/check/test with locked dependencies; require observed passing tests |
| Java | Maven with tests, or Gradle with tests | Maven test/package; Gradle check/assemble with the project wrapper when present |
| C / C++ | CMakeLists.txt | Configure, build and CTest; zero discovered tests fails. Reuse one matching configure/build/test preset chain |
| Dart / Flutter | pubspec.yaml and test sources | Format check, analysis and tests; Flutter uses its SDK, not standalone Dart test |
| Swift | Package.swift and Tests | Swift package build and tests; honor Package.resolved when present |
| Mendix | .mpr model | Existing matching model validator through the kit integration, plus a separate required behavior command |

Existing `.ai/verification.json` is preserved. Detection proposes checks; it does
not pin its own policy or grant independent-review authority. Multiple supported
root stacks compose their checks. Component directories in a monorepo must be
selected explicitly; a root pass does not certify undiscovered components.

## Before first execution

1. Read the installed setup report and detected check list. Inspect existing
   scripts and assertions; a script named `test` is not evidence of coverage.
2. Confirm project SDK versions, lockfiles and environment. Prepare missing tools
   through the project's normal setup, within native permissions. Verification
   detection never installs global packages or silently changes lockfiles.
   uv verification uses `--locked --no-sync`; sync the approved environment first.
3. For Playwright, check that the selected interpreter has the plugin and that
   configured browsers launch. Install only required browsers when authorized.
   Use a dedicated browser cache for qualification and set `PLAYWRIGHT_SKIP_BROWSER_GC=1`
   when sharing an existing cache, so setup does not remove another project's browsers.
   Reuse existing fixtures/base URL/server lifecycle; do not start production
   services. Keep traces local and review them for sensitive data before sharing.
4. Confirm nonempty meaningful tests. Add focused positive and failure/recovery
   cases for changed behavior. Rust and unittest parsers reject empty/entirely
   skipped runs; pytest and CTest retain their failure for empty collections.
5. For Mendix, prepare the existing integration and matching validator, then
   replace `configure-mendix-behavior-tests` with the real project regression
   command before pinning. Model validation cannot prove microflow/page behavior.
6. Review and pin the commands, protected inputs and required reviewer through
   the existing policy process. Configure applicable resource probes and budgets.
7. Run the handoff tier. Fix failures within the bounded repair process, rerun
   affected checks, review current evidence, then write the handoff report.

The report distinguishes setup, executed tests, skipped/not-run checks and native
host readiness. Record actual commands, versions, environment, positive/negative
results and evidence locations. A compiler or fake subprocess fixture does not
prove an application or platform works.

## Explicit configuration cases

Use the existing verification policy for Xcode projects (scheme, destination,
SDK and signing), Make/Meson/Bazel projects, custom test harnesses, cross builds,
ambiguous CMake presets, nonstandard test directories and component monorepos.
The agent should read existing scripts and configure these choices in chat;
never guess the deployment target, drop a stack, or substitute an echo command.
Conflicting package-manager lockfiles require a deliberate environment choice.

Reuse repository formatting conventions. Apply sanitizers, security scanners,
coverage thresholds and platform builds when the project/risk requires them;
they are not universally installed or certified by language detection. Unknown
resource impact remains conservative; use reviewed scope rather than treating
an unsupported dependency resolver as complete coverage.

### New projects

Existing projects select detected languages automatically. On a new project,
terminal setup offers arrows to move, Space to select multiple languages and
Enter to continue, with at least one required. For setup through chat, ask the
user which languages they intend to use before passing `--languages` to bootstrap.
Do not infer that installing the kit with npm makes a Python or empty project a
JavaScript application. Persisted user choices survive refresh until explicitly
changed. npm's picker requires `--foreground-scripts`; unattended npm setup can
use `AI_AGENT_KIT_LANGUAGES`. Missing non-interactive choices stop setup before kit
writes. A selected profile does not install its SDK or authorize optional Mendix
model tooling.

## Changed applications and languages

New detected policies bind checks to an `applications` inventory and each check's
repository-relative `cwd`. Before handoff, the runner maps real Git changes and
known dependency callers to that inventory. Read `selection.applications` and
selected/excluded reasons; do not substitute a command from another language.
An unknown dependency boundary widens checks. Package-name dependencies keep the
declared workspace group together. Root-wide obligations and Mendix checks remain
required. Existing custom policies are retained and report `LEGACY_UNSCOPED`.

A new app or uncovered source language reports `SETUP_REQUIRED` and blocks before
unrelated checks execute. Prepare the real checks and use the existing reviewed
policy migration; do not auto-approve new obligations, remove failing checks or
claim that another app's passing tests cover the new code. Helpers under `scripts`
and `tools` are tooling, not proof of a second application test suite. Keep their
validation in the project's explicit build/tooling checks.

Missing executables, recognized missing Python test-tool modules and recognized
missing JDK setup are environment failures. Repair the selected environment; do
not change business logic to hide these failures. Other nonzero exits still need
diagnosis; automatic classification does not recognize every tool-specific error.
