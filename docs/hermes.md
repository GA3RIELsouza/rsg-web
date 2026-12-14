# Headless Native Hermes PC/CI Compatibility Runner

`rsg-web` keeps **Vite + V8/Chromium** for fast interactive browser preview, HMR, Dev HUD debugging, and Playwright visual snapshots, while offering an optional **headless native Hermes PC/CI runner** (`@rsg-web/core/hermes` + `@rsg-web/vite-plugin/hermes`) to catch Hermes bytecode, JS-engine, and global-boundary regressions in CI without a real TV.

> **Clean-Room & Binary Policy:** `rsg-web` never bundles or vendors proprietary Roku OS binaries or firmware. The Hermes runner invokes consumer-provided or open-source `hermesc` / `hermes` CLI binaries (e.g. MIT-licensed `hermes-compiler` from npm, `esvu`/`jsvu`, or a locally built `facebook/hermes` binary).

---

## 1. Roku OS 16.0.4 Hardware Baseline (`ROKU_OS_16_HERMES_PROFILE`)

The headless Hermes host enforces exact runtime constraints captured via clean-room hardware probe on **Roku OS 16.0.4** (Hermes OSS `0.12.0`, HBC bytecode version `96`, Hades incremental GC):

- **Present firmware globals (87 keys):** Standard ES builtins, `HermesInternal` (14 keys), `globalThis.roku` (25 keys), `Process`, `console`, `performance`, `setTimeout`/`clearTimeout`/`setInterval`/`clearInterval`, `queueMicrotask`, `atob`/`btoa`, `TextEncoder`, `fetch`, and `*HostFunc` (`HeadersHostFunc`, `RequestHostFunc`, `ResponseHostFunc`, `HttpsAgentHostFunc`, `AbortControllerHostFunc`, `AbortSignalHostFunc`).
- **Explicitly absent (`undefined`) on Roku OS 16.0.4 (masked in strict mode):**
  - Browser DOM/BOM: `window`, `document`, `self`, `navigator`, `location`, `localStorage`, `sessionStorage`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `requestAnimationFrame`, `cancelAnimationFrame`
  - Web APIs absent on TV: `URL`, `URLSearchParams`, `TextDecoder`, `Blob`, `File`, `FormData`, `ReadableStream`, `WritableStream`, `TransformStream`, `Intl`, `crypto` (use `roku.crypto`), `structuredClone`
  - Node APIs absent on TV: `process` (firmware uses capitalized `Process`), `Buffer`, `setImmediate`, `clearImmediate`
  - ES2023+ / V8-only APIs absent on Hermes 0.12.0: `FinalizationRegistry`, `SharedArrayBuffer`, `Atomics`, `WebAssembly`, `Array.prototype.toSorted`, `Object.groupBy`, `Promise.withResolvers`, `Error.prepareStackTrace`

---

## 2. `hermesc` Bytecode Compilation Check

Install the open-source MIT-licensed `hermes-compiler` package (or point to an existing `hermesc` binary via `RSG_WEB_HERMESC` / `--hermesc`):

```bash
pnpm add -D hermes-compiler
```

### CLI Usage (`rsg-web hermes check`)

```bash
# Bundle an RSG 2.0 entry via Vite universal SolidJS and compile to Hermes bytecode (.hbc):
pnpm exec rsg-web hermes check src/App.tsx --optimize

# Check an already-built JS bundle and emit structured JSON for CI:
pnpm exec rsg-web hermes check dist/index.js --json

# Explicit binary path or custom output .hbc path:
pnpm exec rsg-web hermes check src/App.tsx --hermesc /path/to/hermesc --out dist/app.hbc
```

`checkHermesBytecode()` validates the `.hbc` 8-byte magic header, reads the emitted HBC bytecode version, compares it against Roku OS 16.0.4's target HBC version (`96`), and reports syntax/transform diagnostics with exit code `0` (pass) or `1` (fail).

### Opt-In Vite Build Hook (`hermesCheck`)

Verify every production chunk compiles to Hermes bytecode during `vite build`:

```ts
import { rsgWebPlugin } from "@rsg-web/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    rsgWebPlugin({
      hermesCheck: {
        optimize: true,
        // Set true in CI to fail if hermesc is not installed (defaults to false with a warning):
        failOnMissingBinary: Boolean(process.env.CI),
      },
    }),
  ],
});
```

---

## 3. Headless Native `hermes` Smoke & Integration Runner

Install a native desktop `hermes` JavaScript engine binary (via `esvu`/`jsvu` or built from `facebook/hermes`) and expose it on `PATH`, via `RSG_WEB_HERMES`, or via `--hermes <path>`. Binary discovery validates `--version` output so unrelated CLIs named `hermes` are safely skipped.

### CLI Usage (`rsg-web hermes run`)

```bash
# Bundle an RSG 2.0 SolidJS app, mount it on the headless TreeManipulationApi host inside native Hermes:
pnpm exec rsg-web hermes run src/App.tsx

# Also compile to .hbc first and execute the compiled bytecode inside native Hermes:
pnpm exec rsg-web hermes run src/App.tsx --bytecode --json
```

### Writing a Headless Hermes Smoke/Integration Script

```ts
// test/hermes-smoke.ts
export function run() {
  const host = (globalThis as any).__rsgHermesHost;

  host.runTest("enforces Roku OS 16.0.4 global boundary", () => {
    host.assert(typeof (globalThis as any).URL === "undefined", "URL must not exist on TV");
    host.assert(typeof (globalThis as any).Intl === "undefined", "Intl must not exist on TV");
    host.assert(typeof (globalThis as any).TextDecoder === "undefined", "TextDecoder must not exist");
  });

  host.runTest("exercises Registry and SignalBeacon", () => {
    const reg = globalThis.roku.getRuntimeSingletonSync("Registry") as any;
    reg.create("Smoke").write("ok", "1");
    host.assert(reg.get("Smoke").read("ok") === "1", "Registry round-trip failed");
    (globalThis.roku.getRuntimeSingletonSync("SignalBeacon") as any).signal("AppLaunchComplete");
  });
}
```

Run it in CI alongside Vitest:

```bash
pnpm exec rsg-web hermes run test/hermes-smoke.ts --mode script --json
```

### Programmatic API

```ts
import { checkHermesBytecode, runHermesSmoke } from "@rsg-web/vite-plugin/hermes";

const bytecode = await checkHermesBytecode({ entry: "src/App.tsx", optimize: true });
const smoke = await runHermesSmoke({
  entry: "src/App.tsx",
  compileBytecode: true,
  host: {
    strictGlobals: true,
    manifest: { title: "My App" },
    mockFetchResponses: {
      "https://api.example.com/health": { status: 200, body: '{"ok":true}' },
    },
  },
});
```
