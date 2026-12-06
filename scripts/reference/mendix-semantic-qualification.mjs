// Local app requalification, not a fresh-agent benchmark. Uses existing tools;
// never installs dependencies, rewrites application code or drops a DB schema.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { once } from "node:events";
import net from "node:net";
import { SEMANTIC_DOMAINS, planSemantics, validateSemanticBaseline, compareSemanticObservations } from "../../src/mendix-migrate/semantics.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2), option = name => args[args.indexOf(name) + 1];
if (!args.includes("--target") || !args.includes("--out") || !args.includes("--python")) {
  console.error("Usage: node scripts/reference/mendix-semantic-qualification.mjs --target /retained/video --python /existing/env/bin/python --out /new/evidence-dir");
  process.exit(2);
}
const target = path.resolve(option("--target")), output = path.resolve(option("--out")), python = path.resolve(option("--python"));
if (fs.existsSync(output)) throw new Error("Use a fresh output directory; retained attempts are immutable");
fs.mkdirSync(output, { recursive: true });
const retained = path.join(root, "docs/evidence/mendix-complex/2026-12-06");
const dsn = "postgresql://video_benchmark@127.0.0.1:55436/video_benchmark";
const schema = `semantic_q_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const initialSchema = `${schema}_old`;
const sha256 = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const harnessIdentity = Object.fromEntries([fileURLToPath(import.meta.url), path.join(root, "src/mendix-migrate/semantics.mjs")].map(file => [path.relative(root, file), sha256(fs.readFileSync(file))]));
const write = (name, value) => fs.writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + "\n");
const raw = [], observations = [], started = new Date().toISOString();
const sourcePaths = {
  provenance: "forward-agent/source-provenance.json",
  decimal: "evaluator/source-api-probe-r2.log",
  widget: "evaluator/source-fee-values.log",
  widgetRunner: "evaluator/runners/source_browser.mjs",
  widgetFormat: "forward-agent/source-decimal-widget-format.json",
  search: "forward-agent/source-filter-summary.json",
  core: "evaluator/source-core-r4/source-core-results.json"
};
const evidence = Object.fromEntries(Object.entries(sourcePaths).map(([key, rel]) => {
  const bytes = fs.readFileSync(path.join(retained, rel));
  fs.mkdirSync(path.join(output, "source-evidence"), { recursive: true });
  const copy = `source-evidence/${key}${path.extname(rel)}`;
  fs.writeFileSync(path.join(output, copy), bytes);
  return [key, { path: rel, copied: copy, sha256: sha256(bytes) }];
}));
const ref = key => `${evidence[key].path}#sha256:${evidence[key].sha256}`;
const provenance = JSON.parse(fs.readFileSync(path.join(retained, sourcePaths.provenance), "utf8"));
const sourceMpr = path.join(provenance.source.root, provenance.source.project);
const sourceMprBefore = sha256(fs.readFileSync(sourceMpr));
if (sourceMprBefore !== provenance.mprSha256) throw new Error("Live source MPR does not match retained source provenance");
function targetFiles(base) {
  const result = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", ".next", "coverage", "__pycache__", ".git", ".ai-agent-kit"].includes(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) result.push({ path: path.relative(base, file), sha256: sha256(fs.readFileSync(file)) });
      else throw new Error("Unsupported target entry: " + file);
    }
  }
  walk(base); return result.sort((a, b) => a.path.localeCompare(b.path));
}
const initialTarget = path.join(retained, "forward-agent/initial-candidate");
const before = targetFiles(target), initialBefore = targetFiles(initialTarget);
const fact = (id, domain, owner, settings, sources) => ({ id, domain, owner, settings, features: [id], sources });
const profile = {
  schema: 1, sourceRevision: provenance.source.revision,
  coverage: Object.fromEntries(Object.keys(SEMANTIC_DOMAINS).map(domain => [domain, {
    status: "UNKNOWN", reason: "Bounded requalification; other source constructs and full source coverage are not qualified here", sources: [ref("provenance")]
  }])),
  facts: [
    fact("movie-rating", "decimal_model", "Inventory.Movie.Rating", { scale: 8, observedInput: "1.12345678" }, [ref("decimal")]),
    fact("fee-input", "decimal_widget", "Payment.Fee_NewEdit", { decimalPrecision: 2, editedInput: "1.12345678" }, [ref("widget"), ref("widgetRunner"), ref("widgetFormat")]),
    fact("movie-date", "date_time", "Inventory.Movie.ReleaseDate", { qualification: "UTC calendar and explicit-offset transport boundary" }, [ref("core")]),
    fact("minimum-age", "defaults", "Configuration.Configuration.MemberMinimumAge", { initial: 10, explicitZero: 0, unset: null }, [ref("core")]),
    fact("movie-search", "literal_search", "Inventory.Movie_Overview", { titleOperator: "Contains", caseInsensitive: true }, [ref("search")]),
    fact("member-save", "transactions_hooks", "VideoRentals.Act_Member_Save", { fullName: "first + space + last", draftFailure: "whole request transaction rollback" }, [ref("core")])
  ]
};
// Deliberately leave coverage UNKNOWN even for selected domains: a bounded
// handful of cases does not establish complete extraction of the public app.
const plan = planSemantics(profile);
const expected = {
  "movie-rating:precision": ["1.12345678", "decimal", "SOURCE_RUNTIME", "DECIMAL"],
  "movie-rating:persistence": ["1.12345678", "decimal", "MODEL_DERIVED", "DECIMAL"],
  "fee-input:edited-input": ["1.12", "widget", "SOURCE_RUNTIME", "DECIMAL"],
  "fee-input:untouched-input": ["1.12345678", "widgetFormat", "MODEL_DERIVED", "DECIMAL"],
  "fee-input:adjacent-input": [{ rental_fee: "1.12000000", late_fee: "2.99000000", total_amount_due: "3.13000000", discount: "-1.13000000" }, "widgetFormat", "MODEL_DERIVED", "EXACT"],
  "movie-date:round-trip": ["2000-01-02T00:00:00+00:00", "core", "MODEL_DERIVED", "INSTANT"],
  "movie-date:timezone-boundary": ["2000-01-02T00:00:00Z", "core", "MODEL_DERIVED", "INSTANT"],
  "movie-date:calendar-edit": ["2000-01-02", "core", "MODEL_DERIVED", "EXACT"],
  "minimum-age:unset-versus-zero": [{ unsetStatus: 200, unset: null, zero: 0 }, "core", "MODEL_DERIVED", "EXACT"],
  "minimum-age:startup-restart": [{ initial: 10, explicitZeroRestart: 0, unsetRestart: 10 }, "core", "MODEL_DERIVED", "EXACT"],
  "movie-search:literal-markers": [{ percent: ["Sem % marker"], underscore: ["Sem _ marker"], slash: ["Sem \\ marker"] }, "search", "MODEL_DERIVED", "EXACT"],
  "movie-search:operators": [{ contains: ["Sem plain"], caseInsensitive: ["Sem plain"] }, "search", "MODEL_DERIVED", "EXACT"],
  "movie-search:controls": [["Sem % marker"], "search", "MODEL_DERIVED", "EXACT"],
  "member-save:hook-effects": [{ full_name: "Semantic Member", active: true }, "core", "MODEL_DERIVED", "EXACT"],
  "member-save:rollback-retry": [{ failureStatus: 503, membersAfterFailure: 0, phonesAfterFailure: 0, retryStatus: 201, membersAfterRetry: 1, phonesAfterRetry: 2 }, "core", "MODEL_DERIVED", "EXACT"],
  "member-save:draft-lifecycle": [{ stagedVisible: true, persistedBeforeCancel: 0, persistedAfterCancel: 0 }, "core", "MODEL_DERIVED", "EXACT"]
};
const baseline = validateSemanticBaseline(plan, { schema: 1, planDigest: plan.digest, observations: plan.cases.map(item => {
  const [value, key, origin, comparison] = expected[item.id.replace(/^semantic:/, "")];
  return { id: item.id, expected: value, comparison, origin, sources: [ref(key)], reason: origin === "SOURCE_RUNTIME" ? "Exact retained source-runtime value; source not rerun in this qualification" : "Source-derived/model expectation applied to a newly executed target probe; no new source runtime equivalence claim" };
}) });
write("plan.json", plan); write("baseline.json", baseline); write("source-evidence.json", evidence);
const observe = (suffix, actual) => observations.push({ id: "semantic:" + suffix, actual });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function portIsFree(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => server.close(resolve));
  });
}
async function request(base, method, endpoint, data) {
  const response = await fetch(base + endpoint, { method, headers: { "content-type": "application/json" }, ...(data === undefined ? {} : { body: JSON.stringify(data) }), signal: AbortSignal.timeout(10000) });
  const body = await response.json(); raw.push({ at: new Date().toISOString(), base, method, endpoint, ...(data === undefined ? {} : { request: data }), status: response.status, body });
  return { status: response.status, body };
}
const dbCode = String.raw`import json,sys,psycopg
from psycopg.rows import dict_row
data=json.load(sys.stdin)
assert data['schema'].startswith('semantic_q_') and data['schema'].replace('_','').isalnum()
with psycopg.connect(data['dsn'],row_factory=dict_row) as c:
 c.execute('SET search_path TO '+data['schema'])
 result=c.execute(data['sql'],data.get('params',[]))
 print(json.dumps(result.fetchall() if result.description else [],default=str))
`;
function sql(dbSchema, statement, params = []) {
  const result = spawnSync(python, ["-c", dbCode], { input: JSON.stringify({ dsn, schema: dbSchema, sql: statement, params }), encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" }, timeout: 10000 });
  if (result.status !== 0) throw new Error("DB probe failed: " + result.stderr);
  const rows = JSON.parse(result.stdout); raw.push({ dbSchema, sql: statement, params, rows }); return rows;
}
let backend, next, browser, context, page;
async function stop(child) {
  if (!child || child.exitCode !== null) return;
  const exited = once(child, "exit"); child.kill("SIGTERM");
  await Promise.race([exited, wait(5000).then(() => { if (child.exitCode === null) child.kill("SIGKILL"); })]);
}
async function startBackend(base, dbSchema, port) {
  await portIsFree(port);
  const log = fs.openSync(path.join(output, `backend-${dbSchema}.log`), "a");
  const child = spawn(python, ["-m", "uvicorn", "backend.app:app", "--host", "127.0.0.1", "--port", String(port)], { cwd: base, env: { ...process.env, DATABASE_URL: dsn, DB_SCHEMA: dbSchema, APP_TODAY: "2026-12-06", PYTHONDONTWRITEBYTECODE: "1" }, stdio: ["ignore", log, log] });
  fs.closeSync(log);
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return child; } catch {}
    if (child.exitCode !== null) throw new Error("Backend exited: " + child.exitCode);
    await wait(100);
  }
  await stop(child); throw new Error("Backend did not become ready");
}
async function defaults(base, dbSchema, appPath, port) {
  const initial = (await request(base, "GET", "/configuration")).body.member_minimum_age;
  const unset = await request(base, "PUT", "/configuration", { member_minimum_age: null });
  const zero = await request(base, "PUT", "/configuration", { member_minimum_age: 0 });
  observe("minimum-age:unset-versus-zero", { unsetStatus: unset.status, unset: unset.body.member_minimum_age ?? null, zero: zero.body.member_minimum_age });
  await stop(backend); backend = await startBackend(appPath, dbSchema, port);
  const explicitZeroRestart = (await request(base, "GET", "/configuration")).body.member_minimum_age;
  sql(dbSchema, "UPDATE configuration SET member_minimum_age=NULL WHERE id=1");
  await stop(backend); backend = await startBackend(appPath, dbSchema, port);
  const unsetRestart = (await request(base, "GET", "/configuration")).body.member_minimum_age;
  observe("minimum-age:startup-restart", { initial, explicitZeroRestart, unsetRestart });
}
let result, historicalResult, failure;
try {
  for (const port of [8858, 8859, 3358]) await portIsFree(port);
  // Each schema must be new. There are intentionally no DROP/TRUNCATE statements.
  if (sql(schema, "SELECT nspname FROM pg_namespace WHERE nspname=ANY(%s)", [[schema, initialSchema]]).length) throw new Error("Scratch schema already exists");
  backend = await startBackend(target, schema, 8858);
  const api = "http://127.0.0.1:8858/api";
  await defaults(api, schema, target, 8858);
  const movie = (await request(api, "POST", "/movies", { title: "Precise semantic movie", rating: "1.12345678", release_date: "2000-01-02T00:00:00Z" })).body;
  observe("movie-rating:precision", movie.rating);
  observe("movie-date:round-trip", movie.release_date);
  const offset = (await request(api, "POST", "/movies", { title: "Offset semantic movie", release_date: "2000-01-01T19:00:00-05:00" })).body;
  observe("movie-date:timezone-boundary", offset.release_date);
  await stop(backend); backend = await startBackend(target, schema, 8858);
  observe("movie-rating:persistence", sql(schema, "SELECT rating AS value FROM movies WHERE id=%s", [movie.id])[0].value);
  const titles = ["Sem % marker", "Sem _ marker", "Sem \\ marker", "Sem plain"];
  for (const title of titles) await request(api, "POST", "/movies", { title });
  const search = async query => (await request(api, "GET", "/movies?" + query)).body.items.map(item => item.title).sort();
  observe("movie-search:literal-markers", { percent: await search("title=%25"), underscore: await search("title=_"), slash: await search("title=%5C") });
  observe("movie-search:operators", { contains: await search("title=plain"), caseInsensitive: await search("title=PLAIN") });
  const member = { first_name: "Semantic", last_name: "Member", email: "semantic@example.test", rating: "Gold", birthday: "1990-01-01" };
  const hook = (await request(api, "POST", "/members", member)).body;
  observe("member-save:hook-effects", { full_name: hook.full_name, active: hook.active });
  sql(schema, "CREATE FUNCTION semantic_second_write() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.phone_number='fail-second-write' THEN RAISE EXCEPTION 'qualification second-write failure'; END IF; RETURN NEW; END $$");
  sql(schema, "CREATE TRIGGER semantic_second_write BEFORE INSERT ON phones FOR EACH ROW EXECUTE FUNCTION semantic_second_write()");
  const draft = { ...member, first_name: "Atomic", phones: [{ phone_number: "first-write" }, { phone_number: "fail-second-write" }] };
  const failed = await request(api, "POST", "/members", draft);
  const counts = () => ({ members: sql(schema, "SELECT count(*)::int AS n FROM members WHERE first_name='Atomic'")[0].n, phones: sql(schema, "SELECT count(*)::int AS n FROM phones WHERE phone_number IN ('first-write','fail-second-write')")[0].n });
  const afterFailure = counts(); sql(schema, "DROP TRIGGER semantic_second_write ON phones");
  const retried = await request(api, "POST", "/members", draft), afterRetry = counts();
  observe("member-save:rollback-retry", { failureStatus: failed.status, membersAfterFailure: afterFailure.members, phonesAfterFailure: afterFailure.phones, retryStatus: retried.status, membersAfterRetry: afterRetry.members, phonesAfterRetry: afterRetry.phones });
  const preciseFee = (await request(api, "POST", "/fees", { rental_fee: "1.12345678" })).body;
  const log = fs.openSync(path.join(output, "next.log"), "w");
  next = spawn(process.execPath, [path.join(target, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", "3358"], { cwd: target, env: { ...process.env, API_ORIGIN: "http://127.0.0.1:8858", NEXT_TELEMETRY_DISABLED: "1" }, stdio: ["ignore", log, log] }); fs.closeSync(log);
  for (let i = 0; i < 120; i++) { try { if ((await fetch("http://127.0.0.1:3358")).ok) break; } catch {} if (next.exitCode !== null) throw new Error("Next exited"); await wait(100); }
  const { chromium } = await import(pathToFileURL(path.join(target, "node_modules/playwright/index.mjs")).href);
  browser = await chromium.launch({ headless: true, executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  await context.tracing.start({ screenshots: true, snapshots: true, sources: false });
  page = await context.newPage(); const browserErrors = []; page.on("pageerror", error => browserErrors.push(error.message));
  await page.goto("http://127.0.0.1:3358");
  const nav = async name => page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name, exact: true }).click();
  await nav("Movies");
  await page.getByRole("row").filter({ hasText: "Precise semantic movie" }).getByRole("button", { name: "Edit", exact: true }).click();
  let dialog = page.getByRole("dialog").last();
  observe("movie-date:calendar-edit", await dialog.getByLabel("Release date", { exact: true }).inputValue());
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByLabel("Search movies", { exact: true }).fill("%");
  const searchResponse = page.waitForResponse(response => response.url().includes("/api/movies?") && response.url().includes("search=%25"));
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await searchResponse;
  await page.getByRole("row").filter({ hasText: "Sem % marker" }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 1 && document.querySelector("tbody tr")?.textContent.includes("Sem % marker"));
  observe("movie-search:controls", await page.locator("tbody tr").evaluateAll(rows => rows.map(row => row.querySelector("td:nth-child(2)")?.textContent ?? row.textContent).filter(Boolean)));
  await nav("Fees");
  await page.getByRole("row").filter({ has: page.getByRole("cell", { name: "1.12", exact: true }) }).getByRole("button", { name: "Edit", exact: true }).click();
  dialog = page.getByRole("dialog").last(); await dialog.getByRole("button", { name: "Save", exact: true }).click(); await dialog.waitFor({ state: "hidden" });
  observe("fee-input:untouched-input", (await request(api, "GET", "/fees/" + preciseFee.id)).body.rental_fee);
  await page.getByRole("button", { name: "New fee", exact: true }).click(); dialog = page.getByRole("dialog").last();
  for (const [name, value] of [["Rental fee", "1.12345678"], ["Late fee", "2.98765432"], ["Total amount due", "3.125"], ["Discount", "-1.125"]]) { await dialog.getByLabel(name, { exact: true }).fill(value); await dialog.getByLabel(name, { exact: true }).blur(); }
  observe("fee-input:edited-input", await dialog.getByLabel("Rental fee", { exact: true }).inputValue());
  await page.screenshot({ path: path.join(output, "fee-edited.png") });
  await dialog.getByRole("button", { name: "Save", exact: true }).click(); await dialog.waitFor({ state: "hidden" });
  const savedFee = (await request(api, "GET", "/fees")).body.items[0];
  observe("fee-input:adjacent-input", Object.fromEntries(["rental_fee", "late_fee", "total_amount_due", "discount"].map(key => [key, savedFee[key]])));
  await nav("Members"); const phoneCount = (await request(api, "GET", "/phones")).body.total;
  await page.getByRole("button", { name: "New member", exact: true }).click(); dialog = page.getByRole("dialog").last();
  await dialog.getByRole("button", { name: "New phone number" }).click(); const phone = page.getByRole("dialog").last();
  await phone.getByLabel("Phone number", { exact: true }).fill("semantic-cancel-draft"); await phone.getByRole("button", { name: "Save", exact: true }).click();
  dialog = page.getByRole("dialog").last(); const stagedVisible = await dialog.getByText("semantic-cancel-draft", { exact: true }).isVisible();
  const persistedBeforeCancel = (await request(api, "GET", "/phones")).body.total - phoneCount;
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  observe("member-save:draft-lifecycle", { stagedVisible, persistedBeforeCancel, persistedAfterCancel: (await request(api, "GET", "/phones")).body.total - phoneCount });
  await context.tracing.stop({ path: path.join(output, "browser-trace.zip") });
  write("browser.json", { version: await browser.version(), browserErrors, timezoneId: "UTC" });
  if (browserErrors.length) throw new Error("Browser runtime errors: " + browserErrors.join(", "));
  result = compareSemanticObservations(plan, baseline, observations); write("current-result.json", result);
  await browser.close(); browser = undefined; await stop(next); next = undefined; await stop(backend);
  const saved = [...observations]; observations.length = 0;
  backend = await startBackend(initialTarget, initialSchema, 8859);
  await defaults("http://127.0.0.1:8859/api", initialSchema, initialTarget, 8859);
  historicalResult = compareSemanticObservations(plan, baseline, observations);
  write("historical-initial-observations.json", observations); write("historical-initial-result.json", historicalResult);
  observations.length = 0; observations.push(...saved);
} catch (caught) {
  failure = { message: caught.message, stack: caught.stack };
  if (page && !page.isClosed()) { fs.writeFileSync(path.join(output, "failed-page.html"), await page.content()); await page.screenshot({ path: path.join(output, "failed-page.png") }).catch(() => {}); }
  if (context) await context.tracing.stop({ path: path.join(output, "failed-browser-trace.zip") }).catch(() => {});
}
finally {
  if (browser) await browser.close().catch(() => {}); await stop(next); await stop(backend);
  write("raw-execution.json", raw); write("current-observations.json", observations);
  const after = targetFiles(target), initialAfter = targetFiles(initialTarget);
  const sourceMprAfter = sha256(fs.readFileSync(sourceMpr));
  const harnessAfter = Object.fromEntries(Object.keys(harnessIdentity).map(file => [file, sha256(fs.readFileSync(path.join(root, file)))]));
  const summary = { schema: 1, started, finished: new Date().toISOString(), status: failure ? "FAILED" : result?.counts.FAILED === 0 && result?.counts.NOT_RUN === 0 && historicalResult?.counts.FAILED > 0 ? "SELECTED_CASES_PASSED_AND_HISTORICAL_DEFECT_DETECTED" : "FAILED", target, sourceRevision: provenance.source.revision, sourceMprBefore, sourceMprAfter, scratchSchemas: [schema, initialSchema], sourceFiles: evidence, targetBefore: before, targetAfter: after, initialBefore, initialAfter, sourceAndTargetBytesStable: sourceMprBefore === sourceMprAfter && JSON.stringify(before) === JSON.stringify(after) && JSON.stringify(initialBefore) === JSON.stringify(initialAfter), selectedCurrentCases: result?.counts, sourceRuntimeParity: result?.sourceRuntimeParity, historicalInitialCases: historicalResult?.counts, historicalCounterexamples: historicalResult?.counterexamples, failure: failure ?? null, limitations: ["Actual retained Next.js/FastAPI/PostgreSQL app requalification, not a fresh agent generation or model-effectiveness comparison", "Source runtime is not rerun; only two exact retained source-runtime observations are labeled SOURCE_RUNTIME", "Other expectations are MODEL_DERIVED; historical status-only evidence is not promoted into structured runtime equivalence", "UNKNOWN extraction coverage intentionally leaves overall semantic plan and migration NOT_READY despite passing selected cases", "No enabled-security/XPath/jobs/live-provider or production-data qualification", "Historical default probes replay retained initial backend; unexecuted historical cases remain NOT_RUN", "Fresh scratch schemas retained; no unrelated data or source files removed", "Browser runs existing retained production build; this script does not rebuild or authenticate the application artifact"] };
  summary.harnessIdentity = harnessIdentity; summary.harnessAfter = harnessAfter;
  summary.harnessBytesStable = JSON.stringify(harnessIdentity) === JSON.stringify(harnessAfter);
  write("summary.json", summary); console.log(JSON.stringify({ status: summary.status, selectedCurrentCases: summary.selectedCurrentCases, historicalInitialCases: summary.historicalInitialCases, sourceAndTargetBytesStable: summary.sourceAndTargetBytesStable, harnessBytesStable: summary.harnessBytesStable, failure: summary.failure }));
  process.exitCode = summary.status.startsWith("SELECTED_CASES_PASSED") && summary.sourceAndTargetBytesStable && summary.harnessBytesStable ? 0 : 1;
}
