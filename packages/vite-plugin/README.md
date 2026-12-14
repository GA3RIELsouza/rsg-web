# @rsg-web/vite-plugin

Vite plugin for compiling **RSG 2.0 SolidJS TypeScript applications** (`@roku-sdk/*` `2.20.0`) for local browser preview with `@rsg-web/core`.

## Features

- Compiles `.tsx`/`.jsx` using `babel-preset-solid` in universal mode (`{ generate: "universal", moduleName: "@roku-sdk/solid" }`).
- Transforms raw `.tsx` inside `@roku-sdk/*` packages and excludes them from Vite `optimizeDeps`.
- Deduplicates stateful singletons (`solid-js`, `@roku-sdk/solid`, `@roku-sdk/common`, `@roku-sdk/interfaces`, `@rsg-web/core`).
- Keeps `import "@rsg-web/core/shims"` ahead of Babel-injected `@roku-sdk/solid` imports in `.tsx` entry files.
- Stubs `.xml` and `.brs` imports, loads `.keyboard.json` (KDF) modules, resolves `pkg:/` asset paths, wraps bare PNG/JPEG/WebP imports into `{ uri, dimensions }`, and defines `__DEV__`, `__SIGNAL__`, `__BASE_LOG_LEVEL__`, and `__CURRENT_LOG_LEVEL__`.
- Auto-discovers RSG `manifest` files (`title`, `subtitle`, `major_version`/`minor_version`/`build_version`, `ui_resolutions`, `mm_icon_focus_hd`/`fhd`, custom keys), exposing `virtual:rsg-web/manifest` (with strict TypeScript declarations at `@rsg-web/vite-plugin/env`) and automatically serving local app icons on `GET /query/icon/dev`.
- Optional dev-server-only CORS proxy middleware (`corsProxy`) with `@rsg-web/vite-plugin/client` fetch helpers.
- Optional localhost-only ECP-compatible HTTP control bridge (`ecp`, with optional dedicated `127.0.0.1`-only `port: 8060`, opt-in live `GET /query/registry/dev` via `liveRegistry: true`, live `GET /query/fwbeacons` matching Roku OS 16.0.4 multi-line XML, structured dev-console streaming via `/__rsg_ecp/console` and optional `127.0.0.1`-only `:8085`-compatible TCP `consolePort`, and opt-in local mock package-reload hook at `POST /plugin_install` & `POST /__rsg_ecp/reload`).
- Zero-config local preview CLI (`rsg-web preview [entry]`) with `--strict-fetch`, `--ecp-live-registry`, `--ecp-plugin-install`, `--ecp-console-port`, repeatable `--css <path>` custom stylesheet injection, automatic `manifest` wiring, `tsconfig.json` `paths`/`baseUrl` alias resolution, deep-link/input plumbing, and stateful `import.meta.hot` HMR remounting.
- Consumer scaffolding CLI (`rsg-web init [--playwright] [--dry-run] [--force]`) generating `vite.config.ts`, `vitest.config.ts`, `preview.html`, `src/preview.tsx`, `src/rsg-web-env.d.ts`, and optional Playwright 1920×1080 visual regression config/spec without overwriting existing files unless `--force` is passed.
- Headless Native Hermes PC/CI runner & `hermesc` bytecode check (`@rsg-web/vite-plugin/hermes`, `rsgWebPlugin({ hermesCheck })`, `rsg-web hermes check`, `rsg-web hermes run`): invokes consumer/open-source `hermesc` and `hermes` CLI binaries to verify `.hbc` bytecode compilation and boot RSG 2.0 apps under strict Roku OS 16.0.4 global boundaries in CI.
- First-class **Vitest Browser Mode** preset (`createRsgVitestBrowserConfig`, also exported from `@rsg-web/vite-plugin/vitest`) for running RSG component/layout suites in real Chromium at 1920×1080 (`1080p`) or 1280×720 (`720p`) with `data-rsg-id` locators, true Canvas font metrics, real `getBoundingClientRect` / `BoundingTracker` geometry, and real `<Poster>` bitmap decoding.

## Usage

```ts
import { rsgWebPlugin } from "@rsg-web/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    rsgWebPlugin({
      // Optional dev-server CORS proxy for remote API/media previews:
      // corsProxy: { allowedHosts: ["api.example.com"] },
      // Optional localhost-only ECP HTTP control bridge (dev server only):
      // ecp: true,
    }),
  ],
});
```

