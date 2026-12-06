# Language and toolchain support

The kit works inside the existing agent and project. It proposes verification
commands from project files, preserves existing policies and settings, and
requires current evidence before verified handoff. It does not replace the
application's build system or install every language SDK globally.

| Language | Automatic verification setup | Important boundary |
| --- | --- | --- |
| Rust | Cargo workspace format, check and tests; locked dependencies | Custom test harnesses/features/targets need project configuration; zero observed passing tests cannot satisfy the default test parser |
| Python | pytest or unittest; uv, Poetry, Pipenv, .venv or active Python; declared Ruff/mypy | Environment dependencies must be ready; no automatic global package installation |
| Python + Playwright | pytest-playwright with failure traces | The agent prepares configured browsers and application fixtures; missing browsers fail the check |
| TypeScript | Existing npm/pnpm/Yarn typecheck, test and build scripts | The project must actually configure its type checker and relevant tests |
| JavaScript | Existing npm/pnpm/Yarn check, lint, test and build scripts | A script's name does not prove test coverage; retain existing browser/e2e stages |
| Java | Maven test/package and Gradle check/assemble | Reuse wrappers and project configuration; custom modules/test layouts need explicit checks |
| C / C++ | CMake configure/build and CTest, including an unambiguous preset chain | No-tests is an error; cross toolchains, Make/Meson/Bazel and ambiguous presets need explicit configuration |
| Dart / Flutter | Format, analysis and tests with the correct SDK | Device integration, platform builds and release signing are separate obligations |
| Swift | Swift Package Manager build and tests | Xcode projects need an explicit scheme, destination and SDK; do not infer device/signing choices |
| Mendix | Version-bound model validation through the existing integration | A separate application behavior command is required; qualified model versions/platforms and host boundaries are documented in [Mendix support](mendix.md) |

Mixed supported manifests at the project root compose their checks. The kit does
not silently select the frontend and omit a detected backend. Component roots in
a monorepo remain explicit so a root result does not claim uninspected coverage.
Conflicting lockfiles or ambiguous target choices produce actionable setup
messages rather than silently selecting an environment.

## What gets installed

Installation detects the project first and copies only the matching language
profiles, plus the shared workflow and verification core. A Python project gets
Python guidance; it does not get Rust, Java or Swift profiles. Mixed projects get
the union of their detected languages. The installer does not install language
SDKs, compilers, browsers, linters or databases automatically.

The npm archive retains a small offline text catalog. Keeping these short files
in one version-bound package avoids extra language-package downloads, version
mismatches and an online dependency during task setup. This does not mean every
profile is copied into the project or loaded into the agent's context. Generic
workflow skills and shared risk profiles remain available across languages.

Task intake detects missing language support without modifying the project. If a
new component adds a language, the agent applies a local update from its installed
kit runtime within normal permissions. Users stay in chat. Existing pinned checks
remain unchanged and require reviewed migration for the new stack. New projects
without an established language show a keyboard picker: arrows move, Space toggles
one or more languages, and Enter continues only after a selection. Existing
projects detect and install their languages automatically, without asking.
Explicit choices are saved and retained through updates before source exists.

Updates remove only unchanged package-owned files for languages no longer present,
retain backups, and preserve custom or unverified files. A bounded incomplete scan
retains previously installed profiles rather than treating unseen languages as
removed. Generated kit files and dependencies do not count as application languages.

### New-project selection and unattended installs

The picker lists Python, TypeScript, JavaScript, Rust, Java, C, C++, Dart/Flutter,
Swift, Mendix, Go and HTML/CSS. C/C++ and TypeScript/JavaScript share their review
profiles. Escape or Ctrl+C cancels before kit files are written. A blank
`npm init` manifest and npm's default placeholder test do not select JavaScript.

