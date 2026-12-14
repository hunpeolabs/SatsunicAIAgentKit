# Installed semantic migration guards

**PASSED: a fresh offline npm consumer installed the candidate, executed native
dependency installation and the package postinstall, then ran 21 assertions
through 21 installed-helper CLI subprocess calls.** A separate installed-module
run passed 13 lossless-integer assertions. The seven qualified runtime/guidance
files matched current source bytes at readback.

Qualified local archive SHA256:
`6eb0a3f5ced3cfa98bc01cd2794f07f2c6637cd8e3433f18d2f81cde0afc2e62`.
It is retained at
`/private/tmp/aak-semantic-pack-review-v2-20261206/qualified-candidate.tgz`.
The npm lockfile integrity matched these exact bytes. This is a local candidate,
not a registry publication. Later documentation can change archive bytes;
`receipt.json` records the qualified file hashes for explicit comparison.

These are **synthetic host-guard/component tests, not a new Mendix app migration
benchmark**. The source MPR is deliberately invalid and reader/provisioner
responses are injected. Category labels in fixture reports do not establish
actual browser, PostgreSQL, authorization or Mendix-runtime equivalence. All
baseline origins are `MODEL_DERIVED`, and observed source-runtime parity remains
`UNVERIFIED`. There is no new model generation, success-rate, speed or cost claim.

The installed checks exercised:

- Wrong integer behavior fails its check and retains the actual counterexample;
  repairing the implementation passes the same frozen baseline.
- Removing or changing the baseline snapshot prevents qualification; restoring
  exact bytes recovers it. Explicit rebaseline retains the full previous snapshot
  and application bytes.
- A valid 1.39 MB profile plus 4.41 MB standalone baseline cannot write an
  unreadable combined task. The 8 MiB preflight rejects it and preserves the
  previous readable task byte for byte.
- Unsafe positive, negative and nested integer numbers reject before comparison;
  adjacent Long digit strings and signed64 extrema compare without floating
  conversion. Ordinary safe numbers and finite fractions remain supported.
- The installed adapter receives `references/semantics.md`, the persistent bundle
  contains the semantic engine, and the native SQLite setup probe executes.

The first empty-Git-consumer install stopped because unattended language selection
was missing. `npm-install-prerequisite.log` retains it. A fresh consumer supplied
the documented `AI_AGENT_KIT_LANGUAGES=typescript,go` setting; no product code was
changed for this prerequisite. `npm-install-qualified.log` retains the successful
normal install, including scripts and postinstall.

`receipt.json`, `guard-summary.json`, `guard-events.jsonl`,
`installed-guards.log` and `unsafe-integer-result.json` retain the compact results.
`focused-72-tests.log` is the preceding 72/72 source test run; unchanged full tests
were not repeated for this archive. Full disposable fixture inputs, outputs,
consumer and frozen archive remain under
`/private/tmp/aak-semantic-pack-review-v2-20261206`; dependencies and large generated
state files are intentionally absent from this evidence directory.

To reproduce on a compatible host, select the exact qualified archive above or
explicitly record a new candidate's hash. Offline installation needs its cached
dependencies and native build/prebuild prerequisites.

```sh
REVIEW_DIR=$(mktemp -d /private/tmp/aak-semantic-review.XXXXXX)
mkdir "$REVIEW_DIR/consumer"
git init -q "$REVIEW_DIR/consumer"
cd "$REVIEW_DIR/consumer"
AI_AGENT_KIT_LANGUAGES=typescript,go npm install --offline --no-audit --no-fund --foreground-scripts /private/tmp/aak-semantic-pack-review-v2-20261206/qualified-candidate.tgz
```

Run `guard-repro.mjs` with three arguments: the installed package's `dist/src`
absolute path, a new empty evidence output path, and `packed`. Run
`unsafe-integer-repro.mjs` with that same `dist/src` path and a JSON output path.
Use Node24 for this qualification. The guard script creates only disposable
fixtures beneath the selected output directory and clearly labels its reports.

No release-blocking defect remained in the checks above. Other platforms,
arbitrary Mendix apps, arbitrary target stacks, live providers and native host
session authority are outside this receipt.
