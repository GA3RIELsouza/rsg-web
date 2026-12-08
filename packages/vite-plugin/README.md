# @rsg-web/vite-plugin

Vite plugin for compiling **RSG 2.0 SolidJS TypeScript applications** (`@roku-sdk/*` `2.20.0`) for local browser preview with `@rsg-web/core`.

## Features

- Compiles `.tsx`/`.jsx` using `babel-preset-solid` in universal mode (`{ generate: "universal", moduleName: "@roku-sdk/solid" }`).
- Transforms raw `.tsx` inside `@roku-sdk/*` packages and excludes them from Vite `optimizeDeps`.
- Deduplicates stateful singletons (`solid-js`, `@roku-sdk/solid`, `@roku-sdk/common`, `@roku-sdk/interfaces`).
- Keeps `import "@rsg-web/core/shims"` ahead of Babel-injected `@roku-sdk/solid` imports in `.tsx` entry files.
- Stubs `.xml` and `.brs` imports, resolves `pkg:/` asset paths, wraps bare PNG/JPEG/WebP imports into `{ uri, dimensions }`, and defines `__DEV__`, `__SIGNAL__`, `__BASE_LOG_LEVEL__`, and `__CURRENT_LOG_LEVEL__`.
- Optional dev-server-only CORS proxy middleware (`corsProxy`) with `@rsg-web/vite-plugin/client` fetch helpers.
- Optional localhost-only ECP-compatible HTTP control bridge (`ecp`) with `@rsg-web/vite-plugin/client` `attachEcpBridge` browser relay and strict `:8060` wire-format parity (`POST /keypress/:key`, `POST /keydown/:key`, `POST /keyup/:key`, `POST /launch/dev`, `POST /input`, `GET /query/device-info`, `GET /query/apps`, `GET /query/active-app`, `GET /query/icon/dev`, `GET /query/app-ui`, `GET /query/sgnodes/{all,roots,nodes}`, `GET /query/media-player`, `GET /query/chanperf`, `GET /query/r2d2-bitmaps`, `GET /query/tv-channels`, `GET /query/tv-active-channel`, `GET /query/fwbeacons`, `GET /query/graphics-frame-rate`, `GET /query/registry/dev`, `404` empty body on unknown `/query/*` routes), plus hardware-compatible screenshot capture (`POST /plugin_inspect` + `GET /pkgs/dev.jpg`, `/__rsg_ecp/screenshot`) and opt-in `devExtensions: true` (`/query/scenegraph`, `/query/screenshot`, `POST /screenshot`, `Accept: application/json`).
- Zero-config local preview CLI (`rsg-web preview [entry]`) for spinning up an RSG 2.0 preview without writing a Vite config.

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
pnpm exec rsg-web preview [entry] [--port 5173] [--host localhost] [--pkg-root public] [--ecp] [--cors-proxy] [--open]
```

Auto-discovers `src/index.tsx`, `src/App.tsx`, or `src/main.tsx` (and `public/` for `pkg:/` assets), mounts the component with `@rsg-web/core` (`hud: true`), and wires the keyboard focus bridge automatically.

## License

MIT