Use the README's Codex or Claude Code command for an interactive npx install.
For npm dependency installation, use
`npm install --foreground-scripts @hunpeolabs/ai-agent-kit`.
[npm runs dependency scripts in the background by default](https://docs.npmjs.com/using-npm/config/#foreground-scripts);
the package cannot turn that parent-process option on itself. Without terminal
input, a new project must supply a choice; setup stops with actionable guidance
instead of hanging or claiming completion. Agent-driven bootstrap accepts
`--languages python,typescript`; unattended npm installation accepts
`AI_AGENT_KIT_LANGUAGES=python,typescript`. The agent obtains the user's choice in
chat before supplying it. At least one supported language is required, and
unknown values are rejected before writes. Existing projects need neither option.

Selecting Mendix guidance does not enable its optional model tooling; that
integration remains explicit. Selecting a language does not scaffold an
application, create a test suite, or approve verification. Installation retains
the existing Git/SVN working-copy prerequisite. Dry run previews without prompting
or writing. Existing code in a language without a dedicated profile keeps shared
guidance and needs project-defined checks; it does not trigger a new-project picker.

## What the agent does

1. Inspect the project and reuse its SDK, environment and commands.
2. Resolve available setup steps in chat and show remaining prerequisites clearly.
3. Review and pin the proposed verification policy through existing authority.
4. Run required checks and applicable resource probes, handle failures, and obtain
   the required independent review.
5. Report observed results, impact, evidence and limitations before handoff.

Existing pinned policies are preserved and need reviewed migration. Language
profiles guide review of ownership, async behavior, concurrency, resource cleanup,
security and platform compatibility; they are not themselves executable tests.
See the shipped [agent setup guide](../assets/enterprise-ai-agent-os/.ai/guides/language-verification.md).

## Qualification

The native-command qualification completed on 2026-12-04, before selective
installation and the language picker were added:

| Check | Observed result |
| --- | --- |
| Language discovery, installation and failure cases | 32 passed |
| Verification, review and completion regressions | 68 passed |
| Full repository suite before the final CMake regression fix | 639 passed; 24 native SVN cases skipped because the client was unavailable |
| Native projects on macOS arm64 | 10/10 passed: Python unittest, Python + Playwright, JavaScript, TypeScript, Rust, C, C++, Dart, Swift and Java/Maven |
| Mendix 11.13.0 on Linux x64 | Model validation, installed verification command and two business assertions passed after both assertions reproduced the bug |
| Packed installation and update | Passed, including customization preservation and completion hooks |

Each native scenario passes with working code, rejects the deliberately broken
implementation, and preserves its pinned policy after generated build output.
Gradle, Flutter SDK selection and uv/Poetry/Pipenv selection have fixture coverage;
this run does not claim native execution of those variants. Xcode schemes,
Windows toolchains and native Studio Pro were not qualified here.

The detection/installation harness covers positive and negative scenarios across
all listed stacks. A separate native harness runs disposable projects, verifies
working behavior, changes the implementation to break that behavior, and requires
the same test command to reject it. Fixtures, native tool results and real Mendix
model qualification are reported separately.

[Native-command validation record](assets/benchmarks/language-support-validation-2026-12-04.json)
contains the executed matrix, source identity, logs and platform limits. This
change remains local until a release publishes the tested package. No test run
establishes perfect code or qualifies every operating system/framework version.

See [selective installation and picker validation](selective-language-installation.md)
for the subsequent install-flow changes and their separate evidence.

## Upstream behavior used by the adapters

- [Cargo test and locked dependencies](https://doc.rust-lang.org/cargo/commands/cargo-test.html)
- [pytest exit codes](https://docs.pytest.org/en/stable/reference/exit-codes.html)
- [uv environment synchronization](https://docs.astral.sh/uv/concepts/projects/sync/)
- [Playwright Python failure traces](https://playwright.dev/python/docs/trace-viewer-intro)
- [Gradle Java verification lifecycle](https://docs.gradle.org/current/userguide/java_plugin.html)
- [CTest and no-tests handling](https://cmake.org/cmake/help/latest/manual/ctest.1.html)
- [Dart and Flutter testing](https://dart.dev/tools/dart-test)
- [Swift package tests](https://docs.swift.org/main/documentation/packagemanagerdocs/swifttest/)
- [Mendix build tooling](https://docs.mendix.com/refguide/mxbuild/)
