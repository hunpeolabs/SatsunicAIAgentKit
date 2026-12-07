import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
const [category, resultFile] = process.argv.slice(2);
const report = { schema: 1, assertions: 0, failures: 0, skipped: 0 };
const root = process.cwd(), backend = path.join(root, "backend"), base = process.env.API_URL ?? "http://127.0.0.1:39141";
const check = (actual, expected) => { report.assertions++; assert.deepEqual(actual, expected); };
function command(executable, args, cwd = root, env = {}) { const result = spawnSync(executable, args, { cwd, encoding: "utf8", env: { ...process.env, ...env }, timeout: 180000, maxBuffer: 4 * 1024 * 1024 }); process.stdout.write(result.stdout ?? ""); process.stderr.write(result.stderr ?? ""); check(result.status, 0); }
async function request(url, cookie, body) { const response = await fetch(`${base}${url}`, { method: body === undefined ? "GET" : "POST", headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: response.status, value: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] }; }
async function login(username) { const result = await request("/auth/login", null, { username, password: process.env.DEMO_PASSWORD }); check(result.status, 200); return result.cookie; }
try {
  if (category === "build") { command("go", ["build", "-o", "../build/orders-api", "."], backend); command("npm", ["run", "build"], path.join(root, "frontend")); }
  else if (category === "behavior") {
    const goReport = path.resolve("coverage/mendix-migrate/go-tests.json");
    if (fs.existsSync(goReport)) fs.rmSync(goReport);
    command("go", ["test", "-race", "-count=1", "./..."], backend, { MIGRATION_RESULT_FILE: goReport });
    const actual = JSON.parse(fs.readFileSync(goReport)); check(actual.failures, 0); check(actual.skipped, 0); check(actual.assertions > 0, true); report.assertions += actual.assertions;
    const cookie = await login("alice"), manager = await login("manager");
    const created = await request("/orders", cookie, { number: `behavior-${Date.now()}`, quantity: 3, price: "12.50" }); check(created.status, 201); check(created.value.status, "Draft");
    const precise = await request("/orders", cookie, { number: `precision-${Date.now()}`, quantity: 3, price: "12.34567890" }); check(precise.status, 201); check((await request(`/orders/${precise.value.id}/submit`, cookie, {})).value.total, "37.03703670");
    const submitted = await request(`/orders/${created.value.id}/submit`, cookie, {}); check(submitted.status, 200); check(submitted.value.total, "37.50000000");
    const approved = await request(`/orders/${created.value.id}/review`, manager, { approve: true }); check(approved.status, 200); check(approved.value.status, "Approved");
    const another = await request("/orders", cookie, { number: `reject-${Date.now()}`, quantity: 1, price: "2.25" }); check(another.status, 201); check((await request(`/orders/${another.value.id}/submit`, cookie, {})).status, 200); check((await request(`/orders/${another.value.id}/review`, manager, { approve: false })).value.status, "Rejected");
    check((await request("/orders", cookie, { number: "bad", quantity: 0, price: "12.50" })).status, 400);
    check((await request("/orders", cookie, { number: "bad", quantity: 1, price: "1.000000001" })).status, 400);
    check((await request("/orders", cookie, { number: "bad-limit", quantity: 1, price: "1000000.00000001" })).status, 400);
    check((await request("/orders", cookie, { number: created.value.number, quantity: 1, price: "1" })).status, 409);
  } else if (category === "authorization") {
    check((await request("/orders")).status, 401); check((await request("/auth/login", null, { username: "alice", password: "wrong" })).status, 401);
    const alice = await login("alice"), bob = await login("bob"), outsider = await login("mallory"), manager = await login("manager");
    check((await request("/orders", manager, { number: "manager-draft", quantity: 1, price: "1" })).status, 403);
    const order = await request("/orders", alice, { number: `auth-${Date.now()}`, quantity: 1, price: "10" }); check(order.status, 201);
    check((await request(`/orders/${order.value.id}`, bob)).status, 404); check((await request(`/orders/${order.value.id}`, outsider)).status, 404); check((await request(`/orders/${order.value.id}/submit`, bob, {})).status, 404);
    check((await request(`/orders/${order.value.id}`, manager)).status, 200);
    check((await request(`/orders/${order.value.id}/submit`, alice, {})).status, 200); check((await request(`/orders/${order.value.id}/review`, alice, { approve: true })).status, 403);
    check((await request(`/orders/${order.value.id}/review`, outsider, { approve: true })).status, 404);
    check((await request("/orders", alice, { number: "spoof", quantity: 1, price: "1", tenant: "B" })).status, 400);
    check((await request("/auth/logout", alice, {})).status, 200); check((await request("/me", alice)).status, 401);
  } else if (category === "database") {
    const cookie = await login("alice"), number = `database-${Date.now()}`;
    const created = await request("/orders", cookie, { number, quantity: 2, price: "0.10" }); check(created.status, 201);
    check((await request(`/orders/${created.value.id}/submit`, cookie, {})).value.total, "0.20000000");
    const args = [process.env.DATABASE_URL, "-At", "-v", "ON_ERROR_STOP=1", "-c", `SELECT quantity,price_units,total_units,status FROM orders WHERE id=${created.value.id}`];
    const result = spawnSync("psql", args, { encoding: "utf8", timeout: 10000 }); check(result.status, 0); check(result.stdout.trim(), "2|10000000|20000000|Submitted");
    const events = spawnSync("psql", [process.env.DATABASE_URL, "-At", "-c", `SELECT count(*) FROM order_events WHERE order_id=${created.value.id}`], { encoding: "utf8" }); check(events.status, 0); check(events.stdout.trim(), "1");
  } else if (category === "independence") {
    const manifests = [JSON.parse(fs.readFileSync("frontend/package.json")), fs.readFileSync("backend/go.mod", "utf8")];
    check(/mendix|mxcli/i.test(JSON.stringify(manifests)), false);
    const cookie = await login("alice"); check((await request("/orders", cookie)).status, 200); check((await request("/health")).value.status, "ok");
    // The baseline container has exited; the reference runner records that independently.
  } else if (category === "browser") {
    const { chromium } = await import("playwright"); const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 850 } }); const errors = []; page.on("pageerror", error => errors.push(error.message));
      await page.goto(process.env.WEB_URL ?? "http://127.0.0.1:39142"); await page.getByLabel("Username", { exact: true }).fill("alice"); await page.getByLabel("Password", { exact: true }).fill(process.env.DEMO_PASSWORD); await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.getByRole("heading", { name: "New order", exact: true }).waitFor(); report.assertions++;
      const number = `browser-${Date.now()}`; await page.getByLabel("Order number", { exact: true }).fill(number); await page.getByLabel("Quantity", { exact: true }).fill("3"); await page.getByLabel("Unit price (USD)", { exact: true }).fill("12.50"); await page.getByRole("button", { name: "Create order", exact: true }).click();
      await page.getByRole("button", { name: `Submit ${number}`, exact: true }).click(); await page.getByRole("row").filter({ hasText: number }).getByText("Submitted", { exact: true }).waitFor(); report.assertions++; check(await page.getByRole("row").filter({ hasText: number }).getByText("$37.50", { exact: true }).count(), 1);
      await page.getByRole("button", { name: "Sign out", exact: true }).click(); await page.getByLabel("Username", { exact: true }).fill("manager"); await page.getByLabel("Password", { exact: true }).fill(process.env.DEMO_PASSWORD); await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page.getByRole("button", { name: `Approve ${number}`, exact: true }).click(); await page.getByRole("row").filter({ hasText: number }).getByText("Approved", { exact: true }).waitFor(); report.assertions++;
      fs.mkdirSync("coverage/mendix-migrate", { recursive: true }); await page.screenshot({ path: "coverage/mendix-migrate/desktop.png", fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 }); check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true); await page.screenshot({ path: "coverage/mendix-migrate/mobile.png", fullPage: true }); check(errors.length, 0);
    } finally { await browser.close(); }
  } else throw new Error(`Unknown check category: ${category}`);
} catch (error) { report.failures++; console.error(error.stack); process.exitCode = 1; }
fs.mkdirSync(path.dirname(resultFile), { recursive: true }); fs.writeFileSync(resultFile, JSON.stringify(report));
