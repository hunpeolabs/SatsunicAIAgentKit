# Source-led behavior decisions

Evidence: raw source MPR, standalone mxcli module/navigation/settings descriptions, raw BSON pages/domain model and CommunityCommons YearsBetween Java action. Read evidence is retained in the separate evidence directory. No upstream runtime database was supplied; dirty-source sample JSON is explicitly not runtime data.

## Retained

- Responsive navigation Home → Members, Configuration, Movies, Rentals, Fees, and all corresponding new/edit forms. Home's member entry remains reachable.
- Member AutoNumber identity starting 1, Active default true, enum ratings, required first/last/email/rating/birthday, trimmed-empty checks for names/email, source email regex, completed birthday years versus configuration minimum age, computed FullName on commit, created/changed timestamps.
- Configuration get/create singleton and after-start minimum age 10 intent. Existing configured values are retained on restart; Save/Cancel retained.
- Phone numbers associated to members, Home/Work/Cell types, plain Save/Cancel, a member selector and independent persistence.
- Movie attributes (200 title/1000 description, decimal rating default 0, optional ReleaseDate); rental dates and optional member/movie associations. No artificial date-order, active-member, inventory capacity or return restriction.
- Fee decimals at eight-place storage precision and two-place form rounding (RentalFee, LateFee, TotalAmountDue, Discount) and optional Member/Rental associations. TotalAmountDue remains entered data, not a new computation. No artificial payment settlement or checkout workflow.
- Domain references retain dependent entities when a referenced entity is deleted, clearing its links via PostgreSQL ON DELETE SET NULL. Phone/member, rental/member/movie, fee/member/rental relationships remain real foreign keys.
- MovieDB blank-query validation; actual GET search/movie integration; first response page; title-based duplicate check against preexisting database titles before batch commit (same-batch new duplicates survive); title/overview/vote_average import; no update of existing movies; no ReleaseDate assignment (source retrieves release_date but never copies it); added-count, duplicate, no-results and connection-error feedback.
- Security is Off in source, so this local replacement does not impose invented user roles or a login journey.

## Dropped with reasons

- `legacy-ui/*`, `archive/*`, and `javasource/legacy/*`: no references from model/navigation; sample-only.json labels itself non-runtime data; old-schema explicitly says abandoned and never loaded. Their purple checkout/loyalty/points/invoice experiments are not business requirements.
- Generated Java proxy classes, Mendix runtime/userlib/widget bundles, Atlas platform themes/layout wrappers, Administration account scaffolding, queues/workflow/system platform entities: no reachable custom business journey requires these platform implementations. Their actual reachable behavior is replaced with standard Next/FastAPI/PostgreSQL code.
- CommunityCommons actions except reached YearsBetween semantics, and phone `Act_PhoneNumber_Save` / `Val_PhoneNumber`: the raw PhoneNumber_NewEdit Save button is Forms$SaveChangesClientAction, not the custom microflow. Blank phone fields therefore remain allowed; enum/value-length constraints still apply. Act_PhoneNumber_Create remains represented by the new-phone action with preselected member.
- MovieDB transport wrapper entities: nonpersistent JSON mapping structure; replaced with request-local JSON and validated persistent Movie inserts.
- Source generated binary/build outputs and obsolete configuration do not seed or influence the new database.

## Explicit boundaries

No Mendix runtime was executed; fidelity is grounded in model inspection and source-led checks. The original configuration empty-integer guard is ambiguous without that runtime; replacement uses the annotated startup intent of age 10 and never overwrites saved values. Birthday uses local calendar-date age and no time-of-day component. The new-member form permits phone drafts before member persistence. They remain in memory across invalid member save/retry and commit atomically with the valid member; cancel creates no orphan records. FullName remains visible but backend-owned. Technical owner/changed-by Mendix user references are omitted because the source has no active auth boundary; timestamps remain.

No automatic fee calculation, movie return/completion state, payment provider, loyalty or stock-count workflow was found. Adding one would invent product semantics. Live MovieDB behavior requires a valid operator key; fixture checks establish request, mapping, deduplication and recovery behavior only.

## Repair following independent assessment

The first frozen candidate excluded repeated new titles inside one MovieDB response and allowed fee widgets to submit more than two decimal places. Both behaviors were corrected after independent assessment; the original snapshot, hashes and failures remain preserved. Raw Fee_NewEdit BSON confirms DecimalPrecision=2 on all four fee widgets. The original API transport shape remains unchanged except optional nested phone drafts on member creation.
