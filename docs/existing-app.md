# Onboarding an Existing RSG 2.0 Repository

This guide walks through adding `rsg-web` as a local desktop browser preview harness to an existing RSG 2.0 SolidJS TypeScript repository (`@roku-sdk/*` `2.20.0`) without modifying your application components or device build pipeline.

> **Scope:** `rsg-web` is a clean-room browser renderer and UI preview harness. It relies solely on the MIT-licensed `@roku-sdk/*` npm packages and your own project assets and fonts — it does not emulate proprietary firmware, BrightScript, or DRM playback. (For optional PC/CI Hermes bytecode and JS-boundary verification using consumer/open-source `hermesc` + `hermes` binaries, see [`docs/hermes.md`](./hermes.md).)

---

## 1. Install Dev Dependencies

Install `@rsg-web/core` and `@rsg-web/vite-plugin` alongside Vite as dev dependencies in your RSG 2.0 repo:

```bash
pnpm add -D @rsg-web/core @rsg-web/vite-plugin vite
```

Ensure your repository uses `@roku-sdk/*` `2.20.0` and `solid-js` `^1.9.17` (peer dependencies of `@rsg-web/core`).

---

## 2. Option A — Zero-Config Preview CLI (`rsg-web preview`)

If your app exports its root component as `default`, named `App`, or a `@roku-sdk/rsg-ts` `defineAnchorNode(descriptor, implementation)` tuple from `src/index.tsx`, `src/App.tsx`, or `src/main.tsx` (or any path passed via `--entry <path>`), you can launch a preview immediately with no `vite.config.ts` or `index.html`:

```bash
pnpm exec rsg-web preview
```

If the discovered entry file does not export a `default`/`App` component function or `defineAnchorNode(...)` tuple, `rsg-web preview` displays an actionable in-stage Error Overlay listing the module's actual exports and how to export a root component or pass `--entry <path>` (recovering automatically via HMR once fixed).

Common CLI flags:

```bash
pnpm exec rsg-web preview [entry] \
  --entry src/App.tsx \
  --port 5173 \
  --host localhost \
  --pkg-root public \
  --resolution 1080p \
  --title "My RSG App" \
  --css src/fonts.css \
  --cors-proxy \
  --ecp \
  --ecp-port 8060 \
  --open
```

| Flag | Default | Purpose |
| --- | --- | --- |
| `-e, --entry <path>` | Auto-discovered (`src/index.tsx`, `src/App.tsx`, `src/main.tsx`, …) | Root component entry file |
| `-p, --port <number>` | `5173` | Vite dev server port |
| `--host [host]` | `localhost` (`0.0.0.0` when flag is passed bare) | Bind host for the dev server |
| `--pkg-root <dir>` | `public/` (if present), else `pkg/` (if present), else `cwd` | Base directory for `pkg:/` asset URIs |
| `--resolution <720p\|1080p>` | Inferred from `manifest` `ui_resolutions`, else `1080p` | Initial TV stage resolution |
| `--title <name>` | `manifest` `title` or filename | HTML `<title>` and `AppInfo.title` |
| `--css <path>` | — | Inject custom stylesheet (e.g. `@font-face` or global CSS); repeatable |
| `--strict-fetch` | `false` | Enables opt-in strict Roku OS 16.0.4 firmware `fetch` compatibility mode |
| `--cors-proxy` | `false` | Enables `/__rsg_proxy` middleware and installs `installCorsProxyFetch()` |
| `--ecp` | `false` | Enables localhost-only ECP HTTP control bridge + browser relay |
| `--ecp-port <number>` | — | Exposes ECP on a dedicated `127.0.0.1`-only port (e.g. `8060`; implies `--ecp`) |
| `--ecp-live-registry` | `false` | Serves live `Registry` shim sections on `GET /query/registry/dev` (implies `--ecp`) |
| `--ecp-plugin-install` | `false` | Enables local mock package-reload hook at `/plugin_install` (implies `--ecp`) |
| `--ecp-console-port <num>` | — | Exposes `127.0.0.1`-only `:8085`-compatible TCP dev-console stream (implies `--ecp`) |
| `--open` | `false` | Opens the preview in your default browser |

### Injecting Custom Stylesheets (`--css`) in `rsg-web preview`

To load custom `@font-face` declarations or global preview CSS without creating a full custom `vite.config.ts`, pass one or more `--css <path>` flags:

