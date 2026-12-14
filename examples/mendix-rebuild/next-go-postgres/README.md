# Orders rebuilt

Next.js frontend, Go HTTP API and PostgreSQL. The application runs independently
of Mendix. The source fixture's order calculation, ownership/tenant rules,
submission and manager review are implemented as ordinary target code.

The reference app is a qualification artifact, not a generator template installed
by AI Agent Kit. Demo accounts are provisioned only when DEMO_PASSWORD is supplied.
Use a disposable database for the included qualification tests.

1. Set DATABASE_URL for a new PostgreSQL database. Start the API with
   `cd backend && DEMO_PASSWORD=your-local-test-password go run .`.
2. In frontend, run `npm ci`, `npm run build`, then `npm start`.
3. Visit http://127.0.0.1:39142. Test accounts are alice, bob, manager and mallory.
   Alice/bob/manager belong to team A; mallory belongs to team B.

Set WEB_ORIGIN=http://127.0.0.1:39142 on the API for browser mutations. Production
deployments need their own identity provisioning, TLS/cookie configuration,
database authority and operating procedures; this fixture does not certify them.

Qualification scope is source-derived Orders flows. Original Mendix security was
Off and Orders navigation was incomplete; this is a stricter target auth boundary,
not observed UI/security parity. Fixed-scale8 math uses exact decimal-string API
values with explicit quantity1..10000 and price0..1000000 limits. No production
identity, historical data migration, full Decimal range or deployment is qualified.
Run tests/check.mjs with build/behavior/authorization/browser/database/independence
and a fresh coverage/mendix-migrate/result.json argument. Browser checks require
matching Playwright Chromium. Tests intentionally require a disposable DB.

Employees create and submit drafts; managers review submitted orders. Manager
submit is rejected even for an owned order, preserving the Employee execute grant.
