# neckrez

[![tests](https://github.com/Sauberr/neckrez-js/actions/workflows/test.yml/badge.svg)](https://github.com/Sauberr/neckrez-js/actions/workflows/test.yml)
[![npm](https://img.shields.io/npm/v/neckrez)](https://www.npmjs.com/package/neckrez)

JavaScript and TypeScript client for the [Neckrez API](https://neckrez.tech/docs/api). Rent VPS, dedicated CPU, NVIDIA GPU and bare metal servers paid in crypto, and manage them from code.

- No dependencies. Uses the global `fetch`, so it runs on Node 18+, Bun, Deno and Cloudflare Workers.
- Written in TypeScript, types included. Works with both ESM `import` and CommonJS `require`.
- Retries 429 and 5xx with backoff. Each HTTP error has its own error class.

## Install

```bash
npm install neckrez
```

## Quick start

Create an API key at [neckrez.tech/dashboard/api-keys](https://neckrez.tech/dashboard/api-keys) and put it in `NECKREZ_API_KEY`.

```ts
import { Neckrez } from "neckrez";
import { readFileSync } from "node:fs";

const client = new Neckrez(); // reads NECKREZ_API_KEY

// The catalogue needs no key
const plans = await client.plans({ product: "vps", location: "AMS", maxPrice: 20 });
console.log(plans.slice(0, 5).map((p) => `${p.id} ${p.provider} $${p.price_month}`));

const server = await client.servers.create({
  name: "web-1",
  plan: "ion",
  location: "AMS",
  os: "ubuntu",
  osVersion: "24.04",
  sshKey: readFileSync(`${process.env.HOME}/.ssh/id_ed25519.pub`, "utf8"),
  wait: true, // resolves once the server is running
});
console.log(server.ip);

await client.servers.delete(server.id); // billing stops
```

CommonJS:

```js
const { Neckrez } = require("neckrez");
```

## What it covers

| Area | Methods |
|---|---|
| Catalogue (no key) | `catalog()`, `plans({ product, provider, location, maxPrice, available })`, `locations()`, `osImages()` |
| Servers | `servers.list()`, `get(id)`, `find(name)`, `create({...})`, `createMany(count, {...})`, `rename(id, name)`, `start`, `stop`, `reboot`, `swapIp`, `resetPassword(id, { password, port })`, `setAutoRenew(id, enabled)`, `delete(id)`, `wait(id, { status, timeout, interval })` |
| Backups | `backups.list()`, `create(serverId, label)`, `restore(id)`, `delete(id)` |
| Billing | `billing.get()`, `balance()`, `currencies(coin?)`, `deposit(amountUsd, coin)`, `deposits()`, `depositStatus(id)` |
| Support | `support.messages()`, `support.send(text)` |
| Providers | `providers()` |

Responses have the same fields as the [REST API](https://neckrez.tech/docs/api).

## Top up with crypto

```ts
const { currencies } = await client.billing.currencies(); // ids such as "btc", "usdtbsc", "xmr"
const d = await client.billing.deposit(20, "usdtbsc");
console.log(`send ${d.pay_amount} ${d.coin} to ${d.address}`);
console.log((await client.billing.depositStatus(d.id)).status); // "completed" once confirmed
```

The key needs the `billing` permission to create top-ups.

## Errors

```ts
import { InsufficientFundsError, PermissionDeniedError, NeckrezError } from "neckrez";

try {
  await client.servers.create({ name: "gpu-1", plan: "vcg-a16-6c-60g-16vram", location: "FRA" });
} catch (e) {
  if (e instanceof InsufficientFundsError) console.log("top up first");
  else if (e instanceof PermissionDeniedError) console.log("the key needs:", e.requiredScope);
  else if (e instanceof NeckrezError) console.log(e.status, e.message);
  else throw e;
}
```

| Class | When |
|---|---|
| `BadRequestError` | 400, for example an unknown plan or location |
| `AuthenticationError` | 401, the key is missing, wrong, expired or revoked |
| `InsufficientFundsError` | 402, the balance does not cover the first hour |
| `PermissionDeniedError` | 403, the key lacks a permission (`requiredScope`) or the server limit is reached |
| `NotFoundError` | 404 |
| `RateLimitError` | 429 after retries (60 requests per minute per key) |
| `APIError` | any other status |
| `APIConnectionError` | the API could not be reached |
| `WaitTimeoutError` | `servers.wait()` gave up |

All of them extend `NeckrezError`.

## Options

```ts
new Neckrez({
  apiKey: "nek_...",                // default: NECKREZ_API_KEY
  baseUrl: "https://neckrez.tech",  // default: NECKREZ_API_URL or https://neckrez.tech
  timeout: 60_000,                  // ms per request
  maxRetries: 3,                    // for 429, 502, 503, 504
  fetch: customFetch,               // optional
});
```

Keep the API key on a server. Code that runs in a browser exposes it to anyone who opens the page.

## Related

- [neckrez on PyPI](https://pypi.org/project/neckrez/): Python client
- [neckrez-cli](https://github.com/Sauberr/neckrez-cli): the same API from the terminal
- [GitHub Action](https://github.com/Sauberr/neckrez-action): a server for the length of a CI job
- [Terraform / OpenTofu provider](https://search.opentofu.org/provider/sauberr/neckrez/latest)
- [MCP server](https://neckrez.tech/docs/mcp) for AI assistants
- All tools: [neckrez.tech/docs/sdk](https://neckrez.tech/docs/sdk)

## License

MIT
