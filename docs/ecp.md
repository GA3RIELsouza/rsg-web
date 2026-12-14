# Localhost ECP Control Bridge & Automation

`@rsg-web/vite-plugin` includes an **opt-in, strictly localhost-only** ECP-compatible HTTP control bridge so existing `curl` commands, automation harnesses, deep-link scripts, and screenshot tools can drive your local `rsg-web` browser preview tab.

> **Clean-Room Disclaimer:** This bridge is a clean-room protocol adapter for local UI development and testing. All device metadata responses (`<device-info>`, `<active-app>`, `<app-ui>`) use neutral `rsg-web` identifiers (never proprietary hardware identifiers, serial numbers, MAC addresses, or OS binaries). It is a local preview harness, not a device or OS emulator.

---

## 1. Enabling the Bridge & Security Model

The ECP bridge is **disabled by default** (`ecp: false`).

### Option A — Zero-Config CLI

```bash
# Mount ECP routes on the Vite dev server (http://127.0.0.1:5173):
pnpm exec rsg-web preview --ecp

# Or expose the exact same bridge on a dedicated 127.0.0.1-only port (e.g. 8060):
pnpm exec rsg-web preview --ecp-port 8060
```

### Option B — Custom `vite.config.ts` + Browser Relay

Enable `ecp` in `vite.config.ts`:

```ts
import { rsgWebPlugin } from "@rsg-web/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    rsgWebPlugin({
      ecp: {
        // Optional dedicated strictly 127.0.0.1-only HTTP server alongside Vite:
        port: 8060,
        // Keep strict ECP :8060 parity by default (false); set true to also enable
        // /query/scenegraph, /query/screenshot, POST /screenshot, and Accept: application/json.
        devExtensions: false,
        // Enable POST /plugin_inspect + GET /pkgs/dev.jpg|png (default: true).
        pluginInspect: true,
        // Opt-in E2E automation extensions (see Section 5):
        // liveRegistry: true,
        // pluginInstall: true,
        // consolePort: 8085,
      },
    }),
  ],
});
```

Then connect the browser preview tab using `attachEcpBridge()` from `@rsg-web/vite-plugin/client`:

```ts
import { dispatchRuntimeInput, dispatchRuntimeLaunchParams } from "@rsg-web/core";
import { attachEcpBridge } from "@rsg-web/vite-plugin/client";

const ecpBridge = attachEcpBridge({
  host: mounted.host,
  stage: mounted.stage,
  focusBridge: bridge,
  svgScreenshotFallback: true,
  onLaunch: (params, appId) => {
    dispatchRuntimeLaunchParams(params);
    console.log("ECP launch:", appId, params);
  },
  onInput: (params) => {
    dispatchRuntimeInput(params);
    console.log("ECP input:", params);
  },
});
```

### Loopback-Only Security Model

- Every ECP route validates `req.socket.remoteAddress` (and any `X-Forwarded-For` hops) against loopback addresses (`127.0.0.1/8`, `::1`, `localhost`). Non-loopback requests are rejected with **`403 Forbidden`**.
- When `ecp: { port: 8060 }` or `--ecp-port 8060` is configured, the dedicated Node HTTP server binds strictly to **`127.0.0.1`** so the control bridge is never exposed to the LAN even if Vite runs with `--host 0.0.0.0`.
- If no preview browser tab is currently connected to the SSE relay (`/__rsg_ecp/events`), commands return **`503 Service Unavailable`**; if the tab does not reply within `requestTimeoutMs` (default `5000` ms), requests return **`504 Gateway Timeout`**.

---

## 2. Supported Endpoints & Wire Conventions

By default (`devExtensions: false`), the bridge operates in **strict ECP `:8060` wire-format parity mode**:

- XML queries always return **`Content-Type: text/xml; charset="utf-8"`** and **`Cache-Control: no-cache`** with `<?xml version="1.0" encoding="UTF-8" ?>` (ignoring `Accept: application/json`). Append `?format=json` on any query route when you want JSON output for local scripts.
- `POST` action routes return **`200`** with an **empty body** (unless `?format=json` is passed).
- Unknown `/query/*` paths and wrong HTTP methods return **`404`** with an **empty body** instead of falling through to Vite's SPA `index.html`.
- Invalid key names on `/keypress/:key`, `/keydown/:key`, or `/keyup/:key` return **`400`** with an **empty body**.

### Input & Lifecycle Endpoints

| Method & Route | Status | Description |
| --- | --- | --- |
| `POST /keypress/:key` | `200` (empty) | Dispatches press (`true`) followed by release (`false`) through `focusBridge` (supports standard keys like `Up`, `Down`, `Left`, `Right`, `Select`, `Back`, `Home`, `Info`, `Play`, `Rev`, `Fwd`, `InstantReplay`, `Lit_<char>`) |
| `POST /keydown/:key` | `200` (empty) | Dispatches key-down (`press: true`) |
| `POST /keyup/:key` | `200` (empty) | Dispatches key-up (`press: false`) |
| `POST /launch/dev?<params>` | `200` (empty) | Delivers deep-link query params to `onLaunch` (returns `404` for unknown app IDs) |
| `POST /input?<params>` | `200` (empty) | Delivers live input query params to `onInput` without relaunching the app |

