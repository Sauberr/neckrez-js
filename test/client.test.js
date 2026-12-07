// Offline tests against the built ESM output with a fake fetch.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Neckrez, AuthenticationError, InsufficientFundsError, PermissionDeniedError, NotFoundError,
         RateLimitError, NeckrezError, WaitTimeoutError, VERSION } from "../dist/esm/index.js";

const KEY = "nek_test";
const CATALOG = {
  plans: [
    { id: "ion", provider: "vultr", product: "vps", price_month: 12, available: true, locations: ["AMS", "FRA"] },
    { id: "quark", provider: "vultr", product: "vps", price_month: 6, available: true, locations: ["AMS"] },
    { id: "gpu", provider: "vultr", product: "gpu", price_month: 480, available: false, locations: ["FRA"] },
    { id: "quark", provider: "ncloud", price_month: 9.5, available: true, locations: ["AMS"] },
  ],
  locations: [{ code: "AMS", provider: "vultr" }, { code: "AMS", provider: "ncloud" }],
  os_images: [{ id: "ubuntu", provider: "vultr", versions: ["Ubuntu 24.04 LTS x64", "Ubuntu 22.04 LTS x64"] }],
  apps: [],
};

function fake() {
  const state = { calls: [], servers: new Map(), fail429: 0, statuses: [] };
  const json = (status, body, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
  state.fetch = async (url, init) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : undefined;
    state.calls.push({ method: init.method, path: u.pathname, body, headers: init.headers, query: u.search });
    if (u.pathname === "/api/meta") return json(200, CATALOG);
    if (init.headers.Authorization !== `Bearer ${KEY}`) return json(401, { detail: "Invalid API key" });
    if (state.fail429 > 0) { state.fail429--; return json(429, { detail: "slow" }, { "Retry-After": "0" }); }
    const p = u.pathname;
    if (p === "/api/v1/servers" && init.method === "GET") return json(200, { servers: [...state.servers.values()] });
    if (p === "/api/v1/servers" && init.method === "POST") {
      if (body.plan_id === "expensive") return json(402, { detail: "Not enough balance" });
      const s = { id: `s${state.servers.size + 1}`, name: body.name, status: "installing", ip: "", _body: body };
      state.servers.set(s.id, s);
      return json(200, s);
    }
    if (p === "/api/v1/servers/bulk") {
      const created = [1, 2].map((i) => ({ id: `b${i}`, name: `${body.template.name}-${i}`, status: "running" }));
      created.forEach((s) => state.servers.set(s.id, s));
      return json(207, { ok: false, created, failed: [{ name: `${body.template.name}-3`, error: "capacity" }] });
    }
    const m = p.match(/^\/api\/v1\/servers\/([^/]+)(?:\/(.+))?$/);
    if (m) {
      const s = state.servers.get(decodeURIComponent(m[1]));
      if (!s) return json(404, { detail: "Server not found" });
      if (init.method === "GET") {
        if (state.statuses.length) { s.status = state.statuses.shift(); if (s.status === "running") s.ip = "203.0.113.7"; }
        return json(200, s);
      }
      if (init.method === "PATCH") { s.name = body.name; return json(200, s); }
      if (init.method === "DELETE") { state.servers.delete(s.id); return json(200, { ok: true }); }
      if (m[2] === "swap-ip") return json(403, { detail: "Key lacks permission" }, { "X-Required-Scope": "deploy" });
      if (m[2] === "root-password") return json(200, { login: "root", password: body.password || "generated" });
      if (m[2] === "stop") { s.status = "stopped"; return json(200, s); }
    }
    if (p === "/api/v1/billing") return json(200, { balance: 42.5, transactions: [{ id: "t1", amount: 20 }] });
    if (p === "/api/v1/billing/currencies") return json(200, { min_usd: 15, vat_pct: 0, currencies: [], ...(u.searchParams.get("currency") ? { currency: { id: u.searchParams.get("currency"), min_usd: 15 } } : {}) });
    if (p === "/api/v1/billing/deposit") return json(200, { deposit: { id: "d1", status: "pending", currency: body.currency, amount_usd: body.amount_usd } });
    if (p === "/api/v1/support") return json(200, { messages: [{ text: body?.message }] });
    return json(404, { detail: "no route" });
  };
  return state;
}

function client(state, extra = {}) {
  const sleeps = [];
  const c = new Neckrez({ apiKey: KEY, baseUrl: "https://api.test", fetch: state.fetch, sleep: async (ms) => { sleeps.push(ms); }, ...extra });
  return { c, sleeps };
}

test("version", () => assert.match(VERSION, /^\d+\.\d+\.\d+$/));

test("catalogue needs no key and is cached; filters sort by price", async () => {
  const st = fake();
  const c = new Neckrez({ apiKey: "", baseUrl: "https://api.test", fetch: st.fetch });
  assert.deepEqual((await c.plans({ provider: "vultr", product: "vps" })).map((p) => p.id), ["quark", "ion"]);
  assert.deepEqual((await c.plans({ location: "FRA", available: true })).map((p) => p.id), ["ion"]);
  assert.equal((await c.plans({ maxPrice: 10 })).length, 2);
  assert.deepEqual((await c.locations("ncloud")).map((l) => l.provider), ["ncloud"]);
  assert.equal(st.calls.filter((x) => x.path === "/api/meta").length, 1);
  assert.equal(st.calls[0].headers.Authorization, undefined);
});

