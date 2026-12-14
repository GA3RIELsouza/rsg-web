# rsg-web

An open-source (MIT) browser renderer and local UI preview harness for **RSG 2.0 SolidJS TypeScript applications** (`@roku-sdk/solid`, `@roku-sdk/components`, `@roku-sdk/navigation`, `@roku-sdk/rsg-ts`, `@roku-sdk/runtime` — targeting SDK `2.20.0`).

`rsg-web` renders unmodified RSG 2.0 SolidJS JSX apps inside a desktop web browser using a **DOM + CSS renderer on a scaled 1920×1080 TV stage**, enabling fast UI iteration, live SceneGraph inspection in browser DevTools, keyboard-driven D-pad navigation, and visual regression testing without requiring hardware or a cloud emulator.

## Architecture

```mermaid
flowchart LR
    App["Unmodified RSG 2.0 App (.tsx)"]
    Vite["@rsg-web/vite-plugin\n(babel-preset-solid universal\n→ @roku-sdk/solid, .xml stub, pkg:/)"]
    Solid["@roku-sdk/solid\nmakeSolidRenderer()"]
    Core["@rsg-web/core\nTreeManipulationApi → DOM Host\n(preCommit batching, NodeFieldChangeEvent)"]
    Stage["1920×1080 Scaled TV Stage\n(DOM + CSS, data-rsg-node)"]
    Focus["Keyboard Focus Bridge\n(Arrow / Enter / Back → keyEvent)"]
    Shims["Runtime Singleton Shims\n(All 16 RuntimeInterfaces, hasFeature)"]

    App --> Vite --> Solid --> Core --> Stage
    Focus --> App
    Shims --> App
```

### Packages

| Package | Purpose |
| --- | --- |
| [`packages/core`](./packages/core) (`@rsg-web/core`) | Browser DOM renderer implementing `TreeManipulationApi`, transaction/interner/StructuredData plumbing, scaled 1920×1080 / 1280×720 TV stage, `@roku-sdk/text-layout`-aligned text wrapping/ellipsization, `LayoutGroup` / `MaskGroup` / `BoundingTracker` / animation & tween runtimes, native SceneGraph focus/key engine (`<key-handler>`, `<focusable>`, `<focusable-group>`), `<ChannelStore>` controller, native lists/grids/controls/panels/keyboards/PIN pads/dialogs, advanced non-DRM `<Video>`/`<Audio>` streaming harness + opt-in HLS/DASH adapters, all 16 `@roku-sdk/interfaces` runtime singletons & system event dispatchers, opt-in strict firmware `fetch` compatibility mode (`installFirmwareFetch`), structured `:8085` dev-console log capture, tabbed collapsible Dev HUD / Debugging Suite, Vitest (`happy-dom` + Browser Mode) testing utilities (`@rsg-web/core/testing`), and headless native Hermes host (`@rsg-web/core/hermes`). |
| [`packages/vite-plugin`](./packages/vite-plugin) (`@rsg-web/vite-plugin`) | Vite plugin compiling universal SolidJS JSX (`moduleName: "@roku-sdk/solid"`), transforming raw TSX in `@roku-sdk/*`, hoisting `@rsg-web/core/shims`, auto-parsing RSG `manifest` (`virtual:rsg-web/manifest` + icon serving), loading `.keyboard.json` KDF modules, stubbing `.xml`/`.brs` imports, mapping `pkg:/` assets, providing opt-in `corsProxy`, localhost-only strict ECP bridge (`ecp`, live registry, `fwbeacons`, `:8085` console streaming, `/plugin_install` reload), `createRsgVitestBrowserConfig` Vitest Browser Mode preset (`@rsg-web/vite-plugin/vitest`), opt-in `hermesc` bytecode check & headless native Hermes runner (`@rsg-web/vite-plugin/hermes`), and `rsg-web preview` / `rsg-web init` / `rsg-web hermes` CLIs. |
| [`examples/hello-rsg`](./examples/hello-rsg) | Minimal runnable RSG 2.0 SolidJS app using real `@roku-sdk/solid`, `@roku-sdk/components`, and `@roku-sdk/navigation`, plus `?scene=showcase`, `?scene=dialog`, `?scene=grid`, and `?scene=slideshow` visual verification routes with bundled SIL OFL Inter font metrics. |

## Quickstart

Requires **Node.js 20+** and **pnpm**.

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm test:browser
pnpm test:visual
pnpm dev
```

Open `http://localhost:5173` (or `/?scene=showcase`, `/?scene=dialog`, `/?scene=grid`, `/?scene=slideshow`) and use Arrow keys (with realistic D-pad hold/repeat) to move focus, `Enter` (`OK`) to select, and `F12` (or the floating pill button) to toggle the Dev HUD / Debugging Suite (press-and-hold virtual remote + shortcut cheat sheet, collapsible Deep-Link & Input tester, toggleable `90%` Title-Safe / `93%` Action-Safe TV overscan guides, one-click Save PNG screenshot, SceneGraph tree search & `runtimeFields` inspector, Focus & Input Debugger, Registry Inspector, live Runtime Diagnostics with warning badges, click-to-inspect node picker, `1080p`/`720p` resolution switcher, and live commit counter).