### Query & Inspection Endpoints

| Method & Route | Status | Response Format & Notes |
| --- | --- | --- |
| `GET /query/device-info` | `200` | Clean-room `<device-info>` XML with neutral `rsg-web` device/display/capability fields (`<ui-resolution>`, `<screen-size>`, `<is-tv>`, `<software-version>`, `<locale>`, `<uptime>`, etc.) |
| `GET /query/apps` | `200` | `<apps>` XML listing the active `dev` preview app |
| `GET /query/active-app` | `200` | `<active-app><app id="dev" type="appl" version="..." ui-location="dev">...</app></active-app>` |
| `GET /query/icon/:appId` | `200` / `404` | Returns `mm_icon_focus_fhd` / `mm_icon_focus_hd` from your `manifest` (or a clean-room fallback PNG) for `dev`; `404` for unknown IDs |
| `GET /query/app-ui` | `200` | `<app-ui>` XML serialized from the live `DomTreeHost` tree with PascalCase SceneGraph node names (`Rectangle`, `Label`, `Poster`, `LayoutGroup`, `MaskGroup`, `Video`, `RenderableNode`), brace `bounds="{x, y, w, h}"` & `translation="{x, y}"`, `focused`, `focusable`, `color`, `uri`, `text`, `loadStatus`, and per-tag sibling `index` |
| `GET /query/sgnodes/all` | `200` | `<sgnodes>` XML with `<All_Nodes>` full tree (`_sn`, `_psn`, `osref`, `bscref`) |
| `GET /query/sgnodes/roots` | `200` | `<sgnodes>` XML with `<Root_Nodes>` |
| `GET /query/sgnodes/nodes?node-id=<id>` | `200` / `202` | `<sgnodes>` XML matching `id`; returns `202` with `<status>FAILED</status>` when `node-id` is omitted |
| `GET /query/media-player` | `200` | `<player state="..." error="...">` XML wired to live `<Video>` / `<Audio>` runtime fields (`position`, `duration`, `is_live`) |
| `GET /query/chanperf` | `200` | `<chanperf>` XML with Node process memory/CPU telemetry |
| `GET /query/r2d2-bitmaps` | `200` | `<r2d2-bitmaps>` XML summarizing loaded `<Poster>` bitmaps from `HostNode.runtimeFields` |
| `GET /query/tv-channels` | `200` | `<tv-channels />` XML |
| `GET /query/tv-active-channel` | `200` | `<tv-channel><channel /></tv-channel>` XML |
| `GET /query/fwbeacons` | `200` | `<fwbeacons>` XML wired to recorded `SignalBeacon` calls (enable via `POST /fwbeacons/track`, disable via `POST /fwbeacons/untrack`; multi-line `<timestamp>` matching Roku OS 16.0.4) |
| `GET /query/graphics-frame-rate` | `200` | `<graphics-frame-rate>` XML (`60.000000`) |
| `GET /query/registry/:appId` | `202` / `200` | Defaults to `202` `<plugin-registry><status>FAILED</status><error>Device not keyed</error></plugin-registry>`; pass `ecp: { liveRegistry: true }` (or `--ecp-live-registry`) for live `200 OK` `<plugin-registry>` XML backed by the shim `Registry` |
| `GET /query/*` (unknown) | `404` (empty) | Explicitly intercepted so unknown queries never return Vite's `index.html` |

---

## 3. Deep-Linking & Live `Input` Plumbing

`rsg-web preview` wires deep links and runtime `Input` events end-to-end:

1. **Initial URL query string:** Opening `http://localhost:5173/?contentId=ep-42&mediaType=episode` populates initial `launchParams` (passed as a root prop and to `LaunchConfig`).
2. **ECP `POST /launch/dev`:**

   ```bash
   curl -X POST "http://127.0.0.1:8060/launch/dev?contentId=ep-42&mediaType=episode"
   ```

   Updates `launchParams`, calls `dispatchRuntimeLaunchParams(params)` (notifying `LaunchConfig` observers), updates `window.location.search` via `history.replaceState`, and dispatches a `rsg:ecp-launch` window `CustomEvent`.

3. **ECP `POST /input`:**

   ```bash
   curl -X POST "http://127.0.0.1:8060/input?contentId=ep-99&mediaType=live"
   ```

   Updates `inputParams` and calls `dispatchRuntimeInput(params)` (notifying `Input` runtime singleton listeners) without remounting the app.

### Example `curl` Session

