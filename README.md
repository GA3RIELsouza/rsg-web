# rsg-web

An open-source (MIT) browser renderer, local UI preview harness, and automated testing toolkit for **RSG 2.0 SolidJS TypeScript applications** (`@roku-sdk/solid`, `@roku-sdk/components`, `@roku-sdk/navigation`, `@roku-sdk/rsg-ts`, `@roku-sdk/runtime` — targeting SDK `2.20.0`).

`rsg-web` runs unmodified RSG 2.0 SolidJS JSX apps right in your desktop browser on a scaled **1920×1080 (FHD)** or **1280×720 (HD)** TV stage — giving you instant hot-reload UI iteration, a built-in TV debugging suite, keyboard D-pad navigation, automated unit/browser/visual/Hermes testing, and localhost ECP automation without needing hardware or a cloud emulator.

## What `rsg-web` Can Do

### Instant Browser Preview & Developer Workflow
- **Zero-config preview CLI (`rsg-web preview`):** Point it at any existing RSG 2.0 repo and launch immediately — no `vite.config.ts` or `index.html` required. Auto-discovers entry files (including `@roku-sdk/rsg-ts` `defineAnchorNode(...)` exports), `manifest` metadata, `pkg:/` assets, and `tsconfig.json` path aliases.
- **One-command project scaffolding (`rsg-web init`):** Safely generates a custom Vite + Vitest (+ optional Playwright visual regression) setup without overwriting existing files.
- **Fast HMR & readable crash recovery:** Stateful hot reload preserves your Dev HUD panels, resolution, and overlays across edits, and an in-stage Error Overlay surfaces readable stack traces with one-click retry/reload instead of a blank screen.
- **Custom fonts & live API previews:** Inject custom `@font-face` / global stylesheets via `--css`, load `.keyboard.json` (KDF) files, resolve `pkg:/` assets and image dimensions automatically, and enable the opt-in dev CORS proxy (`--cors-proxy`) to talk to live remote endpoints.

### Rich RSG 2.0 UI, Layout, Motion & Media Support
- **Core visuals & layout:** `Group`, `Rectangle`, `Poster` (display modes, tinting, load status), `Effect` (4-corner rounded corners, non-clipping outer borders, linear & radial gradients), `LayoutGroup`, `MaskGroup`, `BoundingTracker`, `BusySpinner`, `ScrollableText`, plus SceneGraph animations, interpolators, and custom tweens (verified with `@roku-sdk/flex-grid` and `@roku-sdk/slideshow`).
- **High-fidelity typography:** Custom font loading, `@roku-sdk/text-layout`-aligned wrapping and ellipsization, `<SimpleLabel>`, `<ScrollingLabel>` marquee, and `<MultiStyleLabel>` inline styled text.
- **Native TV lists, grids, controls & panels:** `RowList`, `ZoomRowList`, `MarkupList`, `MarkupGrid`, `PosterGrid`, `LabelList`, `CheckList`, `RadioButtonList`, `TimeGrid`, `TargetGroup`/`TargetList`/`TargetSet`, `Button`/`ButtonGroup`, `Overhang`, `PanelSet`/`Panel`/`ListPanel`, and `AnimatedImage`.
- **Keyboards, PIN pads & dialogs:** Interactive inline keyboards, mini keyboards, PIN pads, custom KDF keyboards, voice text input, and accessible overlays for `StandardDialog`, `StandardKeyboardDialog`, `StandardPinPadDialog`, `StandardProgressDialog`, and legacy `Dialog`.
- **Non-DRM media & streaming harness:** `<Video>`, `<Audio>`, `<SoundEffect>`, `BifDisplay`, `TrickPlayBar`, and `ProgressBar` with full playback telemetry (buffering, audio/subtitle tracks, captions, ID3/SCTE-35 timed metadata, trick-play speeds, playlists), deterministic error/stall test handles, and opt-in non-DRM `hls.js` and `dash.js` adapters.

### Built-In Dev HUD & TV Debugging Suite (`F12`)
- **Virtual remote & TV ergonomics:** Press-and-hold D-pad virtual remote, desktop shortcut cheat sheet, toggleable **90% Title-Safe / 93% Action-Safe** overscan guides, live **1080p ↔ 720p** resolution switcher, focus-bounds overlay, device profile presets, and one-click **Save PNG Screenshot**.
- **SceneGraph Inspector:** Click-to-inspect stage node picker, live tree search/filter, runtime fields readout (poster status/dimensions, video/audio state), visibility toggle, node path copy, and live transaction/commit counter.
- **Focus & Input Debugger:** Live focus state, active handled keys, focused ancestor breadcrumbs, and a real-time key-event stream.
- **Registry, Diagnostics & System Simulators:** Live Registry editor (`localStorage`), Runtime Diagnostics warning badges (missing posters/fonts, unknown nodes, unsupported singletons with click-to-inspect), in-HUD **Deep-Link & Input** tester, `<ChannelStore>` fixture controls, **System Events** simulator (suspend/resume, network/memory/screensaver events), Signal Beacons log, and AudioGuide speech log.

