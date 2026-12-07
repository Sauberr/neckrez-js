/**
 * Client for the Neckrez API: rent VPS, dedicated CPU, GPU and bare metal servers paid in crypto.
 *
 *   import { Neckrez } from "neckrez";
 *   const client = new Neckrez();            // NECKREZ_API_KEY from the environment
 *   const server = await client.servers.create({ name: "web-1", plan: "ion", location: "AMS", wait: true });
 *
 * No dependencies: uses the global fetch (Node 18+, Deno, Bun, browsers, Cloudflare Workers).
 * Docs: https://neckrez.tech/docs/sdk
 */

export const VERSION = "0.1.0";
export const DEFAULT_BASE_URL = "https://neckrez.tech";

// ── types ───────────────────────────────────────────────────────────────────

export type ServerStatus = "installing" | "running" | "stopped" | "rebooting" | "suspended" | "archiving";
export type Provider = "vultr" | "digitalocean" | "linode" | "hetzner" | "ncloud" | (string & {});
export type Product = "vps" | "dedicated" | "gpu" | "metal";

export interface Server {
  id: string;
  name: string;
  provider: Provider;
  status: ServerStatus;
  ip: string;
  ipv6?: string;
  login?: string;
  location?: { code: string; city?: string };
  os?: { name?: string; version?: string; app?: string };
  plan?: { id: string; vcpu?: number; ram_gb?: number; disk_gb?: number; bandwidth_tb?: number; price_month?: number; price_hour?: number };
  billing_mode?: "hourly" | "monthly";
  recovery?: { available: boolean; state: string; key?: string; fingerprint?: string };
  created_at?: number;
  [extra: string]: unknown;
}

export interface Plan {
  id: string;
  name?: string;
  provider: Provider;
  product?: Product;
  type?: string;
  vcpu: number;
  ram_gb: number;
  disk_gb: number;
  disk_kind?: string;
  bandwidth_tb?: number;
  price_month: number;
  price_hour: number;
  locations: string[];
  available: boolean;
  [extra: string]: unknown;
}

export interface Location {
  code: string;
  city: string;
  country?: string;
  region?: string;
  provider: Provider;
  [extra: string]: unknown;
}

export interface OSImage {
  id: string;
  name: string;
  versions: string[];
  provider: Provider;
  [extra: string]: unknown;
}

export interface Catalog {
  plans: Plan[];
  locations: Location[];
  os_images: OSImage[];
  apps: Array<Record<string, unknown>>;
  [extra: string]: unknown;
}

export interface Backup {
  id: string;
  server_id: string;
  label: string;
  status: "pending" | "available" | "expired" | "error";
  provider?: string;
  plan_id?: string;
  created_at?: number;
  expires_at?: number;
}

export interface Transaction {
  id: string;
  amount: number;
  vat?: number;
  kind?: string;
  method?: string;
  status?: string;
  description?: string;
  created_at?: number;
}

export interface Billing {
  balance: number;
  transactions: Transaction[];
}

export interface Deposit {
  id: string;
  status: "pending" | "completed" | "failed" | "expired" | "refunded";
  amount_usd: number;
  vat_usd?: number;
  total_usd?: number;
  currency: string;
  coin?: string;
  network?: string;
  address?: string;
  pay_amount?: number;
  expires_at?: number | null;
  created_at?: number;
}

export interface Currencies {
  min_usd: number;
  vat_pct: number;
  currencies: Array<{ id: string; ticker: string; name: string; network: string; stablecoin: boolean }>;
  currency?: { id: string; min_usd: number };
}

export interface CreateServerOptions {
  name: string;
  /** Plan id from `client.plans()`, for example "ion". */
  plan: string;
  /** Location code from `client.locations()`, for example "AMS". */
  location: string;
  /** Default "vultr". */
  provider?: Provider;
  /** OS id, for example "ubuntu". */
  os?: string;
  /** Exact or loose version: "24.04" matches "Ubuntu 24.04 LTS x64". */
  osVersion?: string;
  /** Marketplace app id (Docker, WireGuard, ...). */
  app?: string;
  /** SSH public key text. */
  sshKey?: string;
  /** Without sshKey or rootPassword a random password is set and shown in the dashboard. */
  rootPassword?: string;
  cloudInit?: string;
  backups?: boolean;
  ddos?: boolean;
  billing?: "hourly" | "monthly";
  firewall?: boolean;
  /** Resolve once the server is running. */
  wait?: boolean | WaitOptions;
}