```bash
pnpm exec rsg-web preview --css src/fonts.css --css styles/preview-overrides.css
```

Each stylesheet is validated upfront (failing fast if missing), allowed via Vite's `server.fs.allow` even if stored outside the project root, and imported through Vite's CSS module pipeline so relative `url(...)` assets and live CSS HMR work automatically.

The virtual preview bootstrap automatically passes these reactive props to your root component:

- `keyEvent`: `RemoteKeyEvent | null`
- `focusActive`: `boolean` (automatically paused while a native `StandardDialog` / `StandardKeyboardDialog` modal is open)
- `setHandledKeys`: `(keys: Record<string, boolean>) => void`
- `launchParams`: `Record<string, string>` (initialized from URL query parameters and updated by the HUD **Deep-Link & Input** tester or ECP `POST /launch/dev`)
- `inputParams`: `Record<string, string> | null` (updated by the HUD **Deep-Link & Input** tester or ECP `POST /input`)

---

## 3. Option B — Scaffold a Custom Setup (`rsg-web init`) or Configure Manually

When your app needs custom Vite plugins, Vitest unit tests, Playwright visual snapshots, custom runtime singleton overrides, or scene switching, scaffold a clean custom setup in one command with `rsg-web init`:

```bash
# Preview planned files without writing to disk:
pnpm exec rsg-web init --dry-run

# Create vite.config.ts, vitest.config.ts, preview.html, src/preview.tsx, and src/rsg-web-env.d.ts:
pnpm exec rsg-web init

# Also scaffold playwright.config.ts and tests/visual/stage.spec.ts:
pnpm exec rsg-web init --playwright
```

| Flag | Purpose |
| --- | --- |
| `-e, --entry <path>` | Root component entry file (auto-discovers existing entry or falls back to `src/App.tsx`) |
| `--pkg-root <dir>` | Base directory for `pkg:/` assets (defaults to `public/` if present, else `pkg/` if present, else `.`) |
| `--playwright` | Also scaffolds `playwright.config.ts` (1920×1080) and `tests/visual/stage.spec.ts` |
| `--dry-run` | Prints planned `create` / `skip` / `overwrite` actions without modifying any files |
| `--force` | Overwrites existing files instead of skipping them |

`rsg-web init` is non-destructive by default (skipping any files that already exist) and automatically wires `@rsg-web/core/shims` first, `mountRsgAppWithHmr`, `virtual:rsg-web/manifest` (with strict TypeScript types via `src/rsg-web-env.d.ts`), `loadTsconfigAliases` in both `vite.config.ts` and `vitest.config.ts`, `previewHtml: "preview.html"` (so `http://localhost:5173/` opens `preview.html` automatically when no `index.html` exists while leaving any existing `index.html` untouched), keyboard focus bridging, and HUD deep-link/input hooks.

You can also customize or author these files manually as shown below.

### `vite.config.ts`

```ts
import { rsgWebPlugin } from "@rsg-web/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    rsgWebPlugin({
      // Base directory for static `pkg:/...` imports (defaults to Vite `publicDir` or `root`).
      pkgRoot: "public",
      // Auto-discovers `<root>/manifest` by default; pass a path or `false` to disable.
      // manifestPath: "./manifest",
      // Optional dev-server-only CORS proxy for live JSON/media APIs:
      corsProxy: {
        allowedHosts: ["api.example.com", "*.cdn.example.com"],
      },
      // Optional localhost-only ECP control bridge (see docs/ecp.md):
      // ecp: { port: 8060 },
    }),
  ],
  server: {
    port: 5173,
  },
});
```

What `rsgWebPlugin()` configures automatically:

- Compiles `.tsx`/`.jsx` with `babel-preset-solid` in universal mode (`{ generate: "universal", moduleName: "@roku-sdk/solid" }`).
- Transforms raw `.tsx` inside `@roku-sdk/*` packages and excludes them from Vite `optimizeDeps`.
- Deduplicates stateful singletons (`solid-js`, `@roku-sdk/solid`, `@roku-sdk/common`, `@roku-sdk/interfaces`, `@rsg-web/core`).
- Hoists `import "@rsg-web/core/shims"` ahead of Babel-injected `@roku-sdk/solid` imports.
- Stubs `.xml` / `.brs` imports, loads `.keyboard.json` (KDF) modules, resolves `pkg:/` paths, wraps bare `.png`/`.jpg`/`.webp` imports into `{ uri, dimensions }`, and defines `__DEV__`, `__SIGNAL__`, `__BASE_LOG_LEVEL__`, and `__CURRENT_LOG_LEVEL__`.

