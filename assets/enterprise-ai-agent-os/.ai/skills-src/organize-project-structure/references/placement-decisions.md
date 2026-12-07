# Placement decisions

Use the project's current contracts and build configuration. These decisions
are language-neutral; folder names are examples, never mandatory destinations.

| Situation | Placement decision | Evidence and check |
| --- | --- | --- |
| New behavior within an existing feature | Extend the existing implementation or add a cohesive file within its owning feature/package. | Inspect a similar responsibility and actual callers; run the affected package's checks. |
| Monorepo with several applications/packages | Identify the consuming application and package ownership before selecting a path. A repository-wide `src` or similarly named folder in another package is not a default. | Read workspace/build manifests and dependency edges; verify only valid package dependencies are introduced. |
| Domain logic versus adapters/UI | Keep rules with their domain/application owner; put transport, storage, framework and UI integration at the established boundary. | Trace dependencies and representative code; avoid importing infrastructure into a layer that must remain independent. |
| Client and server code share a workspace | Use the correct runtime target and established boundary. Do not expose server secrets or privileged dependencies through client imports or a shared export barrel. | Inspect package exports, bundler/route conventions and imports; check the client build where relevant. |
| Helper has one feature consumer | Keep it local or extend an existing local helper; a generic name alone does not justify a shared package. | Reuse search and caller evidence; avoid a duplicate public utility API. |
| Helper has multiple independent consumers | Reuse a suitable existing module; introduce shared ownership only when contracts and dependency direction fit. | Compare consumers, public visibility and cycle risk; explain why local implementations or extension are insufficient. |
| Tests, fixtures and test-only helpers | Follow the owning package's actual test discovery and fixture conventions, whether colocated or separate. Keep test-only resources out of production bundles where required. | Read runner configuration; confirm the new test executes and resources resolve. |
| Generated files, schemas and migrations | Edit the generator/schema/template source and regenerate as required. Preserve established migration ordering and applied-history policy. | Inspect generation/build ownership; do not hand-edit outputs or reorganize applied migrations for aesthetics. |
| Native projects or explicit build inclusion | Put files with their owning module/target and update project/build inclusion when the toolchain requires it. Folder presence alone is insufficient. | Check the authoritative project/build manifest and build the affected target. |
| Existing file move/rename | Keep scope explicit; check imports, exports, dynamic lookup, resource paths and compatibility before the move. Use a safe intermediate name for a case-only rename if required by the filesystem. | Verify consumer resolution and test discovery; preserve Git history where practical without staging or committing unless requested. |
| Fresh project or missing conventions | Start from the requested/selected toolchain and the smallest useful module arrangement. Explain local choices without adding speculative layers or directories. | Check chosen manifests and real entry points; ask only when selecting ownership/framework would materially change scope. |
| Conflicting layout examples | Prefer applicable architecture decisions, supported build contracts and maintained neighboring code over copying an anomaly. | Record the evidence for the choice; surface unresolved architectural conflicts without unrelated cleanup. |

For a move that changes an externally consumed import path, compatibility can
require an existing export/forwarding mechanism or an explicitly approved breaking
change. Do not leave duplicate implementations as a substitute for compatibility.

If static checks cannot establish a dynamic consumer, report that gap and use a
targeted runtime/resource check where feasible. Do not claim exhaustive correctness
from a filename search or from the file being inside an allowed directory.