### Runtime Parity (Hardware-Validated on Roku OS 16.0.4)
- **Keyboard & native SceneGraph focus:** Desktop keyboard bridge with D-pad hold/repeat, automatic modal focus pause, and safe text-input handling, alongside native `<key-handler>`, `<focusable>`, and `<focusable-group>` routing.
- **All 16 `@roku-sdk/interfaces` runtime singletons:** Clean-room shims and programmable event dispatchers for `Registry`, `DeviceInfo`, `AppInfo`, `Input`, `LaunchConfig`, `SignalBeacon`, `AppManager`, `FontMeasureApi`, `LifecycleAPI`, `AppMemoryMonitor`, `AudioGuide`, `TextToSpeech`, virtual `FileSystem`, `ComponentLibraryFactory`, `CEC`, and `HdmiStatus` — plus a mockable `<ChannelStore>` node controller.
- **Strict firmware `fetch` parity mode (`--strict-fetch`):** Opt-in Roku OS 16.0.4 `fetch` compatibility mode to catch browser-vs-TV `Headers`, `Request`, `Response`, and `AbortController` differences before deploying to hardware.

### Four-Layer Automated Testing & CI
- **Fast unit & integration tests (`@rsg-web/core/testing`):** Vitest + `happy-dom` helpers for mounting apps, pressing remote keys, querying by RSG ID/text, `waitFor` / `waitForElementToBeRemoved`, deterministic fake clock & animation stepping, media/ChannelStore/Registry/lifecycle/device/beacon/speech scenario helpers, and automatic test isolation.
- **Real-browser component tests (`@rsg-web/vite-plugin/vitest`):** Drop-in **Vitest Browser Mode** Chromium preset for true Canvas font metrics, real layout bounding boxes, and real image decoding.
- **1920×1080 visual regression:** Automated Playwright golden-screenshot testing, scaffoldable with `rsg-web init --playwright`.
- **Headless native Hermes PC/CI runner (`rsg-web hermes`):** Optional `hermesc` `.hbc` bytecode compilation verification (CLI or Vite build hook) and native desktop `hermes` smoke runner enforcing Roku OS 16.0.4 global boundaries in CI without a TV.

### Localhost ECP Automation Bridge (`--ecp` / `--ecp-port 8060`)
- **Drop-in `127.0.0.1` control & inspection:** Drive your browser preview tab from existing `curl` scripts and E2E automation drivers with keypresses, deep-link `/launch/dev` and `/input`, live `/query/app-ui` SceneGraph XML, `/query/device-info`, `/query/media-player`, `/query/fwbeacons`, opt-in live `/query/registry/dev`, `/plugin_inspect` screenshots, optional `:8085`-compatible TCP / HTTP SSE dev-console log streaming, and opt-in `/plugin_install` mock reload hooks.

---

## Architecture

```mermaid
flowchart LR
    App["Unmodified RSG 2.0 App (.tsx)"]
    Vite["@rsg-web/vite-plugin\n(Universal SolidJS JSX, manifest,\npkg:/ assets, CLI, ECP, Hermes)"]
    Solid["@roku-sdk/solid\nmakeSolidRenderer()"]
    Core["@rsg-web/core\nSceneGraph DOM Host,\nDev HUD & Testing Utilities"]
    Stage["1920×1080 / 1280×720 TV Stage\n(DOM + CSS, data-rsg-node)"]
    Focus["Keyboard & Native Focus\n(Arrow / Enter / Back → keyEvent)"]
    Shims["Runtime Shims\n(All 16 RuntimeInterfaces + ChannelStore)"]

    App --> Vite --> Solid --> Core --> Stage
    Focus --> App
    Shims --> App
```

### Packages

| Package | Role |
| --- | --- |
| [`@rsg-web/core`](./packages/core) | Browser SceneGraph renderer, scaled TV stage, UI/text/layout/animation/media primitives, native focus & `<ChannelStore>` controllers, all 16 runtime singleton shims, strict firmware `fetch` mode, collapsible `F12` Dev HUD debugging suite, Vitest testing library (`@rsg-web/core/testing`), and headless Hermes host (`@rsg-web/core/hermes`). |
| [`@rsg-web/vite-plugin`](./packages/vite-plugin) | Vite plugin for universal SolidJS JSX compilation, raw `@roku-sdk/*` TSX transforms, `manifest` / `pkg:/` / `.keyboard.json` support, opt-in CORS proxy & localhost ECP bridge, Vitest Browser Mode preset (`@rsg-web/vite-plugin/vitest`), Hermes runner (`@rsg-web/vite-plugin/hermes`), and the `rsg-web` CLI (`preview`, `init`, `hermes`). |
| [`examples/hello-rsg`](./examples/hello-rsg) | Runnable RSG 2.0 showcase app with `?scene=showcase`, `?scene=dialog`, `?scene=grid`, and `?scene=slideshow` routes and bundled SIL OFL Inter font metrics for cross-OS visual regression tests. |

