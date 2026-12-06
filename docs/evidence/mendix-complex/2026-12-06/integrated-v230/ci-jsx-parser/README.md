# CI JSX scanner repair

PR #121, head `d18aadcd4297559e551e0dacb6c4b8231c641d34`, Actions run
`47614738425`, job `145972391120`, failed in the security reference workload.
All 16 findings were parser errors at JSX elements in retained Next.js examples
and agent snapshots. The advisory lookup passed with zero reported advisories.

The scanner now enables JSX syntax for JavaScript and scans `.jsx` files with
the same security rules. No source directory was excluded and no rule disabled.
The retained regression first fails because unsafe JSX was not detected, then
passes after the parser repair. The 13-test harness suite passes; a safe JSX
component has no findings and an unsafe JSX component still triggers the eval
rule. Lint and syntax checks pass. The full local security reference scans 710
files, reports no findings, detects both seeded regressions and passes the
public npm advisory lookup. These local checks do not replace hosted CI.

The local advisory lookup was retried only after verifying that the manifest
and lock are byte-identical to the public PR, all lock URLs and the configured
registry use `registry.npmjs.org`, and no registry URL credentials are present.
