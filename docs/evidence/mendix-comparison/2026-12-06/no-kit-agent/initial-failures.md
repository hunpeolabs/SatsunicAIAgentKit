# Initial observed failures (retained)

- Initial sandboxed psql connection to authorized 127.0.0.1:55436 returned Operation not permitted. Escalated read-only connection succeeded, PostgreSQL 14.18. Runtime/test connections also require local network permission in this environment.
- First backend check run: 5/6 checks passed; direct psycopg assertion returned b'Grace Hopper' rather than a Python str because the disposable database's encoding returned raw bytes. Added explicit UTF8 client encoding to application connections and test probes. Original output retained as first-api-checks.log.
- First Next.js production build passed compilation and TypeScript; emitted informational baseline-browser-mapping age warnings. No warnings were suppressed.
- Cost telemetry is not exposed to this agent and remains unknown.
