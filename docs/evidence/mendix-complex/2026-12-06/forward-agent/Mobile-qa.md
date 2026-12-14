# Mobile table QA

The flow under test is: Movies → read title at390px → scroll the table horizontally with keyboard/native scrolling → reach Edit/Delete → open the selected movie editor. QA passed after readable column minimums and a labeled focusable scroll region were added. Desktop1440px still fits the full table.

Environment: Next.js production build, actual Python/PostgreSQL service and labeled local provider fixture. Browser plugin not available; Playwright1.58.2 with installed macOS Chrome used. Viewports390x844 and1440x1000. Isolated test URLs/ports are retained in target coverage/browser-ui-HKvN0r/next.log and details.json; preview is http://127.0.0.1:3358. All source/target hashes remain stable in source-stability-v5-final.json.

| Check | Result | Evidence |
|---|---|---|
| Page identity |PASSED|URL and Lackluster Video title asserted|
| Meaningful content |PASSED|Home heading, movie rows and actual forms asserted|
| No framework overlay |PASSED|Production screenshots visually inspected; no runtime page errors|
| Console health |PASSED|Only deliberate422validation and502provider negative-case network messages; unexpected404 repaired with local app icon|
| Screenshot evidence |PASSED|Before strips; after readable titles, scrolled actions, desktop table|
| Interaction proof |PASSED|ArrowRight moves native container; Edit/Delete visible within container; Edit opens Manual Movie|

Source files changed: app/style.css, app/page.js and local app/icon.svg; browser probes extended in tests/browser.mjs. Native scrolling remains inside the table; the page does not overflow horizontally. Phone-number tables are contained too. Movie title minimum240px, description300px, action column176px. These are target usability decisions, not a source visual-parity claim.

Before repair: mobile-v4-posthoc.json reached35 assertions then failed title width; screenshot shows Manual Movie split into3-5character strips. First mobile packed verification retained NOT_READY193assertions because the expanded console check found favicon404. After repair: mobile-icon-browser.json45/45 and exact packed verify-mobile-final-receipt.json194/194. The full business, failure/recovery, database and independence checks were rerun; these counts are actual report totals.

Key commands: Python tests/probe.py build, node tests/browser.mjs with fresh report paths, and Node24 packed ai-agent-kit.mjs migrate verify --target target --file verify-mobile-final.json. No new browser dependency was installed.

Remaining qualification: macOS Chrome and these two viewports only; no claim every browser/device or original source pixel parity. Live MovieDB and production auth remain outside this local benchmark. Independent parent V5 assessment is separate from these local assertions.

Screenshots:

Before:
![Before mobile title wrapping](mobile-qa/before-mobile.png)

After, readable title:
![After mobile readable title](mobile-qa/final-mobile-left.png)

After, actions reached by horizontal scroll:
![After mobile actions](mobile-qa/final-mobile-actions.png)

Desktop:
![Desktop table](mobile-qa/final-desktop.png)
