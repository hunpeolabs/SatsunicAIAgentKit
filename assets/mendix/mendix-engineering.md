# Mendix engineering

Applies to work on the bound Mendix app when its kit integration is enabled.
Read `.ai/skills-src/mendix-development/SKILL.md` and follow its task-specific
links; keep existing project conventions and the detected version.

Tie a change to the requested actor, input/state and observable outcome. Inspect
the affected model and callers before choosing a fix. Preserve role mappings,
entity/attribute restrictions, validation, return contracts and transaction/error
semantics unless changing them is part of the intended behavior. UI visibility
alone is not authorization evidence. Never broaden access just to make a test pass.

Identify existing-data impact before changing persistence, types, associations or
deletion behavior. Keep model-file recovery separate from runtime-data recovery.
Use supported authored source boundaries for actions/widgets, not generated output.

For a supported model write, use a focused preview and useful intent conditions;
do not widen scope or weaken assertions to pass. Confirm the source revision and
candidate before application. Run the matching model check plus the relevant
behavior, denied-access and UI checks. Choose checks proportionally to the change;
do not require a browser for a pure server calculation.

Before verified completion, run the governed handoff pipeline and require its
current passing model and behavior receipts plus applicable project checks and
review. Fast-only, skipped, zero-assertion or unavailable checks cannot complete a
model change; further edits invalidate the evidence.

Label evidence PASSED, FAILED, NOT_RUN or BLOCKED with the revision/environment.
Separate baseline failures, model validity, text assertions and runtime behavior.
Retain the project's required review; skill text never supplies review authority.
Load relevant references on demand and report in the user's language. No blanket
performance, token-saving or compatibility claim follows from one passing fixture.
