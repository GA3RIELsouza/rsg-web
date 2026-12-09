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
    Shims["Runtime Singleton Shims\n(Registry, DeviceInfo, AppInfo, hasFeature)"]

    App --> Vite --> Solid --> Core --> Stage
    Focus --> App
    Shims --> App
```

### Packages

| Package | Purpose |
| --- | --- |
| [`packages/core`](./packages/core) (`@rsg-web/core`) | Browser DOM renderer implementing `TreeManipulationApi`, transaction/interner/StructuredData plumbing, scaled 1920×1080 / 1280×720 TV stage, `@roku-sdk/text-layout`-aligned text wrapping/ellipsization, `LayoutGroup` / `MaskGroup` / `BoundingTracker` / animation & tween runtimes, input-safe keyboard focus bridge (`ignoreEditableTargets`, `KeyboardEvent.repeat` handling, `onKeyAttempt`), clean-room stage PNG/SVG screenshot capture (`captureStageScreenshot`, `downloadStageScreenshot`), in-stage Error Overlay (`ErrorBoundary` + Retry/Reload), structured runtime diagnostics collector (unimplemented SceneGraph tags, failed `<Poster>`/`<Font>` loads, unsupported runtime singletons), tabbed collapsible Dev HUD / Debugging Suite (`attachDevHud` with Inspector tree search/`runtimeFields`/quick actions, Focus & Input Debugger, Registry Inspector, Diagnostics tab with live warning badges and click-to-inspect navigation, press-and-hold D-pad virtual remote, collapsible Deep-Link & Input tester, toggleable 90%/93% TV Safe-Area Guides, one-click Save PNG, shortcut cheat sheet, click-to-inspect node picker, `720p`/`1080p` resolution switcher, commit counter, and HMR state preservation), runtime singleton shims (`Registry`, `DeviceInfo`, `AppInfo`, `Input`, `LaunchConfig`, `SignalBeacon`, `AppManager`, `ChannelStore`), and Vitest consumer testing utilities (`@rsg-web/core/testing`). |
| [`packages/vite-plugin`](./packages/vite-plugin) (`@rsg-web/vite-plugin`) | Vite plugin compiling universal SolidJS JSX (`moduleName: "@roku-sdk/solid"`), transforming raw TSX in `@roku-sdk/*`, hoisting `@rsg-web/core/shims`, auto-parsing RSG `manifest` (`virtual:rsg-web/manifest` + icon serving), stubbing `.xml`/`.brs` imports, mapping `pkg:/` assets, defining `__DEV__` / `__SIGNAL__`, providing an opt-in dev-server CORS proxy (`corsProxy`), an opt-in localhost-only ECP-compatible HTTP control bridge (`ecp` with optional dedicated `127.0.0.1` port + `attachEcpBridge`), the zero-config `rsg-web preview` CLI (with `--css` custom stylesheet injection, `tsconfig.json` path aliases, deep-link/input plumbing, and stateful HMR), and the `rsg-web init` project scaffolding CLI (`vite.config.ts`, `vitest.config.ts`, `preview.html`, `src/preview.tsx`, `src/rsg-web-env.d.ts`, and optional `--playwright` visual regression setup). |
| [`examples/hello-rsg`](./examples/hello-rsg) | Minimal runnable RSG 2.0 SolidJS app using real `@roku-sdk/solid`, `@roku-sdk/components`, and `@roku-sdk/navigation`, plus `?scene=showcase`, `?scene=dialog`, `?scene=grid`, and `?scene=slideshow` visual verification routes with bundled SIL OFL Inter font metrics. |

## Quickstart

Requires **Node.js 20+** and **pnpm**.

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test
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
```

`rsg-web preview` automatically reads your project's `manifest` (`AppInfo`, `getManifestValue`, default `720p`/`1080p` stage resolution, and `/query/icon/dev`), resolves `tsconfig.json` `paths` / `baseUrl` aliases, enables stateful HMR preserving Dev HUD state, and renders an in-stage Error Overlay on crashes. When `--ecp` / `--ecp-port 8060` (or `rsgWebPlugin({ ecp: { port: 8060 } })`) is enabled on localhost, standard ECP `curl`/automation calls work against the active preview tab with strict wire-format parity (`text/xml; charset="utf-8"`, empty bodies on `POST`/errors, and `404` on unknown `/query/*` routes):

```bash
curl -X POST http://127.0.0.1:5173/keypress/Right
curl -X POST http://127.0.0.1:5173/keypress/Select
curl -X POST "http://127.0.0.1:5173/launch/dev?scene=showcase"
curl -X POST "http://127.0.0.1:5173/input?contentId=ep-1"
curl http://127.0.0.1:5173/query/device-info
curl http://127.0.0.1:5173/query/active-app
curl http://127.0.0.1:5173/query/app-ui
curl http://127.0.0.1:5173/query/media-player
# Hardware-compatible dev screenshot workflow (or use /__rsg_ecp/screenshot?format=png|jpeg|svg):
curl -X POST -F "mysubmit=Screenshot" http://127.0.0.1:5173/plugin_inspect
curl http://127.0.0.1:5173/pkgs/dev.jpg -o stage.jpg
```

To update Playwright golden 1920×1080 snapshots after intentional visual changes, run `pnpm test:visual:update`.

## Documentation

- [**Onboarding an Existing RSG 2.0 Repository**](./docs/existing-app.md) — zero-config `rsg-web preview` (including `--css`), `rsg-web init` scaffolding, custom `vite.config.ts`, `manifest` parsing, `pkg:/` assets, `tsconfig` path aliases, custom fonts, CORS proxy for live APIs, runtime singleton overrides, stateful HMR, and Dev HUD tips.
- [**Automated Unit & Visual Regression Testing**](./docs/testing.md) — Vitest + `happy-dom` setup, `@rsg-web/core/testing` (`renderRsg`, `pressRemoteKey`, `findByRsgId`, `findByRsgText`, `waitForTransaction`, `cleanupRsg`), and Playwright 1920×1080 golden snapshots.
- [**Localhost ECP Control Bridge & Automation**](./docs/ecp.md) — opt-in `127.0.0.1`-only ECP HTTP bridge, endpoint & XML schema reference, deep-linking / `Input` plumbing, and screenshot capture workflows.

## Scope & Non-Goals

`rsg-web` is a **local web renderer and UI preview harness** for RSG 2.0 SolidJS TypeScript applications. It is **not** a hardware or OS emulator.

- **Clean-room & trademark-safe:** Does not bundle or extract proprietary OS binaries, firmware, artwork, or built-in system font outlines.
- **Dependencies:** Relies strictly on the MIT-licensed `@roku-sdk/*` packages published on npm and the consumer application's own assets and fonts.
- **Out of scope:** BrightScript execution, `.hbc` / Hermes bytecode lowering, DRM video playback, and firmware-private APIs.

## Roadmap

See [ROADMAP.md](./ROADMAP.md) for the phased delivery plan (Phases 0–13 complete; `v0.1.0` public release next).

## License

MIT — see [LICENSE](./LICENSE).