### Zero-Config Local Preview CLI & Localhost ECP Bridge

In any existing RSG 2.0 repository with `@rsg-web/core` and `@rsg-web/vite-plugin` installed, launch a browser preview with no `vite.config.ts` required:

```bash
pnpm exec rsg-web preview --css src/fonts.css --ecp-port 8060

# Or scaffold a custom Vite + Vitest (+ optional Playwright) setup safely:
pnpm exec rsg-web init --playwright

# Or verify Hermes bytecode compilation & strict Roku OS 16.0.4 JS boundaries in PC/CI:
pnpm exec rsg-web hermes check src/App.tsx --optimize
pnpm exec rsg-web hermes run src/App.tsx --bytecode --json
```

`rsg-web preview` automatically reads your project's `manifest` (`AppInfo`, `getManifestValue`, default `720p`/`1080p` stage resolution, and `/query/icon/dev`), resolves `tsconfig.json` `paths` / `baseUrl` aliases, enables stateful HMR preserving Dev HUD state, and renders an in-stage Error Overlay on crashes. When `--ecp` (on Vite port `5173`) or `--ecp-port 8060` (dedicated `127.0.0.1:8060` server) is enabled, standard ECP `curl`/automation calls work against the active preview tab with strict wire-format parity (`text/xml; charset="utf-8"`, empty bodies on `POST`/errors, and `404` on unknown `/query/*` routes):

```bash
curl -X POST http://127.0.0.1:8060/keypress/Right
curl -X POST http://127.0.0.1:8060/keypress/Select
curl -X POST "http://127.0.0.1:8060/launch/dev?scene=showcase"
curl -X POST "http://127.0.0.1:8060/input?contentId=ep-1"
curl http://127.0.0.1:8060/query/device-info
curl http://127.0.0.1:8060/query/active-app
curl http://127.0.0.1:8060/query/app-ui
curl http://127.0.0.1:8060/query/media-player
# Hardware-compatible dev screenshot workflow (or use /__rsg_ecp/screenshot?format=png|jpeg|svg):
curl -X POST -F "mysubmit=Screenshot" http://127.0.0.1:8060/plugin_inspect
curl http://127.0.0.1:8060/pkgs/dev.jpg -o stage.jpg
```

To update Playwright golden 1920×1080 snapshots after intentional visual changes, run `pnpm test:visual:update`.

## Documentation

- [**Onboarding an Existing RSG 2.0 Repository**](./docs/existing-app.md) — zero-config `rsg-web preview` (including `--css` and `--strict-fetch`), `rsg-web init` scaffolding, custom `vite.config.ts`, `manifest` parsing, `pkg:/` assets, `tsconfig` path aliases, custom fonts, CORS proxy for live APIs, runtime singleton overrides, stateful HMR, and Dev HUD tips.
- [**Automated Unit & Visual Regression Testing**](./docs/testing.md) — Vitest + `happy-dom`, `@rsg-web/core/testing` (async `waitFor`, fake clock, strict firmware `fetch` mode, Registry/ChannelStore/Lifecycle/Device/Beacon/AudioGuide helpers), Vitest Browser Mode (`createRsgVitestBrowserConfig` in real Chromium), and Playwright 1920×1080 golden snapshots.
- [**Localhost ECP Control Bridge & Automation**](./docs/ecp.md) — opt-in `127.0.0.1`-only ECP HTTP bridge, endpoint & XML schema reference, live registry & `fwbeacons`, `:8085`-compatible dev-console streaming, mock `/plugin_install` reload hook, deep-linking / `Input` plumbing, and screenshot capture workflows.
- [**Headless Native Hermes PC/CI Compatibility Runner**](./docs/hermes.md) — optional `hermesc` `.hbc` bytecode compilation checks (`rsg-web hermes check`, `hermesCheck` Vite hook) and headless native `hermes` smoke/integration execution (`rsg-web hermes run`) enforcing Roku OS 16.0.4 global boundaries in CI without vendoring proprietary firmware.

## Scope & Non-Goals

`rsg-web` is a **local web renderer and UI preview harness** for RSG 2.0 SolidJS TypeScript applications. It is **not** a hardware or OS emulator.

- **Clean-room & trademark-safe:** Does not bundle or extract proprietary OS binaries, firmware, artwork, or built-in system font outlines. The optional Hermes PC/CI runner invokes consumer-provided or open-source `hermesc` / `hermes` CLI binaries only.
- **Dependencies:** Relies strictly on the MIT-licensed `@roku-sdk/*` packages published on npm and the consumer application's own assets and fonts.
- **Out of scope:** BrightScript execution, proprietary firmware emulation, DRM video playback, and firmware-private APIs.

## Roadmap

See [ROADMAP.md](./ROADMAP.md) for the phased delivery plan (Phases 0–21 complete, with Phases 14–18 and 20–21 hardware-validated against Roku OS 16.0.4).

## License

MIT — see [LICENSE](./LICENSE).
