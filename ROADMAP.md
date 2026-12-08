# Roadmap

Target SDK baseline: `@roku-sdk/*` `2.20.0`.

## Phase 0 — Foundation & Bootstrapping (Current)

Goal: Verify the end-to-end compilation and renderer seam with a runnable browser preview and automated tests.

- [x] Monorepo structure (`@rsg-web/core`, `@rsg-web/vite-plugin`, `examples/hello-rsg`) with TypeScript ESM, pnpm workspaces, and Vitest + happy-dom
- [x] `@rsg-web/vite-plugin`: `babel-preset-solid` (`generate: "universal"`, `moduleName: "@roku-sdk/solid"`), raw TSX compilation for `@roku-sdk/*`, `.xml`/`.brs` stubs, `pkg:/` asset resolution, and `__DEV__` injection (no Hermes-only transforms)
- [x] `@rsg-web/core` plumbing: `registerInternStringApi`, `registerTransactionApi`, `registerPreCommitHook`, `makeStructuredDataHandler` (incoming/outgoing), `makeSolidRenderer`, `NodeFieldChangeEvent` dispatch
- [x] Scaled 1920×1080 TV stage with `ResizeObserver` and DevTools-friendly `data-rsg-node` / `data-rsg-id` attributes
- [x] Basic `group`, `rectangle`, `label`, non-visual metadata node separation, `0xRRGGBBAA` color conversion, keyboard bridge skeleton, and initial runtime shims (`DeviceInfo`, `Registry`, `AppInfo`, `hasFeature`)
- [x] Runnable `examples/hello-rsg` using real `@roku-sdk/solid`, `@roku-sdk/components`, and `@roku-sdk/navigation`

## Phase 1 — Core Visuals & Focus

Goal: High-fidelity rendering and interaction for the core RSG 2.0 UI primitives used across production screens.

- [ ] Core visual nodes: `group`, `rectangle`, `label`, `font` (passed as node-ref prop + custom `@font-face` loading)
- [ ] `poster`: `loadDisplayMode` (`noScale`, `scaleToFit`, `scaleToFill`, `scaleToZoom`), `onLoadStatus` dispatch, and `blendColor` tinting (CSS `mask-image` / canvas fallback for white PNG icons)
- [ ] `effect`: uniform and 4-corner `borderRadius`, `borderWidth` + `borderPadding` drawn outside the content box, `borderColor`, `linear` and `radial` gradients — ensuring `<effect>` never clips child nodes
- [ ] `label` & `scrollingLabel`: auto-sizing when `width=0`/`height=0`, `horizAlign`/`vertAlign`, `wrap`, `numLines`/`maxLines`, `ellipsizeOnBoundary`, `onIsTextEllipsized`, marquee scrolling
- [ ] Full `RootFocusBoundary` / `FocusBoundary` / `ModalBoundary` keyboard bridge (`handledKeys`, `focusActive` pause while modal dialogs are open, key repeat/release semantics)
- [ ] Complete runtime shims: `Registry` (`localStorage`), configurable `DeviceInfo` (FHD OpenGL OS 16 defaults + presets), `AppInfo`, `hasFeature`, `useUiResolution`
- [ ] `audio` + `contentNode` backed by Web Audio / `HTMLAudioElement` with `onState` events
- [ ] `StandardDialog` (+ `stdDlg*` areas/items) and `StandardKeyboardDialog` rendered as accessible HTML overlays (`onButtonSelected`, `onText`, `onWasClosed`)

## Phase 2 — Layout, Motion & Dev UX

Goal: Layout containers, SceneGraph animation engine, and developer-friendly preview tooling.

- [ ] `LayoutGroup`: horizontal/vertical item spacing, `horizAlignment`/`vertAlignment` relative to the `translation` anchor point, `addItemSpacingAfterChild`
- [ ] `MaskGroup` and `BoundingTracker` (live bounding-rect reporting)
- [ ] Animation runtime: `Animation`, `SequentialAnimation`, `ParallelAnimation` + `FloatFieldInterpolator`, `Vector2DFieldInterpolator`, `ColorFieldInterpolator` (HSV interpolation) targeting `id.field` strings, plus imperative `start`/`stop`/`pause`/`finish` refs and `onState` events
- [ ] Preview HUD / Inspector overlay: on-screen virtual remote control, live focus ring toggle, SceneGraph tree inspector, device profile switcher
- [ ] Optional Vite CORS dev proxy helper for previewing apps that fetch remote JSON/media endpoints

## Phase 3 — Text Fidelity & Ecosystem

Goal: Production-grade text measurement, ecosystem package verification, automated visual testing, and public release.

- [ ] High-fidelity text wrapping and ellipsization aligned with `@roku-sdk/text-layout`
- [ ] Verification suite against `@roku-sdk/flex-grid` and `@roku-sdk/slideshow`
- [ ] Automated Playwright visual regression harness for golden 1920×1080 snapshots
- [ ] CI pipeline, changelog automation, and npm publishing for `@rsg-web/core` and `@rsg-web/vite-plugin`