If your repo has extra internal packages inside `node_modules` that also ship raw RSG Solid JSX, include them via `includePackages: [/node_modules[\\/]@my-org[\\/]/]`.

### Browser Entry with Stateful HMR (`src/preview.tsx`)

Always import `@rsg-web/core/shims` first so `globalThis.roku` is initialized before `@roku-sdk/common` evaluates:

```tsx
import "@rsg-web/core/shims";

import type { RemoteKeyEvent } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { createKeyboardFocusBridge, mountRsgAppWithHmr } from "@rsg-web/core";
import { installCorsProxyFetch } from "@rsg-web/vite-plugin/client";
import { appInfo, manifest } from "virtual:rsg-web/manifest";

import { App } from "./App";

const uninstallProxy = installCorsProxyFetch();

const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);
const [focusActive, setFocusActive] = createSignal(true);
let handledKeys: Record<string, boolean> | undefined;

const bridge = createKeyboardFocusBridge({
  onKeyEvent: setKeyEvent,
  isFocusActive: () => focusActive(),
  getHandledKeys: () => handledKeys,
});
bridge.attach(window);

const container = document.getElementById("app")!;

mountRsgAppWithHmr(
  () => (
    <App
      keyEvent={keyEvent()}
      focusActive={focusActive()}
      setHandledKeys={(keys) => {
        handledKeys = keys;
      }}
    />
  ),
  {
    container,
    hot: import.meta.hot,
    stage: {
      width: 1920,
      height: 1080,
      backgroundColor: "#0f1117",
      fontFamily: "'Inter', sans-serif",
    },
    runtime: {
      manifest,
      appInfo,
    },
    onModalOpenChange: (isOpen) => setFocusActive(!isOpen),
    hud: { focusBridge: bridge },
    onBeforeDispose: () => {
      bridge.detach();
      uninstallProxy();
    },
  }
);
```

`mountRsgAppWithHmr` snapshots and restores Dev HUD state (open drawer, active tab, stage resolution, device profile, focus-bounds overlay, and TV safe-area guides) across `.tsx` HMR edits without a full browser reload.

---

## 4. Manifest Parsing, `pkg:/` Assets, `tsconfig` Aliases & Fonts

### Automatic `manifest` Parsing

Both `rsgWebPlugin()` and `rsg-web preview` auto-discover `<root>/manifest` (override with `manifestPath: "./path/to/manifest"` or disable with `manifestPath: false`). Parsed fields include:

- `title`, `subtitle`
- `major_version`, `minor_version`, `build_version` (formatted as `major.minor.build` for `AppInfo.version`)
- `ui_resolutions` (`fhd` → `1080p`, `hd` → `720p`)
- `mm_icon_focus_fhd` / `mm_icon_focus_hd` (automatically served for ECP `GET /query/icon/dev`)
- All raw key-value pairs exposed to `AppInfo.getManifestValue(key)` (returning `string | null`)

In a custom Vite entry, import `virtual:rsg-web/manifest` to access `{ manifest, parsed, appInfo }` and pass them into `mountRsgApp(..., { runtime: { manifest, appInfo } })`.

To enable strict TypeScript types for `virtual:rsg-web/manifest` with zero `TS2307` errors, add the ambient type reference to your project's `src/env.d.ts` (next to `vite/client`):

```ts
/// <reference types="@rsg-web/vite-plugin/env" />
```

Or add `"@rsg-web/vite-plugin/env"` to `compilerOptions.types` in `tsconfig.json`:

```json
{
  "compilerOptions": {
    "types": ["vite/client", "@rsg-web/vite-plugin/env"]
  }
}
```

### `pkg:/` Asset Resolution

