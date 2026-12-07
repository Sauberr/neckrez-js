// Clean dist/, compile ESM and CommonJS, mark the CommonJS folder.
import { rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

rmSync(new URL("../dist", import.meta.url), { recursive: true, force: true });
const tsc = new URL("../node_modules/typescript/bin/tsc", import.meta.url).pathname;
execFileSync(process.execPath, [tsc, "-p", "tsconfig.json"], { stdio: "inherit" });
execFileSync(process.execPath, [tsc, "-p", "tsconfig.cjs.json"], { stdio: "inherit" });
writeFileSync(new URL("../dist/cjs/package.json", import.meta.url), JSON.stringify({ type: "commonjs" }) + "\n");
