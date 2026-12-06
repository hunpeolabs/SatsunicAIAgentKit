# Blinded no-kit control and paired local comparison

Read [the comparison report](../../../mendix-migration-comparison.md) for the
method, denominators, transport adaptations and limitations. Both final targets
pass 74/74 scoped scenarios. The no-kit control initially scored higher.

- `no-kit-agent/`: independent source reads, initial 22-file snapshot, repaired
  23-file snapshots, hashes, own tests, build/browser logs and retained failures.
- `parent-assessment/`: unchanged 74-scenario manifest, transport adapters,
  independent API/PostgreSQL/browser/source-off results, additional probes,
  component review, normalized attempts and metrics. Initial corrected API
  assessment is `round1-api-r3`; final is `final-r2-api` / `final-r2-browser`.
- `parent-assessment/metrics-initial.json` and `metrics-final.json`: computed
  using the source-maintained portable metric calculator. Missing initial kit
  independence remains NOT_RUN; the control's initial execution was observed.
- `kit/`: corresponding retained kit metrics and identical frozen manifest.
- `parent-assessment/render_chart.py`: retained chart-generation source. Its
  original absolute paths document the measured machine; it is not an installed
  CLI or a portable SDK. HTML, SVG and data are under docs/assets/benchmarks.

The original-source baseline referenced by control scoring is copied from the
separately retained actual Mendix runtime assessment. The control agent never
read that baseline, expected answers, kit helpers or the other generated target.

Raw evaluator setup failures, pre-normalization mismatches and the phase-output
collision are retained. `artifact-recovery-note.json` explains the corrected
initial independence reference; old references are not silently upgraded.

This is one educational public MIT app plus labeled synthetic unused artifacts.
Source-runtime SDKs, TLS keys, databases, node_modules, Python environments and
caches are excluded. Fixture API keys and identities are synthetic; no live
provider, billing telemetry, production-data migration or release is implied.
Third-party source attribution is in THIRD_PARTY_NOTICES.md.
