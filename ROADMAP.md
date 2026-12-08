# Roadmap

Target SDK baseline: `@roku-sdk/*` `2.20.0`.

## Phase 0 — Foundation & Bootstrapping (Complete)

Goal: Verify the end-to-end compilation and renderer seam with a runnable browser preview and automated tests.

- [x] Monorepo structure (`@rsg-web/core`, `@rsg-web/vite-plugin`, `examples/hello-rsg`) with TypeScript ESM, pnpm workspaces, and Vitest + happy-dom
- [x] `@rsg-web/vite-plugin`: `babel-preset-solid` (`generate: "universal"`, `moduleName: "@roku-sdk/solid"`), raw TSX compilation for `@roku-sdk/*`, `.xml`/`.brs` stubs, `pkg:/` asset resolution, `{ uri, dimensions }` image modules, and `__DEV__` injection (no Hermes-only transforms)
- [x] `@rsg-web/core` plumbing: `registerInternStringApi`, `registerTransactionApi`, `registerPreCommitHook`, `makeStructuredDataHandler` (incoming/outgoing), `makeSolidRenderer`, `NodeFieldChangeEvent` dispatch
- [x] Scaled 1920×1080 TV stage with `ResizeObserver` and DevTools-friendly `data-rsg-node` / `data-rsg-id` attributes
- [x] Runnable `examples/hello-rsg` using real `@roku-sdk/solid`, `@roku-sdk/components`, and `@roku-sdk/navigation`

## Phase 1 — Core Visuals & Focus (Complete)

Goal: High-fidelity rendering and interaction for the core RSG 2.0 UI primitives used across production screens.

- [x] Core visual nodes: `group`, `rectangle`, `label`, `font` (passed as node-ref prop + dynamic `@font-face` / `FontFace` loading, integer size truncation, system font fallbacks)
- [x] Subtree visibility fidelity: `visible={false}` hides the entire subtree without descendants leaking through
- [x] `poster`: `loadDisplayMode` (`noScale`, `scaleToFit`, `scaleToFill`, `scaleToZoom`), `onLoadStatus` / bitmap dimension dispatch, and `blendColor` tinting via CSS mask layers
- [x] `effect`: uniform and 4-corner `borderRadius`, `borderWidth` + `borderPadding` drawn outside the content box, `borderColor`, `linear` and `radial` gradients, reactive metadata re-sync — without clipping child nodes
- [x] `label` & `scrollingLabel`: auto-sizing when `width=0`/`height=0`, `horizAlign`/`vertAlign`, single-line ellipsis, `wrap`, `numLines`/`maxLines`, marquee scrolling (`maxWidth`, `scrollSpeed`, `repeatCount`)
- [x] `RootFocusBoundary` / `FocusBoundary` / `ModalBoundary` keyboard bridge (`handledKeys`, `onModalOpenChange` hook to pause `focusActive` while native modal dialogs are open)
- [x] Runtime shims: `Registry` (`localStorage`), configurable `DeviceInfo` (FHD OpenGL OS 16 defaults), `AppInfo`, `LoggerAPI`, `hasFeature`
- [x] `audio` + `contentNode` backed by `HTMLAudioElement` with `onState` events
- [x] `StandardDialog` (+ `stdDlg*` areas/items, `rsgPalette`) and `StandardKeyboardDialog` rendered as accessible keyboard-navigable HTML overlays (`onButtonSelected`, `onText`, `onWasClosed`)

## Phase 2 — Layout, Motion & Dev UX (Complete)

Goal: Layout containers, SceneGraph animation engine, and developer-friendly preview tooling.

- [x] Animation runtime: `Animation`, `SequentialAnimation`, `ParallelAnimation` + `FloatFieldInterpolator`, `Vector2DFieldInterpolator`, `ColorFieldInterpolator` (HSV interpolation) targeting `id.field` strings, `control` (`start`/`stop`/`pause`/`resume`/`finish`), and `onState` events
- [x] `LayoutGroup`: horizontal/vertical item spacing, `horizAlignment`/`vertAlignment` relative to the `translation` anchor point, `addItemSpacingAfterChild`, nested `LayoutGroup` support, and reactive re-layout on visibility/resize/mount changes
- [x] `MaskGroup` (CSS alpha masking with OpenGL device-profile gating + bitmap dimension dispatch) and `BoundingTracker` (live bounding-rect reporting scaled back to 1920×1080 stage coordinates)
- [x] Preview HUD / Inspector overlay (`attachDevHud` / `mountRsgApp(..., { hud: true })`): collapsible (`F12` / floating pill outside stage) on-screen virtual remote, live focus-bounds overlay toggle, SceneGraph tree & props inspector, and device profile switcher
- [x] Optional Vite CORS dev proxy helper (`corsProxy` option in `@rsg-web/vite-plugin` + `@rsg-web/vite-plugin/client` browser fetch helper) for previewing apps that fetch remote JSON/media endpoints

## Phase 3 — Text Fidelity & Ecosystem (Complete)

Goal: Production-grade text measurement, ecosystem package verification, automated visual testing, and public release.

- [x] High-fidelity text wrapping and ellipsization aligned with `@roku-sdk/text-layout` (`textLayout.ts`, `onIsTextEllipsized`, `onWrappedLines`, `<SimpleLabel>` origins, and wrapped multi-line measurement in `LayoutGroup` & `BoundingTracker`)
- [x] Verification suite against `@roku-sdk/flex-grid` and `@roku-sdk/slideshow` (including custom tween metadata controllers, pooled node reparenting, and `__SIGNAL__` / `optimizeDeps` plugin support)
- [x] Automated Playwright visual regression harness for golden 1920×1080 snapshots (`pnpm test:visual` + clean-room showcase & dialog scenes)
- [x] CI pipeline (`.github/workflows/ci.yml`), tag release workflow (`.github/workflows/release.yml`), `CHANGELOG.md`, and npm publish metadata for `@rsg-web/core` and `@rsg-web/vite-plugin`