test("missing and wrong key", async () => {
  const st = fake();
  await assert.rejects(new Neckrez({ apiKey: "", baseUrl: "https://api.test", fetch: st.fetch }).servers.list(), /NECKREZ_API_KEY/);
  const err = await new Neckrez({ apiKey: "nek_bad", baseUrl: "https://api.test", fetch: st.fetch }).servers.list().catch((e) => e);
  assert.ok(err instanceof AuthenticationError);
  assert.ok(err instanceof NeckrezError);
  assert.equal(err.status, 401);
  assert.equal(err.name, "AuthenticationError");
});

test("create, wait, loose OS version, undefined fields not sent", async () => {
  const st = fake();
  const { c, sleeps } = client(st);
  st.statuses = ["installing", "running"];
  const s = await c.servers.create({ name: "web-1", plan: "ion", location: "AMS", os: "ubuntu", osVersion: "24.04", sshKey: "ssh-ed25519 AAAA", wait: true });
  assert.equal(s.status, "running");
  assert.equal(s.ip, "203.0.113.7");
  const body = st.servers.get(s.id)._body;
  assert.equal(body.os_version, "Ubuntu 24.04 LTS x64");
  assert.equal(body.provider, "vultr");
  assert.equal("root_password" in body, false);
  assert.deepEqual(sleeps, [5000]);
  assert.match(st.calls.at(-1).headers["User-Agent"], /^neckrez-js\//);
});

test("unknown OS version lists the real ones", async () => {
  const { c } = client(fake());
  await assert.rejects(c.servers.create({ name: "x", plan: "ion", location: "AMS", os: "ubuntu", osVersion: "18.04" }), /Ubuntu 24\.04 LTS x64/);
});

test("wait timeout", async () => {
  const st = fake();
  const { c } = client(st);
  const s = await c.servers.create({ name: "slow", plan: "ion", location: "AMS" });
  await assert.rejects(c.servers.wait(s.id, { timeout: 0 }), WaitTimeoutError);
});

test("402, 403 with scope, 404", async () => {
  const st = fake();
  const { c } = client(st);
  await assert.rejects(c.servers.create({ name: "x", plan: "expensive", location: "AMS" }), InsufficientFundsError);
  const s = await c.servers.create({ name: "x", plan: "ion", location: "AMS" });
  const e = await c.servers.swapIp(s.id).catch((x) => x);
  assert.ok(e instanceof PermissionDeniedError);
  assert.equal(e.requiredScope, "deploy");
  await assert.rejects(c.servers.get("nope"), NotFoundError);
});

test("rename, find, stop, reset password, delete", async () => {
  const st = fake();
  const { c } = client(st);
  const s = await c.servers.create({ name: "old", plan: "ion", location: "AMS" });
  assert.equal((await c.servers.rename(s.id, "new")).name, "new");
  assert.equal((await c.servers.find("new")).id, s.id);
  assert.equal(await c.servers.find("old"), undefined);
  assert.equal((await c.servers.stop(s.id)).status, "stopped");
  assert.equal((await c.servers.resetPassword(s.id)).password, "generated");
  assert.equal((await c.servers.resetPassword(s.id, { password: "Correct-Horse-9" })).password, "Correct-Horse-9");
  await c.servers.delete(s.id);
  assert.deepEqual(await c.servers.list(), []);
});

test("bulk create returns partial result on 207", async () => {
  const { c } = client(fake());
  const r = await c.servers.createMany(3, { name: "worker", plan: "quark", location: "AMS" });
  assert.equal(r.ok, false);
  assert.deepEqual(r.created.map((s) => s.name), ["worker-1", "worker-2"]);
  assert.equal(r.failed[0].error, "capacity");
});

test("retries 429 then succeeds; gives up after maxRetries", async () => {
  const st = fake();
  const { c, sleeps } = client(st);
  st.fail429 = 2;
  assert.equal(await c.billing.balance(), 42.5);
  assert.deepEqual(sleeps, [0, 0]);
  st.fail429 = 10;
  await assert.rejects(c.billing.get(), RateLimitError);
});

test("billing and support", async () => {
  const { c } = client(fake());
  assert.equal((await c.billing.currencies("btc")).currency.id, "btc");
  assert.equal((await c.billing.currencies()).currency, undefined);
  const d = await c.billing.deposit(20, "usdtbsc");
  assert.deepEqual([d.id, d.currency, d.amount_usd], ["d1", "usdtbsc", 20]);
  assert.equal((await c.support.send("hello"))[0].text, "hello");
});

test("network failure is APIConnectionError", async () => {
  const c = new Neckrez({ apiKey: KEY, baseUrl: "https://api.test", fetch: async () => { throw new TypeError("fetch failed"); } });
  const e = await c.billing.get().catch((x) => x);
  assert.equal(e.name, "APIConnectionError");
  assert.equal(e.status, 0);
});

test("CommonJS build loads", () => {
  const require = createRequire(import.meta.url);
  const cjs = require("../dist/cjs/index.js");
  assert.equal(typeof cjs.Neckrez, "function");
  assert.equal(cjs.default, cjs.Neckrez);
});