```bash
# Move focus right and press Select
curl -X POST http://127.0.0.1:8060/keypress/Right
curl -X POST http://127.0.0.1:8060/keypress/Select

# Inspect device info and live SceneGraph UI XML
curl http://127.0.0.1:8060/query/device-info
curl http://127.0.0.1:8060/query/app-ui
curl http://127.0.0.1:8060/query/media-player

# Request JSON explicitly for local scripts
curl "http://127.0.0.1:8060/query/app-ui?format=json"
```

---

## 4. Screenshot Capture Workflows

`rsg-web` supports three localhost screenshot workflows backed by Canvas JPEG/PNG rasterization (with an optional clean-room SVG fallback via `svgScreenshotFallback: true` or a custom `captureScreenshot` hook in `attachEcpBridge`):

### 1. Hardware-Compatible Dev Installer Workflow (`pluginInspect: true`, default)

Matches standard two-step device screenshot scripts without colliding with `:8060` `/query/*` `404` rules:

```bash
curl -X POST -F "mysubmit=Screenshot" http://127.0.0.1:8060/plugin_inspect
curl http://127.0.0.1:8060/pkgs/dev.jpg -o stage.jpg
# PNG is also supported:
curl http://127.0.0.1:8060/pkgs/dev.png -o stage.png
```

### 2. Direct Relay Screenshot Endpoint (Always Available When ECP Is Enabled)

```bash
curl "http://127.0.0.1:8060/__rsg_ecp/screenshot?format=png" -o stage.png
curl "http://127.0.0.1:8060/__rsg_ecp/screenshot?format=jpeg" -o stage.jpg
curl "http://127.0.0.1:8060/__rsg_ecp/screenshot?format=svg" -o stage.svg
```

### 3. Opt-In Dev Extensions (`ecp: { devExtensions: true }`)

When strict `:8060` `404` rules are not required, set `devExtensions: true` to additionally enable:

- `GET /query/scenegraph` (legacy simplified SceneGraph XML/JSON)
- `GET /query/screenshot` and `POST /screenshot`
- `Accept: application/json` content negotiation on query and action routes
- Per-request live registry inspection via `GET /query/registry/dev?live=true`

---

## 5. E2E Automation Hardening: Live Registry, `fwbeacons`, Console Streaming & Mock Package Reload

For external E2E drivers (such as WebDriver / Robot Framework workflows), enable the opt-in E2E extensions on `ecp` or via CLI flags:

```bash
pnpm exec rsg-web preview \
  --ecp-port 8060 \
  --ecp-live-registry \
  --ecp-plugin-install \
  --ecp-console-port 8085
```

### Live `GET /query/registry/dev` & `GET /query/fwbeacons`

- **`ecp: { liveRegistry: true }`**: `GET /query/registry/dev` reads the active `@rsg-web/core` `Registry` shim and returns HTTP `200 OK` `<plugin-registry>` XML (`<dev-id>`, `<plugins>`, `<space-available>`, `<sections><section><name>...</name><items><item><key>...</key><value>...</value></item></items></section></sections>`), or JSON with `?format=json`.
- **`POST /fwbeacons/track` + `GET /query/fwbeacons`**: streams recorded `SignalBeacon.signal()` emissions in hardware-validated Roku OS 16.0.4 multi-line `<timestamp>` XML format.

### Structured Dev-Console Log Streaming (HTTP SSE & Optional TCP `:8085`)

`LoggerAPI.logDevConsole` and `SignalBeacon.signal` emissions are forwarded automatically by `attachEcpBridge()` into a bounded server-side ring buffer (default 500 entries):

- **JSON query:** `GET http://127.0.0.1:8060/__rsg_ecp/console?since=0&level=info`
- **Plain `:8085` text lines:** `GET http://127.0.0.1:8060/__rsg_ecp/console?format=text`
- **Live SSE stream:** `GET http://127.0.0.1:8060/__rsg_ecp/console?stream=1` (or `Accept: text/event-stream`)
- **Clear buffer between test cases:** `DELETE http://127.0.0.1:8060/__rsg_ecp/console`
- **Raw TCP `:8085` stream (`ecp: { consolePort: 8085 }`):** binds strictly to `127.0.0.1` and replays/streams formatted `:8085` lines (`MM-DD HH-MM-SS.mmm [LEVEL] [source] [1] message`, `sdkl [beacon.signal]`, `[TS]: ...`) for drivers implementing `IConsoleStreamManager` or connecting with `nc` / raw sockets.

### Local Mock Package-Reload Hook (`POST /plugin_install` & `POST /__rsg_ecp/reload`)

Enable `ecp: { pluginInstall: true }` (or pass `onPackageReload`) to support E2E suites that reinstall/reset the app between specs:

```bash
# Hardware-compatible mock sideload reload (returns "Install Success." HTML or ?format=json):
curl -X POST -F "mysubmit=Install" -F "archive=@app.zip" http://127.0.0.1:8060/plugin_install

# Direct local reload + optional Registry wipe:
curl -X POST -H "Content-Type: application/json" \
  -d '{"clearRegistry":true,"reason":"e2e-reset"}' \
  http://127.0.0.1:8060/__rsg_ecp/reload
```
