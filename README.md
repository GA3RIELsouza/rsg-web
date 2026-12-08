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
| [`packages/core`](./packages/core) (`@rsg-web/core`) | Browser DOM renderer implementing `TreeManipulationApi`, transaction/interner/StructuredData plumbing, scaled 1920×1080 stage, `LayoutGroup` / `MaskGroup` / `BoundingTracker` / animation runtime, keyboard focus bridge, collapsible Dev HUD / Inspector (`attachDevHud`), and runtime singleton shims. |
| [`packages/vite-plugin`](./packages/vite-plugin) (`@rsg-web/vite-plugin`) | Vite plugin compiling universal SolidJS JSX (`moduleName: "@roku-sdk/solid"`), transforming raw TSX in `@roku-sdk/*`, stubbing `.xml`/`.brs` imports, mapping `pkg:/` assets, defining `__DEV__`, and offering an opt-in dev-server CORS proxy (`corsProxy` + `@rsg-web/vite-plugin/client`). |
| [`examples/hello-rsg`](./examples/hello-rsg) | Minimal runnable RSG 2.0 SolidJS app using real `@roku-sdk/solid`, `@roku-sdk/components`, and `@roku-sdk/navigation`. |

## Quickstart

Requires **Node.js 20+** and **pnpm**.

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm dev
```

Open `http://localhost:5173` and use `ArrowLeft` / `ArrowRight` to move focus, `Enter` (`OK`) to select a card, and `F12` (or the floating pill button) to toggle the Dev HUD / Inspector overlay.

## Scope & Non-Goals

`rsg-web` is a **local web renderer and UI preview harness** for RSG 2.0 SolidJS TypeScript applications. It is **not** a hardware or OS emulator.

- **Clean-room & trademark-safe:** Does not bundle or extract proprietary OS binaries, firmware, artwork, or built-in system font outlines.
- **Dependencies:** Relies strictly on the MIT-licensed `@roku-sdk/*` packages published on npm and the consumer application's own assets and fonts.
- **Out of scope:** BrightScript execution, `.hbc` / Hermes bytecode lowering, DRM video playback, and firmware-private APIs.

## Roadmap

See [ROADMAP.md](./ROADMAP.md) for the phased delivery plan (Phases 0–3).

## License

MIT — see [LICENSE](./LICENSE).