- Static imports such as `import logo from "pkg:/images/logo.png"` are resolved relative to `pkgRoot` (defaulting to Vite's `publicDir` or project root) and wrapped into RSG's `{ uri, dimensions }` shape.
- Runtime URIs on `<Poster uri="pkg:/images/card.png" />`, `<Font uri="pkg:/fonts/Sans.ttf" />`, `<Audio>`, and `<Video>` are mapped against `pkgBaseUrl` (default `""`, serving files placed in `public/` directly from `/images/...`). Set `pkgBaseUrl` in `mountRsgApp` if your static files live under a sub-path.

### `tsconfig.json` Path Aliases

`rsg-web preview` automatically parses `tsconfig.json` (JSONC with comments, trailing commas, `extends`, `baseUrl`, and `paths`) into Vite `resolve.alias` entries. When using a custom `vite.config.ts`, you can reuse the same loader directly:

```ts
import { loadTsconfigAliases, rsgWebPlugin } from "@rsg-web/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [rsgWebPlugin()],
  resolve: {
    alias: loadTsconfigAliases(process.cwd()),
  },
});
```

### Custom Fonts

`rsg-web` intentionally ships zero proprietary system font outlines. You can supply fonts in two ways:

1. **Via RSG `<Font uri="pkg:/fonts/MyFont-Regular.ttf" size={32} />`:** `rsg-web` registers a dynamic `@font-face` / `FontFace` automatically and triggers a layout resync (`host.resyncAll()`) when `document.fonts` finishes loading.
2. **Via CSS `@font-face` / `@fontsource/*` + `StageOptions.fontFamily`:** Load your webfont CSS in your preview entry and set `stage: { fontFamily: "'Inter', sans-serif" }` so every default/system `<Label>` renders with deterministic font metrics.

---

## 5. Previewing Live APIs with `corsProxy`

Device apps call remote JSON and media endpoints without browser CORS restrictions. Enable `corsProxy` in dev mode to route cross-origin `fetch()` calls through Vite's local dev middleware (`/__rsg_proxy?url=...`):

```ts
// vite.config.ts
rsgWebPlugin({
  corsProxy: {
    path: "/__rsg_proxy", // default
    allowedHosts: ["api.example.com", "*.cdn.example.com"],
    timeoutMs: 30_000,
  },
});
```

In your browser entry (or automatically via `rsg-web preview --cors-proxy`):

```ts
import { installCorsProxyFetch } from "@rsg-web/vite-plugin/client";

const restoreFetch = installCorsProxyFetch({
  // Optional predicate to limit which URLs are proxied:
  shouldProxy: (url) => url.hostname.endsWith("example.com"),
});
```

For scoped usage without patching `globalThis.fetch`, use `createCorsProxyFetch()` or `buildCorsProxyUrl(targetUrl)`.

---

## 6. Runtime Singleton Overrides & Error Overlay

### Built-In & Custom Runtime Singletons

`@rsg-web/core` ships clean-room browser shims for all 16 `@roku-sdk/interfaces` runtime singletons (`Registry` `localStorage`-backed under `rsg-web:registry:`, `DeviceInfo` with system event handlers, `AppInfo`, `Input`, `LaunchConfig`, `SignalBeacon`, `AppManager`, `ChannelStore` + full `<channelStoreExt>` node controller, `FontMeasureApi`, `LifecycleAPI`, `AppMemoryMonitor`, `AudioGuide`, `TextToSpeech`, virtual `FileSystem`, `ComponentLibraryFactory`, `CEC`, `HdmiStatus`), plus `LoggerAPI`, `Perfetto`, and opt-in strict Roku OS 16.0.4 firmware `fetch` mode (`runtime.firmwareFetch: true`).

Override device properties, feature flags, or supply custom/proprietary runtime singletons via `runtime`:

```ts
mountRsgApp(() => <App />, {
  container,
  runtime: {
    deviceInfo: {
      videoMode: "1080p",
      countryCode: "US",
    },
    features: {
      some_optional_feature: true,
    },
    singletons: {
      CustomAnalytics: {
        track: (name: string, payload?: unknown) => console.log("[analytics]", name, payload),
      },
    },
  },
});
```

If an app requests an unsupported singleton via `getRuntimeSingletonSync(name)`, `rsg-web` throws a diagnostic error pointing to `runtime.singletons`.

### In-Stage Error Overlay

By default, `mountRsgApp` wraps your component tree in a SolidJS `ErrorBoundary` and captures unhandled window errors and promise rejections, displaying a readable stack trace with **Retry** and **Reload** controls over the TV stage instead of a blank black screen.

Customize or disable it via `errorOverlay`:

```ts
mountRsgApp(() => <App />, {
  container,
  errorOverlay: {
    captureGlobalErrors: true,
    onError: (err) => console.error("[preview]", err),
  },
});
```

---

## 7. Debugging Tips with the Dev HUD (`F12`)

Pass `hud: { focusBridge: bridge }` (enabled by default in `rsg-web preview`) and press **`F12`** or click the floating **RSG HUD** pill in the bottom-right corner:

- **Desktop-to-Remote Keyboard Shortcuts & Key Repeat:** `Arrow` keys → D-pad (with realistic hold/repeat on D-pad keys while suppressing duplicate repeat spam on action keys like `Select` and `Back`), `Enter` → `OK` (`Select`), `Escape`/`Backspace` → `Back`, `*` or `o` → `Options` (`Info`), `r` → `InstantReplay`, `Space` → `Play`. Holding the on-screen HUD virtual remote D-pad buttons also repeats automatically (`350ms` delay, `110ms` cadence). Shortcuts are automatically ignored whenever focus is inside `<input>`, `<textarea>`, `<select>`, or `[contenteditable]` elements. Expand **Keyboard Shortcuts** inside the HUD for the live map.
- **Deep-Link & Input Tester:** Expand **Deep-Link & Input** inside the HUD to apply quick presets (`Movie`, `Episode`, `Live`) or add/edit custom `key=value` parameters and dispatch **Send Launch** (`LaunchConfig` + preview `launchParams` + URL query sync) or **Send Input** (`Input` + preview `inputParams`) without starting `--ecp` or running `curl`.
- **System Events & ChannelStore Panels:** Trigger `LifecycleAPI` suspend/resume (`home` / `screensaver`), `DeviceInfo` network/screensaver/low-memory & `AppMemoryMonitor` warnings, inspect live `SignalBeacon` and CVAA `AudioGuide`/`TextToSpeech` logs, and configure/inspect `<ChannelStore>` catalog, user-data, purchase, and order fixtures directly from the HUD.
- **TV Safe-Area Guides & Save PNG Screenshot:** Toggle **Show TV safe-area guides (90% / 93%)** (off by default, persisted across HMR) to overlay dashed `93%` Action-Safe and `90%` Title-Safe overscan bounds scaled to `1920×1080` or `1280×720`. Click **Save PNG** in the HUD toolbar to download a clean-room PNG snapshot of the live stage (excluding HUD overlays, with automatic SVG fallback).
- **Inspector Tab:** Live case-insensitive tree search by tag, `id`, or `text`; click-to-inspect **Pick Node** cursor on the stage (`Escape` cancels); live `HostNode.runtimeFields` readout (Poster `loadStatus`/bitmap dimensions, Video/Audio `state`/`position`/`duration`); quick actions to **Toggle `visible`** and **Copy Path**.
- **Focus Tab:** Live `focusActive` indicator (Active vs Paused by modal), current `handledKeys` allow-list badges, clickable **Focused Ancestor Chain** breadcrumbs, and a 50-entry timestamped key-event stream showing `handled`, `blocked_focus_inactive`, and `unhandled_key` outcomes.
- **Registry Tab:** Inspect, live-edit, add, delete, and clear `rsg-web:registry:*` sections/keys without typing keystrokes into your app.
- **Diagnostics Tab & Live Warning Badges:** Surfaces deduplicated warnings and errors for unimplemented SceneGraph tags, failed `<Poster>` image loads, failed `<Font>` loads, and unsupported `getRuntimeSingletonSync` requests with live count badges on both the **Diagnostics** tab and the collapsed **RSG HUD** pill. Filter by category (`All`, `Nodes`, `Posters`, `Fonts`, `Singletons`), opt into `console.warn`/`console.error` output via **Log to Console** (or `mountRsgApp(..., { diagnostics: { consoleWarnings: true } })`), and click **Inspect Node** on any node-linked warning to jump straight to that node in the **Inspector** tab.
- **Stage Controls:** Switch between `1080p` FHD (`1920×1080`) and `720p` HD (`1280×720`) live (notifying `DeviceInfo` listeners), swap Device Profile presets (OS 16 OpenGL, OS 15 OpenGL, Pre-16 Non-OpenGL DirectFB), toggle the focus-bounds overlay, and monitor the live transaction commit counter.