export interface WaitOptions {
  status?: ServerStatus;
  /** Milliseconds, default 900 000 (15 minutes). */
  timeout?: number;
  /** Milliseconds between polls, default 5000. */
  interval?: number;
}

export interface BulkResult {
  ok: boolean;
  created: Server[];
  failed: Array<{ name?: string; error?: string; status?: number }>;
}

export interface PlanFilter {
  product?: Product;
  provider?: Provider;
  location?: string;
  /** Monthly price in US dollars. */
  maxPrice?: number;
  available?: boolean;
}

export interface NeckrezOptions {
  /** Default: process.env.NECKREZ_API_KEY. */
  apiKey?: string;
  /** Default: process.env.NECKREZ_API_URL or https://neckrez.tech. */
  baseUrl?: string;
  /** Milliseconds per request, default 60 000. */
  timeout?: number;
  /** Retries for 429, 502, 503 and 504, default 3. */
  maxRetries?: number;
  /** Custom fetch, for tests or proxies. */
  fetch?: typeof fetch;
  userAgent?: string;
  /** @internal */
  sleep?: (ms: number) => Promise<void>;
}

// ── errors ──────────────────────────────────────────────────────────────────

export class NeckrezError extends Error {
  /** HTTP status, 0 when the server was not reached. */
  readonly status: number;
  readonly detail: unknown;
  /** The permission a 403 asks for (read, deploy, destroy, support, billing). */
  readonly requiredScope?: string;

  constructor(message: string, status = 0, detail?: unknown, requiredScope?: string) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.detail = detail;
    this.requiredScope = requiredScope;
  }
}
export class APIConnectionError extends NeckrezError {}
export class BadRequestError extends NeckrezError {}
export class AuthenticationError extends NeckrezError {}
export class InsufficientFundsError extends NeckrezError {}
export class PermissionDeniedError extends NeckrezError {}
export class NotFoundError extends NeckrezError {}
export class RateLimitError extends NeckrezError {}
export class APIError extends NeckrezError {}
export class WaitTimeoutError extends NeckrezError {}

const ERROR_BY_STATUS: Record<number, typeof NeckrezError> = {
  400: BadRequestError,
  401: AuthenticationError,
  402: InsufficientFundsError,
  403: PermissionDeniedError,
  404: NotFoundError,
  429: RateLimitError,
};

function errorFor(status: number, payload: unknown, scope?: string): NeckrezError {
  let detail: unknown = payload && typeof payload === "object" ? (payload as { detail?: unknown }).detail : payload;
  let text: string;
  if (Array.isArray(detail)) {
    text = detail.map((d) => (d && typeof d === "object" && "msg" in d ? String((d as { msg: unknown }).msg) : String(d))).join("; ");
  } else {
    text = detail ? String(detail) : `HTTP ${status}`;
  }
  if (scope) text += ` (the key needs the '${scope}' permission)`;
  const Cls = ERROR_BY_STATUS[status] ?? APIError;
  return new Cls(`${status}: ${text}`, status, detail, scope ?? undefined);
}

// ── transport ───────────────────────────────────────────────────────────────

function env(name: string): string | undefined {
  const g = globalThis as { process?: { env?: Record<string, string | undefined> } };
  return g.process?.env?.[name];
}

const RETRY = new Set([429, 502, 503, 504]);

class Transport {
  readonly baseUrl: string;
  apiKey?: string;
  private readonly timeout: number;
  private readonly maxRetries: number;
  private readonly fetchFn: typeof fetch;
  private readonly userAgent: string;
  readonly sleep: (ms: number) => Promise<void>;

