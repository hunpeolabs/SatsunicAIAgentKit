# Mendix application rebuild

Applies when the optional migration capability is installed and the user requests
or resumes a Mendix-to-other-stack rebuild. Use the mendix-migrate skill instead
of treating the request as an in-place Mendix model edit. Installation does not
start a migration. Preserve research-only intent and selected target technologies.

Read the source and build the authorized separate target. Keep source model bytes
unchanged. Source/target task identity, coverage gaps and current revision must
remain explicit. Avoid copying platform-specific scaffolding; preserve required
business behavior, data integrity and authorization in the new implementation.

Record and verify complete user journeys. Missing implementations, mock-only
backends, unrun checks and stale evidence cannot be reported as a finished app.
Use existing host permissions, target verification and review policy. No automatic
publish, production cutover, hidden worker or cross-repository authority grant.
