# Evidence-led Mendix reconstruction

The optional `--mendix-migrate` capability equips the active coding agent to
rebuild an application in the user's frontend, backend and database. It is not a
universal transpiler. Model extraction, observed behavior and target acceptance
must agree before claiming equivalence. This document records the technology
choices and the REA comparison behind the December2026 upgrade.

## What the REA comparison establishes

Research pinned [REA commit7a12719f](https://github.com/morluto/rea/tree/7a12719fbee6c7c893d018ed86191833bf738f8f).
Its [application workflow](https://github.com/morluto/rea/blob/7a12719fbee6c7c893d018ed86191833bf738f8f/docs/guides/javascript/javascript-application-workflows.md)
traces features over retained application graphs and distinguishes static facts,
runtime observations and unknown relationships. Its
[obligation ledger](https://github.com/morluto/rea/blob/7a12719fbee6c7c893d018ed86191833bf738f8f/docs/reference/reconstruction-obligation-ledgers.md)
requires implementation/case/verifier bindings for reconstruction closure.
The [runtime contract](https://github.com/morluto/rea/blob/7a12719fbee6c7c893d018ed86191833bf738f8f/docs/reference/mcp-contracts.md)
retains large evidence and delivers bounded projections. These are useful
engineering patterns; their existence is not proof of arbitrary app migration.

This kit independently implements a smaller Mendix-specific planning graph,
conservative reachability, residual gaps and bounded views. No REA code was
copied, no REA dependency was installed, and the kit does not implement REA's
attestation, binary decompilers or proof-authority system. Cited source hashes
provide local consistency, not authenticated extraction or an independent review.

## Technology and execution choices

| Layer | Technology / logic | Current boundary |
| --- | --- | --- |
| Source identity | Explicit .mpr, actual Mendix version/format, SHA-256 model/custom-code reads | Implemented; source remains read-only |
| Local model extraction | Pinned checksum-verified mxcli with typed MCP reads; read-only raw descriptions for missing catalog types | Implemented reader; alpha/PoC coverage limits remain explicit |
| Official fallback | Mendix Model/Platform SDK for metamodel access when credentials, hosting and supported version allow | Option, not silently installed/uploaded or qualified by the local benchmark |
| Custom code | Bounded UTF-8 `source_file` reads, call-site/manual semantic inspection | Implemented evidence capture; not a full Java/JS AST compiler |
| Source baseline | Exact-version MxBuild/runtime, disposable database, browser/native source actions | Proven locally for8.18.1; older/newer runtimes need their own setup |
| Semantic planning | Cited language-independent nodes/edges, entrypoint traversal, obligation case inventory, explicit unknowns | Implemented `analyze` / `view`; graph extracted by agent, not automatically complete |
| Retrieval | Content-addressed reads, bounded graph summaries/pages/traces; kit Codegraph/CocoIndex when healthy | Implemented; native source search when index unavailable, never erase coverage limits |
| Target contracts | OpenAPI/typed DTOs, chosen DB schema/constraints, semantic mapping per feature | Agent writes real application code; no fixed target language |
| Design | Business ownership + transaction boundaries; modular backend by default | Service split only when a real ownership/deployment/scaling need exists |
| Orchestration | Durable task state, per-feature checkpoints, source/target/contract drift, bounded checks | Implemented; no extra orchestration service needed for local work |
| Verification | Real UI/API/DB, rollback/retry/concurrency, source-off independence, frozen denominators | Implemented checks + benchmark tools; coverage quality still requires review |
| Target toolchain | Native compiler/test runner, lockfiles, actual selected database, browser automation | Must qualify each selected stack; fixture success does not qualify all stacks |
| Deployment / cutover | Selected host, schema migrations, historical-data import, reconciliation, rollback | Separate project-specific work; not proven by the public sample |

The official [SDK introduction](https://docs.mendix.com/apidocs-mxsdk/mxsdk/sdk-intro/)
describes access to domains, flows, pages, integrations and security. The
[SDK FAQ](https://docs.mendix.com/apidocs-mxsdk/mxsdk/sdk-faq/) documents online
working-copy lifetime/size/access constraints. Do not substitute an online
upload for an authorized local-only workflow. The
[metamodel](https://docs.mendix.com/apidocs-mxsdk/mxsdk/mendix-metamodel/)
uses separately loaded units; unit paging is not whole-model coverage.

A vector database, separate graph database, Kafka, Temporal, Kubernetes,
Frida/Ghidra or multi-service mesh is not a prerequisite for this capability.
Use an AST parser when custom code volume makes manual analysis unreliable;
record parser/version/unsupported syntax and reconcile dynamic calls. Use
runtime capture when static extraction cannot settle an important question.
These are conditional tools, not dependencies that improve correctness merely
by being installed.

## End-to-end agent loop

1. Detect migration intent in the conversation, preserve research-only scope,
   select the actual app and retain the user's three independent stack choices.
   Create an empty separate target only when implementation is authorized.
2. Inventory all source units, custom files, dependencies and entrypoints:
   navigation, startup/shutdown, entity hooks, calculated attributes, micro/nano
   flows, jobs/queues, published APIs, imports, connectors, file storage, security,
   mobile/offline and custom widgets where present. Unsupported categories are
   unknown, never automatically absent.
3. Extract a cited semantic graph. Root every effective entrypoint, including
   hooks/jobs without ordinary callers. Preserve roles plus effective enforcement,
   XPath predicates, transactional side effects and external contracts. Model
   nonpersistent entities as DTO/UI state when appropriate.
4. Run `analyze`. Reachable code cannot be dropped. Incomplete discovery or open
   unknowns prevent safe exclusions and completion. Review unreachable candidates
   for configured/dynamic entrypoints before declaring them unnecessary. Ask for
   the next concrete evidence, rather than retrying the same failed tool forever.
5. Map retained obligations to specification features, then target files via
   checkpoints. Design API/schema/security/operations before implementing slices.
   Cases include positive, negative, boundary and recovery where applicable;
   listing cases is planning, not executed verification.
6. Freeze a source-derived scenario inventory before scoring. Start the original
   app when feasible, capture expected values and user journeys, label provider
   stubs separately, and retain unobserved parity as unverified.
7. Implement dependency-first vertical slices in the chosen stack. Preserve exact
   decimals, null/unset/zero, integer width, local dates/timezones, literal search,
   delete associations, hooks and parent/child persistence. Keep source defects
   and intentional target improvements explicitly distinguishable.
8. Run all six check categories, direct API authorization and actual storage.
   Stop Mendix and repeat journeys. Repair the app, rerun affected checks and then
   the frozen acceptance set. Preserve failed candidates and harness errors;
   new edge probes belong beside the original denominator.
9. Qualify the exact package from clean installation. Reinspect source and target
   hashes, mapping gaps, normal target verification and independent review. Report
   local acceptance, observed parity, native-host completion and release readiness
   separately. Publishing and production data cutover remain separate actions.

## Installed analysis interface

Read the installed `references/analysis.md` for the bounded JSON input contract.
Commands remain internal to the coding agent:

```sh
node .ai-agent-kit/mendix-migrate/cli.mjs inspect --target /new-app --file /input/custom-source.json
node .ai-agent-kit/mendix-migrate/cli.mjs analyze --target /new-app --file /input/graph.json
node .ai-agent-kit/mendix-migrate/cli.mjs view --target /new-app --file /input/trace.json
```

Custom-source input is `{"tool":"source_file","arguments":{"path":"javasource/MyModule/actions/Calculate.java"}}`.
It reads one explicit regular text file up to512KiB, refuses traversal/symlinks,
retains the full bounded content and hash, and checks live bytes when that read
participates in the contract. Hidden files/runtime state are excluded. Larger
files need a bounded external reader and an explicit analysis gap until supported;
do not silently truncate them. Such extra-file evidence also detects changes to
custom source directories outside the shared reader's normal model snapshot.

`view` supports summary, node/obligation pages and paged entrypoint-to-node
traces. Maximum page size100. It stores predecessor links rather than copying
every full route into every node, keeping long-chain analysis linear in graph
size before requested output. Missing evidence, unknown node IDs, duplicate identities, invalid edges,
stale source revisions or changed read content fail. New tasks require analysis;
existing tasks stay readable and opt into it when analysis is recorded. A changed
analysis invalidates design/checkpoints/verification. Source refresh clears it.
The retained graph is part of the migration contract, so it cannot be changed
without making previous checks stale.

`READY_FOR_DESIGN` describes a reviewed planning input only. Node obligations
must map to known feature IDs; ordinary verification must cover every feature.
The verifier requires every kept obligation/case ID in actual successful behavior
reports with matching feature scope, bounded by executed assertion counts. The
receipt binds the graph contract and complete target digest before/after checks;
changed code/contracts and reused result paths cannot reuse old proof. The kit
does not authenticate the agent's graph, establish the quality of a case assertion,
or prove equivalence from an exit code. Those limitations remain
visible in graph output, benchmark accounting and release reports.