  constructor(o: NeckrezOptions) {
    this.apiKey = o.apiKey ?? env("NECKREZ_API_KEY");
    this.baseUrl = (o.baseUrl ?? env("NECKREZ_API_URL") ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeout = o.timeout ?? 60_000;
    this.maxRetries = o.maxRetries ?? 3;
    const f = o.fetch ?? (globalThis as { fetch?: typeof fetch }).fetch;
    if (!f) throw new NeckrezError("no fetch available: use Node 18+ or pass options.fetch");
    this.fetchFn = f;
    this.userAgent = o.userAgent ?? `neckrez-js/${VERSION}`;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  async request<T>(method: string, path: string, opts: { body?: unknown; query?: Record<string, string | undefined>; auth?: boolean } = {}): Promise<T> {
    let url = this.baseUrl + path;
    if (opts.query) {
      const q = Object.entries(opts.query).filter(([, v]) => v !== undefined && v !== "") as [string, string][];
      if (q.length) url += "?" + new URLSearchParams(q).toString();
    }
    const headers: Record<string, string> = { Accept: "application/json" };
    // Browsers refuse to set User-Agent; only send it where it is allowed.
    if (typeof (globalThis as { window?: unknown }).window === "undefined") headers["User-Agent"] = this.userAgent;
    if (opts.auth !== false) {
      if (!this.apiKey) {
        throw new NeckrezError("no API key: pass { apiKey } or set NECKREZ_API_KEY (create one at https://neckrez.tech/dashboard/api-keys)");
      }
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    let body: string | undefined;
    if (opts.body !== undefined) {
      body = JSON.stringify(opts.body);
      headers["Content-Type"] = "application/json";
    }

    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.timeout);
      let res: Response;
      try {
        res = await this.fetchFn(url, { method, headers, body, signal: ctrl.signal });
      } catch (e) {
        throw new APIConnectionError(`cannot reach ${this.baseUrl}: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        clearTimeout(timer);
      }
      const raw = await res.text();
      let payload: unknown = {};
      if (raw) {
        try {
          payload = JSON.parse(raw);
        } catch {
          payload = { detail: raw.slice(0, 300) };
        }
      }
      if (res.ok) return payload as T; // 200-299, including 207 from bulk create
      if (RETRY.has(res.status) && attempt < this.maxRetries) {
        const ra = Number(res.headers.get("Retry-After"));
        const delay = Number.isFinite(ra) && res.headers.get("Retry-After") !== null ? ra * 1000 : 2 ** (attempt + 1) * 1000;
        await this.sleep(Math.min(delay, 60_000));
        continue;
      }
      throw errorFor(res.status, payload, res.headers.get("X-Required-Scope") ?? undefined);
    }
  }
}

const enc = encodeURIComponent;

function compact<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

// ── resources ───────────────────────────────────────────────────────────────

export class Servers {
  constructor(private readonly t: Transport, private readonly client: Neckrez) {}

  /** All servers of the account, newest first. */
  async list(): Promise<Server[]> {
    return (await this.t.request<{ servers: Server[] }>("GET", "/api/v1/servers")).servers ?? [];
  }

  get(id: string): Promise<Server> {
    return this.t.request("GET", `/api/v1/servers/${enc(id)}`);
  }

  /** The server with exactly this name, or undefined. */
  async find(name: string): Promise<Server | undefined> {
    return (await this.list()).find((s) => s.name === name);
  }

  private async body(o: Omit<CreateServerOptions, "wait">): Promise<Record<string, unknown>> {
    const provider = o.provider ?? "vultr";
    return compact({
      name: o.name,
      plan_id: o.plan,
      location_code: o.location,
      provider,
      os_id: o.os,
      os_version: o.osVersion ? await this.matchVersion(provider, o.os ?? "", o.osVersion) : undefined,
      app_id: o.app,
      ssh_key: o.sshKey,
      root_password: o.rootPassword,
      cloud_init: o.cloudInit,
      addon_auto_backups: o.backups,
      addon_ddos: o.ddos,
      billing: o.billing,
      firewall: o.firewall,
    });
  }

  private async matchVersion(provider: string, osId: string, wanted: string): Promise<string> {
    if (!osId) return wanted;
    const image = (await this.client.catalog()).os_images.find((i) => i.id === osId && i.provider === provider);
    if (!image) return wanted;
    if (image.versions.includes(wanted)) return wanted;
    const hit = image.versions.find((v) => v.toLowerCase().includes(wanted.toLowerCase()));
    if (!hit) throw new NeckrezError(`no ${osId} version matching '${wanted}' on ${provider}; available: ${image.versions.join(", ")}`);
    return hit;
  }

  /** Create a server; the first hour is charged from the balance. */
  async create(o: CreateServerOptions): Promise<Server> {
    const { wait, ...rest } = o;
    const server = await this.t.request<Server>("POST", "/api/v1/servers", { body: await this.body(rest) });
    if (wait) return this.wait(server.id, typeof wait === "object" ? wait : {});
    return server;
  }

  /** Up to 10 copies named `<name>-1`, `<name>-2`, ... Best effort: check `failed`. */
  async createMany(count: number, o: CreateServerOptions): Promise<BulkResult> {
    const { wait, ...rest } = o;
    const res = await this.t.request<BulkResult>("POST", "/api/v1/servers/bulk", { body: { count, template: await this.body(rest) } });
    if (wait) {
      const w = typeof wait === "object" ? wait : {};
      res.created = await Promise.all((res.created ?? []).map((s) => this.wait(s.id, w)));
    }
    return res;
  }

  /** Change only the name; the server keeps running. */
  rename(id: string, name: string): Promise<Server> {
    return this.t.request("PATCH", `/api/v1/servers/${enc(id)}`, { body: { name } });
  }

  start(id: string): Promise<Server> {
    return this.action(id, "start");
  }

  /** Power off. A stopped server is still billed while it exists. */
  stop(id: string): Promise<Server> {
    return this.action(id, "stop");
  }

  reboot(id: string): Promise<Server> {
    return this.action(id, "reboot");
  }

  /** A different public IPv4 (a few minutes; small fee and a cooldown). */
  swapIp(id: string): Promise<Server> {
    return this.action(id, "swap-ip");
  }

  /** New password for the login user without erasing the disk. Empty password: a random one. */
  resetPassword(id: string, o: { password?: string; port?: number } = {}): Promise<{ login: string; password: string }> {
    return this.t.request("POST", `/api/v1/servers/${enc(id)}/root-password`, { body: { password: o.password ?? "", port: o.port ?? 22 } });
  }

  /** Monthly servers only. */
  setAutoRenew(id: string, enabled: boolean): Promise<Server> {
    return this.t.request("POST", `/api/v1/servers/${enc(id)}/auto-renew`, { body: { enabled } });
  }

  /** Destroy the server. Billing stops immediately. */
  async delete(id: string): Promise<void> {
    await this.t.request("DELETE", `/api/v1/servers/${enc(id)}`);
  }

  /** Poll until the server has the wanted status (default running). */
  async wait(id: string, o: WaitOptions = {}): Promise<Server> {
    const status = o.status ?? "running";
    const timeout = o.timeout ?? 900_000;
    const interval = o.interval ?? 5000;
    const deadline = Date.now() + timeout;
    for (;;) {
      const s = await this.get(id);
      if (s.status === status) return s;
      if (Date.now() >= deadline) {
        throw new WaitTimeoutError(`server ${id} is still '${s.status}' after ${Math.round(timeout / 1000)}s`);
      }
      await this.t.sleep(interval);
    }
  }

  private action(id: string, a: string): Promise<Server> {
    return this.t.request("POST", `/api/v1/servers/${enc(id)}/${a}`);
  }
}

export class Backups {
  constructor(private readonly t: Transport) {}

  async list(): Promise<Backup[]> {
    return (await this.t.request<{ backups: Backup[] }>("GET", "/api/v1/backups")).backups ?? [];
  }

  /** Start a snapshot (pending, then available). Kept for 7 days. */
  create(serverId: string, label = ""): Promise<Backup> {
    return this.t.request("POST", "/api/v1/backups", { body: { server_id: serverId, label } });
  }

  /** Create a NEW server (new IP) from the snapshot. */
  restore(id: string): Promise<Server> {
    return this.t.request("POST", `/api/v1/backups/${enc(id)}/restore`);
  }

  async delete(id: string): Promise<void> {
    await this.t.request("DELETE", `/api/v1/backups/${enc(id)}`);
  }
}

export class BillingAPI {
  constructor(private readonly t: Transport) {}

  /** Balance in US dollars and the last 20 transactions. */
  get(): Promise<Billing> {
    return this.t.request("GET", "/api/v1/billing");
  }

  async balance(): Promise<number> {
    return Number((await this.get()).balance ?? 0);
  }

  /** Coins you can top up with. Pass a coin id to get its exact minimum. */
  currencies(currency?: string): Promise<Currencies> {
    return this.t.request("GET", "/api/v1/billing/currencies", { query: { currency } });
  }

  /** Create a top-up: the address and exact amount of the coin to send. */
  async deposit(amountUsd: number, currency: string): Promise<Deposit> {
    return (await this.t.request<{ deposit: Deposit }>("POST", "/api/v1/billing/deposit", { body: { amount_usd: amountUsd, currency } })).deposit;
  }

  async deposits(): Promise<Deposit[]> {
    return (await this.t.request<{ deposits: Deposit[] }>("GET", "/api/v1/billing/deposits")).deposits ?? [];
  }

  async depositStatus(id: string): Promise<Deposit> {
    return (await this.t.request<{ deposit: Deposit }>("GET", `/api/v1/billing/deposits/${enc(id)}`)).deposit;
  }
}

export class Support {
  constructor(private readonly t: Transport) {}

  async messages(): Promise<Array<Record<string, unknown>>> {
    return (await this.t.request<{ messages: Array<Record<string, unknown>> }>("GET", "/api/v1/support")).messages ?? [];
  }

  /** Write to support; returns the last messages of the chat. */
  async send(message: string): Promise<Array<Record<string, unknown>>> {
    return (await this.t.request<{ messages: Array<Record<string, unknown>> }>("POST", "/api/v1/support", { body: { message } })).messages ?? [];
  }
}

// ── client ──────────────────────────────────────────────────────────────────

export class Neckrez {
  readonly servers: Servers;
  readonly backups: Backups;
  readonly billing: BillingAPI;
  readonly support: Support;
  private readonly t: Transport;
  private catalogPromise?: Promise<Catalog>;

  constructor(options: NeckrezOptions = {}) {
    this.t = new Transport(options);
    this.servers = new Servers(this.t, this);
    this.backups = new Backups(this.t);
    this.billing = new BillingAPI(this.t);
    this.support = new Support(this.t);
  }

  /** The live catalogue (plans, locations, OS images, apps). Cached; no key needed. */
  catalog(refresh = false): Promise<Catalog> {
    if (!this.catalogPromise || refresh) {
      this.catalogPromise = this.t.request<Catalog>("GET", "/api/meta", { auth: false });
      this.catalogPromise.catch(() => (this.catalogPromise = undefined));
    }
    return this.catalogPromise;
  }

  /** Plans with live prices, cheapest first. */
  async plans(f: PlanFilter = {}): Promise<Plan[]> {
    const plans = (await this.catalog()).plans.filter(
      (p) =>
        (!f.product || (p.product ?? "vps") === f.product) &&
        (!f.provider || p.provider === f.provider) &&
        (!f.location || (p.locations ?? []).includes(f.location)) &&
        (f.maxPrice === undefined || Number(p.price_month) <= f.maxPrice) &&
        (f.available === undefined || Boolean(p.available) === f.available),
    );
    return plans.sort((a, b) => Number(a.price_month) - Number(b.price_month));
  }

  async locations(provider?: Provider): Promise<Location[]> {
    return (await this.catalog()).locations.filter((l) => !provider || l.provider === provider);
  }

  async osImages(provider?: Provider): Promise<OSImage[]> {
    return (await this.catalog()).os_images.filter((o) => !provider || o.provider === provider);
  }

  /** Clouds that take orders now (needs a key). */
  async providers(): Promise<Array<{ id: string; name: string; available: boolean; locations: number }>> {
    return (await this.t.request<{ providers: Array<{ id: string; name: string; available: boolean; locations: number }> }>("GET", "/api/v1/providers")).providers ?? [];
  }
}

export default Neckrez;
