# Local multi-feature migration evidence

Start with ../../../mendix-complex-migration-qualification.md.

- `evaluator/benchmark-manifest.json`: frozen74scenarios/10features/20components.
- `evaluator/metrics-initial.json`, `metrics-final-v5.json`: honest descriptive rates.
- `evaluator/source-baseline-assessment.json`:63observations,62criteria matches; intentional malformed-provider difference.
- `evaluator/component-audit.json`: independent keep/drop review.
- `evaluator/source-*`, `final-v5-*`: original runtime/initial/final API/UI raw results, supplemental CRUD and screenshots.
- `forward-agent/`: first runnable + repaired snapshots, ten app bugs, source hashes and packed194assertion receipt.
- `upgrade-run/`: new helper inputs/readback/graph/traces and final239assertion29case receipt.
- `upgraded-target/`: exact case adapter, retained task and fresh executed reports (machine-local paths remain descriptive).
- `independent-kit-audit/`: original checkpoint reproductions, final144assertion audit and bounded long-trace checks.
- `kit-final-*`: full814tests(790pass/24environmental skip), lint/syntax, capability/evaluation/supply-chain and packed smoke logs.

The exact runtime-qualified tarball identity is in `kit-final-rc-readback.json`.
Final documentation packaging/readback, when present, is recorded separately;
runtime and asset hashes must match before reusing that proof.

Failed source launch/build/harness/expectation/package attempts are retained.
Do not count setup failures as migrated-app defects or deleted failures as fixes.
Source8Mendix runtime used an owned local TLS provider fixture; private TLS key,
truststore, runtime SDK archives, caches, actual databases and dependencies are
excluded. No live MovieDB, production/data cutover or native-host governed
completion is implied. Synthetic audit/runtime-state declarations are local
consistency checks, not independent source authentication.

Run retained source-host scripts only in a disposable appropriately configured
benchmark; their machine-specific paths/ports document the measured run. The
portable metric calculator is source-only under scripts/reference, not installed
as a CLI command. The target lockfiles/README live under examples/mendix-rebuild.