---

## Quickstart

### In an Existing RSG 2.0 Repository

Install `@rsg-web/core` and `@rsg-web/vite-plugin` alongside Vite (requires **Node.js 20+**):

```bash
pnpm add -D @rsg-web/core @rsg-web/vite-plugin vite

# Launch a zero-config browser preview right away:
pnpm exec rsg-web preview

# Preview with custom fonts, strict firmware fetch, and localhost ECP on :8060:
pnpm exec rsg-web preview --css src/fonts.css --strict-fetch --ecp-port 8060

# Scaffold a custom Vite + Vitest (+ optional Playwright) setup safely:
pnpm exec rsg-web init --playwright

# Check Hermes bytecode & Roku OS 16.0.4 JS boundaries in PC/CI:
pnpm exec rsg-web hermes check src/App.tsx --optimize
pnpm exec rsg-web hermes run src/App.tsx --bytecode --json
```

When `--ecp` or `--ecp-port 8060` is enabled, standard ECP commands drive the live preview tab:

```bash
curl -X POST http://127.0.0.1:8060/keypress/Right
curl -X POST http://127.0.0.1:8060/keypress/Select
curl -X POST "http://127.0.0.1:8060/launch/dev?scene=showcase"
curl -X POST "http://127.0.0.1:8060/input?contentId=ep-1"
curl http://127.0.0.1:8060/query/app-ui
curl http://127.0.0.1:8060/query/media-player
curl -X POST -F "mysubmit=Screenshot" http://127.0.0.1:8060/plugin_inspect
curl http://127.0.0.1:8060/pkgs/dev.jpg -o stage.jpg
```

### Developing in This Monorepo

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm test:browser
pnpm test:visual
pnpm dev
```

Open `http://localhost:5173` (or `/?scene=showcase`, `/?scene=dialog`, `/?scene=grid`, `/?scene=slideshow`) and use Arrow keys to move focus, `Enter` (`OK`) to select, and `F12` (or the floating pill button) to toggle the Dev HUD. Run `pnpm test:visual:update` after intentional visual changes to update Playwright golden snapshots.

---

## Documentation

- [**Onboarding an Existing RSG 2.0 Repository**](./docs/existing-app.md) — zero-config `rsg-web preview`, `rsg-web init` scaffolding, custom `vite.config.ts`, `manifest` parsing, `pkg:/` assets, `tsconfig` path aliases, custom fonts, CORS proxy, runtime overrides, stateful HMR, and Dev HUD tips.
- [**Automated Unit & Visual Regression Testing**](./docs/testing.md) — Vitest + `happy-dom`, `@rsg-web/core/testing` (async utilities, fake clock, strict firmware `fetch`, scenario helpers), Vitest Browser Mode (`createRsgVitestBrowserConfig`), and Playwright 1920×1080 golden snapshots.
- [**Localhost ECP Control Bridge & Automation**](./docs/ecp.md) — opt-in `127.0.0.1`-only ECP HTTP bridge, endpoint & XML schema reference, live registry & `fwbeacons`, `:8085`-compatible dev-console streaming, mock `/plugin_install` reload hook, deep-linking, and screenshots.
- [**Headless Native Hermes PC/CI Compatibility Runner**](./docs/hermes.md) — optional `hermesc` `.hbc` bytecode checks (`rsg-web hermes check`, `hermesCheck` Vite hook) and headless native `hermes` smoke/integration execution (`rsg-web hermes run`) enforcing Roku OS 16.0.4 global boundaries in CI.

## Scope & Non-Goals

`rsg-web` is a **local web renderer and UI preview harness** for RSG 2.0 SolidJS TypeScript applications. It is **not** a hardware or OS emulator.

- **Clean-room & trademark-safe:** Does not bundle or extract proprietary OS binaries, firmware, artwork, or built-in system font outlines. The optional Hermes PC/CI runner invokes consumer-provided or open-source `hermesc` / `hermes` CLI binaries only.
- **Dependencies:** Relies strictly on the MIT-licensed `@roku-sdk/*` packages published on npm and the consumer application's own assets and fonts.
- **Out of scope:** BrightScript execution, proprietary firmware emulation, DRM video playback, and firmware-private APIs.

## Roadmap & Changelog

- See [ROADMAP.md](./ROADMAP.md) for the full delivery plan (Phases 0–21 complete, with Phases 14–18 and 20–21 hardware-validated against Roku OS 16.0.4).
- See [CHANGELOG.md](./CHANGELOG.md) for release notes.

## License

MIT — see [LICENSE](./LICENSE).
