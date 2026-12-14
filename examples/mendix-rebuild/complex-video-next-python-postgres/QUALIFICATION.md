# Complex public Mendix benchmark target

This is the actual agent-built Packt Lackluster Video reconstruction, frozen V5,
not an installed template or the source used to train the forward agent.
See ../../../docs/mendix-complex-migration-qualification.md for source provenance,
first-vs-final rates, all defects, observed source differences and exact kit bytes.

Stack: Next.js16.5 + Python/FastAPI + PostgreSQL14.18 (local macOS qualification).
Source: MIT Packt Chapter12, Mendix8.18.1.13528, pinned commit and archive digest in
SOURCE-PROVENANCE.json. Source app download remains external; no Mendix runtime
or original platform bundle is shipped in this example. Third-party notices remain.

Use README.md to install/build/start against an owned disposable PostgreSQL
instance. DATABASE_URL and DB_SCHEMA select the actual database. The default
example trust/ports in the retained benchmark are local-only. No source service
is needed. MovieDB needs an authorized key for live acceptance; local tests
explicitly use contract stubs. Effective source SecurityOff is preserved and is
not a production authentication design.

Run tests/probe.py with a real Python environment after installing
backend/requirements.txt. VIDEO_PYTHON configures browser-service Python;
DATABASE_URL overrides the default test database. Browser harness uses the
installed macOS Chrome binary; other platforms need their own browser adapter.
The record is a local qualification, not cross-platform browser proof.

The upgraded helper requalification adds a small case-result adapter outside
this frozen app, linking29 executed cases to16 grouped obligations. Original
V5 application bytes here stay identical to candidate-manifest.json. No historic
production data, real SSO, mobile/offline, queues, load or deployment is claimed.
