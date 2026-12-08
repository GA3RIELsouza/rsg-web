# Changelog

All notable changes to `rsg-web` (`@rsg-web/core` and `@rsg-web/vite-plugin`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **@rsg-web/core**
  - Dev HUD upgrades (`hud.ts`, `stage.ts`, `treeApi.ts`, `runtime/shims.ts`):
    - Click-to-inspect stage node picker (`Pick Node` toggle, live hover bounds overlay in stage coordinates, click interception, `Escape` cancel, and tree/props selection).
    - Dynamic `1080p` FHD (`1920×1080`) ↔ `720p` HD (`1280×720`) stage resolution switcher (`stage.setResolution`, `hud.setResolution`, `updateRuntimeResolution`) updating `data-rsg-stage`, scaling, `DeviceInfo` (`videoMode`, `displaySize`, `uiResolution`, `setUIResolutionChangeHandler`), and triggering `host.resyncAll()`.
    - Live transaction/commit counter badge (`host.getStats()` tracking total commits, last batch ops, dirty nodes, and total node count) refreshed via `host.onCommit`.
  - `<MultiStyleLabel>` (`multiStyleLabel.ts`): safe inline markup tag parsing against `drawingStyles` (`fontSize`, `fontUri`, `color`, plus `default` fallback) without `innerHTML`, per-span font/color resolution, wrapping, `numLines`/`maxLines`, `horizAlign`/`vertAlign`, `ellipsizeOnBoundary`/`ellipsisText`, `onIsTextEllipsized`, and auto-sized `measuredTextBounds` for `LayoutGroup` & `BoundingTracker`.
  - `<BusySpinner>` & `<BlendedBusySpinner>` (`busySpinner.ts`): clean-room rotating CSS ring fallback, custom `uri` / `poster` node-ref support, `blendColor` CSS mask tinting, and `spinInterval`/`clockwise`/`control`/`visible` animation lifecycle.
  - `<ScrollableText>` (`scrollableText.ts`): clipped vertical text viewport with automatic scrollbar track/thumb, programmatic `scrollOffset` and helper APIs, mouse wheel scrolling, and focused D-pad `ArrowUp`/`ArrowDown` scrolling (paused while modal dialogs are open).
  - Non-DRM `<Video>` preview surface (`video.ts`): visual stage node backed by `HTMLVideoElement` with a clean-room styled preview placeholder overlay, `<contentNode>` prop/child resolution (`url`, `streamFormat`, `title`, `length`), `control` (`play`/`pause`/`resume`/`stop`/`prebuffer`/`replay`/`none`), `seek`, `mute`, `loop`, `enableUI`, and `state`/`position`/`duration` field-change dispatch.
  - Configurable `StageOptions.fontFamily` + `document.fonts` `loadingdone` auto-resync and clean-room Unicode fallbacks for private-use button glyph constants (`@roku-sdk/components/glyphs`).
- **@rsg-web/vite-plugin**
  - Opt-in, localhost-only ECP-compatible HTTP control bridge (`ecp` plugin option, `createEcpMiddleware`, and `@rsg-web/vite-plugin/client` `attachEcpBridge` SSE/POST browser relay): supports `POST /keypress/:key`, `POST /keydown/:key`, `POST /keyup/:key`, `POST /launch/dev` (deep-link query params), `GET /query/device-info`, `GET /query/active-app`, `GET /query/scenegraph` (clean-room XML or JSON), and `GET /query/screenshot` / `POST /screenshot` capture hooks (with optional clean-room SVG fallback), strictly rejecting non-loopback requests with `403`.
  - Zero-config local preview CLI (`rsg-web preview [entry]` via `@rsg-web/vite-plugin` `bin` and `@rsg-web/vite-plugin/preview`): auto-discovers entry files and `pkg:/` roots, serves a virtual HTML/TSX bootstrap honoring `@rsg-web/core/shims` load order with Dev HUD enabled, and supports `--port`, `--host`, `--entry`, `--pkg-root`, `--ecp`, `--cors-proxy`, `--open`, and `--help`.
- **Examples & Visual Regression**
  - Wired optional localhost ECP relay in `examples/hello-rsg` (`RSG_ECP` opt-out env flag, live `?scene=` switching via `POST /launch/dev?scene=...`).
  - Bundled SIL OFL `@fontsource/inter` in `examples/hello-rsg` for deterministic cross-OS text metrics and tightened Playwright `maxDiffPixelRatio` to `0.01`.
  - Added interactive `?scene=grid` (`@roku-sdk/flex-grid` with clipping, smooth scroll, and zoom-focus `gridEngineScaleTween`) and `?scene=slideshow` (`@roku-sdk/slideshow` with `DefaultChevrons` and `DefaultDotIndicator`) routes, expanded `?scene=showcase` with Phase 4 primitive panels, and extended Playwright 1920×1080 visual regression tests (5 specs, 9 golden snapshots).

## [0.1.0] - 2026-12-08

Initial public preview release covering Phases 0–3 targeting `@roku-sdk/*` `2.20.0`.

### Added

- **@rsg-web/core**
  - Browser DOM host (`mountRsgApp`, `createDomTreeHost`) implementing `TreeManipulationApi`, `preCommit` transaction batching, string interning, structured data bridges, and `NodeFieldChangeEvent` dispatch on a scaled 1920×1080 TV stage.
  - Visual & interactive primitives: `group`, `rectangle`, `poster` (`loadDisplayMode`, `blendColor`, `onLoadStatus`), `effect` (uniform and 4-corner `borderRadius`, non-clipping outer borders with `borderPadding`, linear/radial gradients), `font` (`FontFace` / `@font-face`, integer size truncation, system font presets), `scrollingLabel`, `audio` + `contentNode`, and accessible `StandardDialog` / `StandardKeyboardDialog` overlays.
  - High-fidelity text wrapping and ellipsization (`textLayout.ts`) backed by `@roku-sdk/text-layout` with Canvas 2D measurement + deterministic fallback, supporting `wrap`, `numLines`, `maxLines`, `lineSpacing`, `ellipsizeOnBoundary`, `wordBreakChars`, `leadingEllipsis`, `ellipsisText`, `truncateOnDelimiter`, `displayPartialLines`, `monospacedDigits`, `onIsTextEllipsized`, `onWrappedLines`, `<SimpleLabel>` origins, and accurate `LayoutGroup` / `BoundingTracker` multi-line label sizing.
  - Layout and motion engines: `LayoutGroup`, `MaskGroup` (with OpenGL device-profile gating), `BoundingTracker`, SceneGraph `Animation` / `SequentialAnimation` / `ParallelAnimation` + Float/Vector2D/Color (HSV) interpolators, and custom tween controllers (`gridTween`, `floatTween`, `tweenFloat`, `gridEngineScaleTween`, `slideshowTween`) verified against `@roku-sdk/flex-grid` and `@roku-sdk/slideshow`.
  - Developer experience: keyboard focus bridge (`createKeyboardFocusBridge`), runtime singleton shims (`Registry`, `DeviceInfo`, `AppInfo`, `LoggerAPI`, `Perfetto`, `hasFeature`), and collapsible `F12` Dev HUD / Inspector (`attachDevHud`).
- **@rsg-web/vite-plugin**
  - Universal SolidJS JSX compilation (`babel-preset-solid`, `moduleName: "@roku-sdk/solid"`), raw TSX compilation and `optimizeDeps.exclude` for `@roku-sdk/*`, singleton deduplication, `@rsg-web/core/shims` import-order hoisting, `.xml`/`.brs` stubs, `pkg:/` asset resolution, `{ uri, dimensions }` image modules, `__DEV__`/`__SIGNAL__` defines, and opt-in dev-server CORS proxy middleware (`corsProxy` + `@rsg-web/vite-plugin/client`).
- **Verification & CI**
  - Vitest (`happy-dom`) unit & ecosystem integration suites covering `@roku-sdk/flex-grid`, `@roku-sdk/slideshow`, and `@roku-sdk/text-layout`.
  - Automated Playwright 1920×1080 visual regression harness (`pnpm test:visual`) with clean-room showcase scenes (`?scene=showcase`, `?scene=dialog`).
  - GitHub Actions CI (`.github/workflows/ci.yml`) and tag-triggered npm release workflow (`.github/workflows/release.yml`).
