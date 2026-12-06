# Project Structure Rules

Apply before creating, moving or renaming code and related tests/resources, and
when reviewing those changes. Use
`.ai/skills-src/organize-project-structure/SKILL.md` for placement decisions.

- Inspect the owning workspace/package, local instructions, current architecture,
  manifests and analogous implementations before choosing a destination.
- Search for reusable code first. Extend a suitable implementation instead of
  creating a competing helper, package or parallel directory structure.
- Select paths by domain/feature ownership, responsibility, dependency direction,
  visibility and runtime/build target. Follow established naming and casing.
- Keep private feature code local. Shared code needs compatible real consumers
  and clear ownership; avoid turning `utils` or `common` into dumping grounds.
- Respect module/layer and client/server boundaries. Do not introduce cycles or
  expose private APIs/secrets through a misplaced file or export.
- Record a concise path/owner/rationale with source or manifest evidence in the
  existing task note. Do not require a separate artifact for routine additions.
- Scope reorganization to the requested outcome. Preserve unrelated WIP, public
  import contracts, generated-source ownership and immutable migration history.
- For authorized moves, update affected consumers, exports, project/build files,
  test discovery and resource paths together. Do not leave stale references or
  duplicate implementations; explain compatibility choices.
- Verify that source is included in the intended build and that relevant tests
  actually run. Use existing boundary/cycle checks or targeted source inspection;
  report unsupported or untested consumers honestly.
- Follow the selected toolchain in a fresh project; avoid speculative scaffolding.
  Resolve routine choices autonomously and escalate only material ambiguity or
  changes beyond current scope. Permission to write a path is not placement proof.
