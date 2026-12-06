# Selective language installation

## Overview

Existing projects detect their languages and install matching guidance without
asking the user. New projects without an established language show a keyboard
picker. Use arrows to move, Space to select one or more languages, and Enter to
continue. An empty selection cannot proceed. SDKs remain project-managed.

The shared workflow and verification core stays available. The npm archive keeps
a small offline catalog, while installation copies only matching language assets
into the project. Task intake detects new language requirements and directs the
agent to refresh local guidance through its installed runtime.

## Design decision

| Approach | Project files | Adding a language | Decision |
| --- | --- | --- | --- |
| Copy every language profile | Includes unused language files | Already present | Replaced |
| Download a separate package for each language | Selective | Requires acquisition and version coordination | Unnecessary for this small text catalog |
| Bundle the catalog; install selected profiles | Selective | Local, version-bound refresh | Implemented |

The catalog contains 11 language assets totaling 97,288 bytes before compression;
the measured gzip bundle is 27,493 bytes. This design adds no npm dependencies.
It does not claim the whole npm package is smaller, nor establish token, time or
cost savings for real coding tasks.

## User flow

- Existing Python, Rust or mixed projects: detect and proceed automatically.
- New project: display all available choices; require one or more selections.
- Choices: Python, TypeScript, JavaScript, Rust, Java, C, C++, Dart/Flutter, Swift,
  Mendix, Go and HTML/CSS. Related languages share their existing review profile.
- Preserve explicit choices before source files exist, including on reinstall and
  local update. Future source detection adds matching profiles to those choices.
- Cancel with Escape or Ctrl+C before any kit files are written.
- Dry run previews the current selection without prompting or writing.
- Existing unsupported-language source gets shared guidance and needs its own
  verification commands; it does not trigger the new-project picker.
- Selecting Mendix guidance does not opt into its separate model toolchain.

