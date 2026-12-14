# Source reconstruction record

## Identity and method

Read-only source: `/private/tmp/aak-video-live-pilot-20261206-g819cmqp/source/Lackluster_Video_Ch12.mpr`.
MPR metadata version: 8.18.1.13528; source hash: `e6abbc004a0d7649af4bb4967a9f7821f0d0b609a6e61583fe0cd4d3af172bea`.

Read the installed migration skill and all four relevant references plus `.ai/rules/mendix-migrate.md`. Used the supplied read-only mxcli to inventory navigation, settings, security, entities, associations, pages, flows, rules, constants, scheduled events and task queues. Read MPR SQLite/BSON directly in read-only mode to inspect settings omitted from textual MDL, including widget search operators, date/decimal formatting and deletion behavior. Read the invoked Java YearsBetween action and DateTime helper. No source files, toolkit files, Git state or external service were modified.

`evidence/baseline.json` freezes model-derived expectations before implementation. This is not a runtime baseline. `evidence/reference-inventory.json` records page/flow/rule references and widgets from every corresponding MPR unit. `evidence/raw-domain.json` retains domain settings. `evidence/source-integrity.txt` verifies the MPR identity and absence of model references to the legacy examples.

## Retained paths and evidence

| Capability | Source evidence | Target |
|---|---|---|
| Home / navigation | `behavior.txt` navigation, `pages.txt` Home_Web | Six navigation entries; home cards; responsive layout |
| Members CRUD and search | Member_Overview/NewEdit in `pages.txt`, operators in `member-grid.json` | Grid, filters, sort, pagination, selection, edit/delete, field errors |
| Validation / age / full name | `behavior.txt` Val_Member, BCo_Member_SetFullName; `remaining.txt` string rule; Java YearsBetween and DateTime | Server validation, exact regex, whole-year age, derived name on commit |
| Phone children | `details.txt` creation/save; `pages.txt` actual Save button | Child creation and member association; plain save permits missing fields |
| Configuration / startup | `details.txt` ASU_CreateConfiguration/GetCreate; `entities.txt` startup setting | Singleton configuration, initialize missing/unset age to 10, preserve explicit zero |
| Movie CRUD / import | `pages.txt`, `behavior.txt` MovieDB flow | CRUD, exact-title dedup, mapping, result messages, failure handling |
| Rentals | `pages.txt`, `rental-raw.json`, `remaining.txt` | Dates and optional movie/member selection |
| Fees | `pages.txt`, `fee-raw.json`, `remaining.txt` | Four independent editable decimals and member selection; rental association retained in API |
| Public authorization | `entities.txt` effective Security Off; no business entity access rules | Public UI and direct API |
| Deletion | `raw-domain.json` DeleteMeButKeepReferences both directions | ON DELETE SET NULL, no cascade deletion |
| Persistence / transactions | entity persistability, member commit and import batch commit | SQLite transactions and durable records |

All six business persistent entities are implemented: Member, PhoneNumber, Movie, Rental, Fee, and Configuration. No business jobs exist in the model: scheduled-event and task-queue inventories are empty. Startup configuration remains an explicit entrypoint. The sole business entity event is Member before-commit. Published REST/OData/business-event inventories are empty. The source exposes no checkout, payment processing, overdue calculation, availability decrement or fee calculation flow; these have not been invented.

## Omissions and changes

- Mendix platform sessions, user management, runtime instance screens, Atlas sample phone home, widget runtime, generated proxies, task/workflow infrastructure, Java scaffolding, and marketplace utilities are not copied. Actual navigation has no link to Administration, security is Off, and no business flow references its account functions. The one invoked CommunityCommons age helper is ported.
- The unconnected custom phone-validation/save microflows are documented but not imposed on ordinary phone Save. `PhoneNumber_NewEdit` explicitly uses save changes, not that flow.
- `legacy/AbandonedMemberCleaner.java`, `UnusedInvoiceCalculator.java`, old dashboard code and archive files have no model references. The Java files are plain classes without a configured model action; the legacy UI and archive files are outside theme/runtime paths. They are omitted, with static rather than runtime exclusion evidence. No dynamic-dispatch business call was found.
- MovieDB nonpersistent import entities become request/response values rather than database tables. Posters/genres/other unmapped provider fields are omitted because the business import creates only title, description and rating.
- The new-member child workflow stages children until parent validation succeeds, then writes the entire batch atomically. Source child-save autocommit and parent-cancel intermediate persistence have not been runtime-observed. This is an intentional cleanup, not exact persistence parity. Saving a child of an existing member persists immediately and survives parent-form cancellation.
- API association constraints prevent dangling references. API errors are explicit JSON errors rather than source logging-only failure paths.
- The frontend has refreshed styling and extra home shortcuts; it retains all source navigation. Direct deep-linked Mendix page IDs, native-phone placeholder and platform feedback widgets are omitted.

## Remaining uncertainty

- Mendix runtime unavailable; all source equivalence is UNVERIFIED. No imported source business database or seed data was supplied.
- Configuration's integer has a blank model default; startup tests it against empty then sets 10. The implementation uses nullable integer/initial 10, preserves explicit zero, and resets null on process restart. The actual Mendix omitted/unset numeric behavior remains unobserved.
- The model declares Decimal without explicit scale metadata; eight-place storage follows the type assumption, and widget precision is two with runtime HalfUp. Exact extreme boundaries, untouched visual formatting and all parsing cases remain unverified. Lists display stored decimal strings rather than fixed source formatting.
- Birthday is nonlocalized and Java age conversion uses the server default time zone. Target birthday is a date, and age uses server local date. Cross-time-zone/DST calendar behavior and localized date-only display are not proven equivalent.
- Source string Contains case behavior depends on runtime/database collation. Target uses Unicode casefold and literal matching. Exact-title import matching is case-sensitive.
- API date filter prefix matching supports year/date convenience; exact Mendix timestamp comparison behavior is not proven.
- Generated auto-number gaps from canceled source drafts and precise owner/changed-by identity metadata are not reproduced; security is Off. Monotonic SQLite IDs and creation/change timestamps are retained.
- No live MovieDB acceptance, browser pass, or independent review is claimed.

## Workflow limits

The helper's `linkMigration` writes `writeJson(state.source.root, ...bindings...)` and acquires a source lock. The source is explicitly read-only and no explicit governed source-task ID was supplied; this workflow was not executed or bypassed. Evidence was already recorded before target helper initialization, so the target no longer met the helper's empty-directory prerequisite. The helper status call reports no task binding. This candidate therefore has no helper-managed semantic/verification certification; the source evidence, frozen expectations and real test results are ordinary target artifacts.

The installed kit `standards verify` was attempted against the target and reports missing `.ai/standards/compatibility.json`. No kit success, fabricated review, or managed completion is asserted. User forbids subagents; no independent agent review was attempted.
