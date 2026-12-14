# Engineering decisions

Read for module boundaries, performance, dependencies, concurrent/background work
or release impact. Apply only relevant rows; this is not a checklist for every
small edit. Prefer the existing app's coherent conventions over a new framework.

| Trigger | Decision to make | Evidence before calling it done |
| --- | --- | --- |
| New business capability | Put ownership in the business module; expose a small stable callable contract. Keep vendor integrations behind an app-owned boundary. Avoid circular dependencies and an unrelated shared-utility module. | Inspect incoming/outgoing callers and one comparable local feature. |
| Large or duplicated microflow | Extract a cohesive responsibility when it reduces duplication or makes a business rule testable. Preserve parameters, result and error semantics; keep orchestration readable. | Existing callers still work; test the extracted rule's boundary case. No arbitrary activity-count threshold. |
| Slow list/page/batch | Measure retrieval count, row count and elapsed time on representative data. Consider bounded batches and moving repeated retrieves/commits out of loops, preserving events, access and transaction behavior. | Before/after measurement with comparable data and roles; no unbounded retrieve-all or universal batch size. |
| Calculated attribute | Check whether repeated computation or related retrieval is justified. Materialized values introduce refresh/invalidation responsibilities. | Measure the affected read path and test stale-value behavior if changing storage. |
| Concurrent save or repeated submission | State the business invariant and enforce it on the server. A disabled button or retrieve-then-create check alone does not establish uniqueness under concurrency. | Repeated and concurrent requests preserve the invariant; verify the chosen mechanism on the actual runtime/database. |
| Queue, scheduled job or remote mutation | Define ownership, idempotency key, retryable failures, bounded retry and operator recovery. Check the detected version's supported task semantics before choosing a queue. | Replay/partial failure does not duplicate the business effect; logs expose a safe correlation ID and actionable state. |
| Marketplace module/widget update | Inspect supported Mendix versions, dependencies, release notes and app customizations. Prefer extension/wrapper points; isolate necessary vendor patches. | Upgrade in an isolated candidate; check public contracts, affected pages and dependency conflicts. Never silently upgrade Studio Pro. |
| Schema or API change | Identify stored data, consumers and rollout order. Choose a compatible staged change when old and new consumers coexist. | Migration/recovery plan and representative existing-data checks; reverting model files is not proof of data rollback. |

For naming and layout, copy the project's established prefixes, folders and flow
direction. Names should expose business intent; add a short decision note only
when a non-obvious trade-off would otherwise be lost. Do not rename working models
merely to apply a favorite convention.

Keep a small delivery note: outcome and affected models; checks actually run;
remaining environment-dependent checks; operational/configuration changes and
recovery when relevant. For dates, money and external identifiers, test the
business boundary (timezone/day change, rounding, duplicate or missing ID) rather
than assuming one universal representation.

Sources checked 2026-12-05. Confirm behavior in the detected version; these links
are lookup aids, not instructions to fetch every page or install dependencies:
- [Performance recommendations](https://docs.mendix.com/refguide/performance-best-practices/)
- [Updating Marketplace modules](https://docs.mendix.com/refguide/updating-marketplace-modules/)
- [Asynchronous job orchestration](https://docs.mendix.com/refguide/asynchronous-job-orchestration/)