The Codex and Claude npx commands are unchanged. npm dependency installation uses
`npm install --foreground-scripts @hunpeolabs/ai-agent-kit` for keyboard input.
[npm backgrounds dependency scripts by default](https://docs.npmjs.com/using-npm/config/#foreground-scripts).
A package cannot enable that parent-process setting itself. In agent chat, the
agent asks for the user's choice and supplies `--languages` to bootstrap. For
unattended npm installs, `AI_AGENT_KIT_LANGUAGES=python,typescript` supplies the
choice. Without input or an explicit choice, new-project setup stops with clear
instructions rather than hanging or reporting completion.

Installation continues to require a Git or SVN working copy. It installs
engineering guidance and verification machinery, not an application scaffold.
Selecting a language does not create tests, approve policy, or qualify the SDK.

## Root causes and fixes

- Generated kit Python/JavaScript files polluted subsequent language discovery.
  Exclude kit directories and dependency/build output from the project scan.
- Installing the kit with npm could make a Python project appear to need a Node
  application pipeline. Ignore kit-only dependency manifests. An empty npm-init
  manifest and its placeholder test also do not choose JavaScript for a new project.
- Every language profile was copied into every installation. Filter assets before
  reading them, and keep the installed manifest consistent with the selection.
- Removed languages could leave unused files. Retire only unchanged, verified
  package-owned assets; back them up, retain custom files, and support rollback.
- A bounded scan could miss a component. Preserve previously known support on an
  incomplete scan and report the coverage limit.
- The first real picker run printed DONE but left stdin flowing, keeping npm alive.
  Restore terminal mode and pause previously idle stdin. The regression and final
  packed terminal harness verify exit without another keypress or EOF.

## Impact and affected code

- `src/detect.mjs`: project-only, bounded discovery and empty-manifest handling.
- `src/language-support.mjs`: selection, saved preferences, asset filtering,
  refresh inspection and safe retirement.
- `src/language-picker.mjs`: dependency-free keyboard interaction and validation.
- `src/bootstrap.mjs`, `src/cli.mjs`, `src/postinstall.mjs`: automatic existing
  setup, required new-project selection and saved installation metadata.
- `src/update.mjs`, `src/file-ops.mjs`: preserved preferences, backups and rollback.
- `src/setup-report.mjs`, `src/workflow-routing.mjs`: report selected profiles and
  identify missing guidance at task intake.
- Shipped validator, core guidance, setup guide and README: match selective installs.

Existing pinned verification policies remain unchanged. A new stack still needs
its checks configured through the existing reviewed policy process. Custom and
unverified language files are preserved, including unsafe link targets. The
catalog's presence in npm does not load every profile into the agent's context.
Shared workflow skills, risk profiles and selected host adapters remain installed.

## Runtime integration

Task intake and resume resolve component guidance against the installed workspace.
The normal handoff shows missing support and the local refresh action. Nested
repositories retain their own installation boundary. Compiled execution context
always includes a compact pointer to matching profiles, even when the task does
not mention a language; it does not load the entire catalog. Missing or unsafe
support blocks managed-worker dispatch and compiled context readiness until it is
repaired. Required verification policy and independent review remain unchanged.

The installed configuration validator checks the selected host adapters. A
Codex-only or Claude-only setup does not require other hosts' files, and missing
optional search integrations use the documented native-search fallback. Missing
required files return a readable failure instead of a traceback.

Completion rechecks language support against the current project. Missing or
unsafe guidance blocks native Stop and verified handoff even when configured
tests pass. A local refresh can restore guidance without changing the pinned
verification policy. Component tasks use their owning workspace's verification;
symlinks, nested repositories and outside targets cannot borrow that boundary.

Selected-host configuration validation checks lifecycle and guard commands under
their actual events for both Codex and Claude. Missing or malformed hooks fail
with readable diagnostics; configuration success does not grant host hook trust.

Native task binding and direct managed execution use the same workspace boundary
as completion. New modules can bind before their directory exists; nested
repositories, linked components and foreign workspace ownership remain blocked.
Direct workers check language readiness before consuming a turn or starting a
process. Missing installation metadata alongside installed kit assets is an
incomplete setup error, including for a new module. Restore known-good metadata
before refreshing guidance; missing metadata cannot opt out of verification.

## Measured language-file footprint

| Project | Previous language bytes | Selected language bytes | Selected files |
| --- | ---: | ---: | ---: |
| Python | 97,288 | 1,896 | 1 |
| TypeScript | 97,288 | 23,059 | 1 |
| Python + TypeScript | 97,288 | 24,955 | 2 |
| Rust | 97,288 | 758 | 1 |
| Mendix | 97,288 | 1,360 | 2 |

These figures exclude shared core, adapters, dependencies, npm cache and backups.
The retained core-only measurement describes dry-run/library behavior; new public
installations require a choice before activation.

## Verification

| Check | Observed result |
| --- | --- |
| Full regression suite | 672 passed, 0 failed, 24 native SVN cases skipped |
| Final picker and selective-install tests | 34 passed, 0 failed |
| Bootstrap and language regression | 93 passed, 0 failed |
| Packed install and upgrades | Passed, including local expansion and seven synthetic npm-update scenarios |
| Final packed terminal and background npm scenarios | 6/6 passed; npm exits without extra input |
| Runtime/archive identity | Every packaged runtime and asset file matches final source bytes |
| Lint and syntax | Passed: 239 linted files, 223 syntax-checked files |
| Capability validation, adapter conformance, harness inventory | Passed |

The full run began before the final stdin-flow fix. The final 34 focused tests
and real-terminal archive matrix recheck the affected behavior after that fix.
The 24 skipped cases require native SVN clients; they are not counted as passes.

The focused tests cover all ten requested languages, mixed nested projects,
selection persistence, missing selected files, automatic existing-project setup,
new-project choices, cancellation, invalid values, read-only intake, safe pruning,
customization preservation, incomplete scans and rollback after deletion.

The real terminal matrix runs the local npm archive on macOS arm64 with Node
24.23.0: reject empty Enter, select Python plus TypeScript, exit normally, cancel
without kit writes, auto-install existing Python without prompting, and reject
unattended new setup without a choice, surface the plain npm error, and recover
that same npm installation after an explicit Rust choice. The harness is reproducible with
`scripts/reference/language-picker.py --archive <local.tgz> --node <node-path>`.
These terminal scenarios do not qualify Windows consoles or live agent sessions.

[Machine-readable evidence](assets/benchmarks/selective-language-installation-2026-12-04.json)
records source hashes, logs, package identity and scenario status. Earlier native
language-command qualification remains separate in [language support](language-support.md).
This change is local and has not been published.

Codex component intake uses the same protected host bridge as root tasks. The bridge accepts a relative `--subsystem`, binds its receipt to the exact session and arguments, and rejects absolute or parent-traversing selectors. It does not grant native tool permissions or make the Git control store writable to the agent.