### TypeScript Types for `virtual:rsg-web/manifest`

To type `import { appInfo, manifest, parsed } from "virtual:rsg-web/manifest"` in strict TypeScript projects, add the ambient reference to `src/env.d.ts`:

```ts
/// <reference types="@rsg-web/vite-plugin/env" />
```

Or include `"@rsg-web/vite-plugin/env"` in `compilerOptions.types` inside `tsconfig.json`.

### Browser ECP Relay

When `ecp: true` is enabled, connect your preview entry to the dev server relay:

```ts
import { attachEcpBridge } from "@rsg-web/vite-plugin/client";

attachEcpBridge({
  host: mounted.host,
  stage: mounted.stage,
  focusBridge: bridge,
  svgScreenshotFallback: true,
  onLaunch: (params) => {
    console.log("Deep-link launch params:", params);
  },
  onInput: (params) => {
    console.log("Deep-link input params:", params);
  },
});
```

By default, `ecp: true` runs in **strict ECP `:8060` parity mode**:
- XML queries unconditionally return `Content-Type: text/xml; charset="utf-8"` with `Cache-Control: no-cache` (ignoring `Accept: application/json`), while `?format=json` remains available for local tooling.
- Unknown `/query/*` routes, wrong HTTP methods, and `/query/screenshot` / `/screenshot` return `404` with an empty body (matching hardware `:8060` without falling through to Vite's SPA `index.html`).
- Hardware-compatible dev screenshot capture is available via `POST /plugin_inspect` followed by `GET /pkgs/dev.jpg` (or `GET /pkgs/dev.png`), as well as `GET /__rsg_ecp/screenshot?format=png|jpeg|svg`.
- Pass `ecp: { devExtensions: true }` to additionally enable `/query/scenegraph`, `/query/screenshot`, `POST /screenshot`, and `Accept: application/json` negotiation.

### Zero-Config Preview CLI

```bash
pnpm exec rsg-web preview [entry] \
  [--port 5173] [--host localhost] [--pkg-root public] \
  [--resolution 720p|1080p] [--title "My App"] \
  [--css src/fonts.css] [--strict-fetch] \
  [--ecp] [--ecp-port 8060] [--ecp-live-registry] [--ecp-plugin-install] [--ecp-console-port 8085] \
  [--cors-proxy] [--open]
```

Auto-discovers `src/index.tsx`, `src/App.tsx`, or `src/main.tsx` (supporting `default`, `App`, and `@roku-sdk/rsg-ts` `defineAnchorNode(...)` tuple exports), `public/` or `pkg/` for `pkg:/` assets, `manifest` metadata (`AppInfo`, `ui_resolutions`, and `/query/icon/dev`), and `tsconfig.json` `paths`/`baseUrl` aliases, then mounts the component with `@rsg-web/core` (`hud: true`, Error Overlay, stateful HMR remounting, keyboard focus bridge, and deep-link/input params). Pass repeatable `--css <path>` flags to inject custom `@font-face` or global stylesheets directly through Vite's CSS/HMR pipeline.

### Headless Native Hermes CLI (`rsg-web hermes`)

```bash
# Verify bundle compiles cleanly to Hermes bytecode (.hbc) via open-source hermesc:
pnpm exec rsg-web hermes check src/App.tsx --optimize

# Boot RSG 2.0 app/script inside native desktop `hermes` enforcing Roku OS 16.0.4 global boundaries:
pnpm exec rsg-web hermes run src/App.tsx --bytecode --json
```

### Consumer Scaffolding CLI (`rsg-web init`)

Graduate from zero-config `rsg-web preview` to a full custom Vite + Vitest (+ optional Playwright) workflow in one command:

```bash
pnpm exec rsg-web init [--entry src/App.tsx] [--pkg-root public] [--playwright] [--dry-run] [--force]
```

- Scaffolds `vite.config.ts` (with `loadTsconfigAliases` and `previewHtml: "preview.html"` fallback on `/` when no `index.html` exists), `vitest.config.ts` (with `loadTsconfigAliases`), `preview.html`, `src/preview.tsx`, and `src/rsg-web-env.d.ts` (plus `playwright.config.ts` and `tests/visual/stage.spec.ts` when `--playwright` is passed).
- Non-destructive by default: existing files are skipped with a summary notice unless `--force` is specified; use `--dry-run` to preview planned actions without writing files.

## License

MIT
