# Changelog

All notable changes to `rsg-web` (`@rsg-web/core` and `@rsg-web/vite-plugin`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **@rsg-web/core**
  - **Consumer Testing Utilities (`@rsg-web/core/testing`, Phase 9):**
    - Added public `@rsg-web/core/testing` subpath export (`packages/core/src/testing.ts` → `dist/testing.js` + `dist/testing.d.ts`) providing `renderRsg`, `pressRemoteKey`, `findByRsgId`, `queryByRsgId`, `findByRsgText`, `queryByRsgText`, `findAllByRsgText`, `queryAllByRsgText`, `waitForTransaction`, and `cleanupRsg` with full TypeScript types.
    - `renderRsg` automatically manages containers, wires `createKeyboardFocusBridge` + modal `focusActive` pause, defaults `errorOverlay: false` so render crashes fail assertions cleanly, awaits the initial SceneGraph transaction, and returns bound query/key/focus helpers (`pressKey`, `findById`, `findByText`, `getFocusedNode`, `unmount`).
    - Added Vitest (`happy-dom`) coverage in `packages/core/test/testing.test.tsx` and end-to-end `@roku-sdk/navigation` `RootFocusBoundary` tests in `examples/hello-rsg/test/app.test.tsx`.
  - **Dev HUD Debugging Suite & Keyboard Bridge Input Safety (Phase 8):**
    - Updated `createKeyboardFocusBridge` (`input/focusBridge.ts`) to ignore editable targets (`<input>`, `<textarea>`, `<select>`, and `[contenteditable]` hosts/descendants) by default (`ignoreEditableTargets?: boolean`, default `true`), exported `DEFAULT_KEY_MAP`, and added inspection/event-stream hooks (`getFocusActive`, `getHandledKeys`, `getKeyMap`, `onKeyAttempt` emitting `handled` / `blocked_focus_inactive` / `unhandled_key` records).
    - Exposed `getRuntimeRegistry()` from `runtime/shims.ts` for uniform browser (`localStorage`) and in-memory fallback registry inspection.
    - Split Dev HUD into modular panels under `packages/core/src/hud/` (`Inspector`, `Focus`, and `Registry` tabs with backward-compatible `activeTab` persistence in `hud.getState()` / `hud.restoreState()`), plus a collapsible desktop-to-remote **Keyboard Shortcuts** cheat sheet.
    - Added **Focus & Input Debugger** tab displaying live `focusActive` badge, current `handledKeys` map, clickable focused ancestor chain breadcrumbs, and a 50-entry timestamped remote key-event stream with Clear control.
    - Added **Registry Inspector** tab to list sections/keys, live-edit values inline, add new `(section, key, value)` entries, delete keys, clear individual sections, or clear the entire registry without leaking keystrokes to the app.
    - Upgraded **Node Inspector** with live case-insensitive SceneGraph tree search/filter (by tag, `id`, or `text`, preserving ancestor chains and match counts), a dedicated `Runtime Fields:` section displaying `HostNode.runtimeFields` (Poster `loadStatus`/bitmap dimensions, Video/Audio `state`/`position`/`duration`), and quick actions to toggle `visible` (with `host.resyncAll()`) and copy the readable root-to-node path.
  - **Real-app onboarding, Error Overlay, HMR & runtime singletons (Phase 7):**
    - Updated `createAppInfoShim` and `RuntimeShimOptions` (`manifest`, `launchParams`) to populate `AppInfo` (`title`, `subtitle`, `version` from `major_version`/`minor_version`/`build_version`) and `getManifestValue(key)` returning `string | null`.
    - Added clean-room browser shims for `Input` (`dispatchRuntimeInput`, `dispatchRuntimeVoiceInput`, `getLastVoiceInputStatus`), `LaunchConfig` (`dispatchRuntimeLaunchParams`), `SignalBeacon`, `AppManager`, and read-only `ChannelStore`, plus actionable error guidance for unknown singletons referencing `runtime.singletons`.
    - Added opt-in-by-default (`errorOverlay?: boolean`, default `true`) in-stage Error Overlay (`errorOverlay.ts`) wrapped around the mounted tree via SolidJS `ErrorBoundary` plus scoped window error/rejection capture, displaying error name, message, stack trace, and **Retry** / **Reload** controls with clean disposal.
    - Added Dev HUD state snapshot/restore (`hud.getState()`, `hud.restoreState()`, `initialState`) and reusable HMR helpers (`mountRsgAppWithHmr`, `captureHudState`, `applyHudStateToMountOptions`) preserving open drawer, resolution, device profile, and focus-bounds overlay across remounts.
  - Recorded emitted `HostNode.runtimeFields` inside `DomTreeHost.dispatchFieldChange` (`loadStatus`, `bitmapWidth`, `bitmapHeight`, `state`, `position`, `duration`) even when fields are unobserved, powering live ECP `/query/app-ui`, `/query/media-player`, and `/query/r2d2-bitmaps` inspection.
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
  - **Real-app onboarding, dedicated ECP port & stateful HMR (Phase 7):**
    - Added RSG `manifest` parser (`manifest.ts`: `parseRsgManifest`, `discoverRsgManifest`, `resolveManifestIconPath`) wired into `rsgWebPlugin` (`virtual:rsg-web/manifest`, `manifestPath` option, automatic `GET /query/icon/dev` icon serving from `mm_icon_focus_fhd` / `mm_icon_focus_hd`) and `rsg-web preview` (`AppInfo`, `ui_resolutions` stage default, HTML `<title>`).
    - Added JSONC `tsconfig.json` path alias & `baseUrl` loader (`tsconfigPaths.ts`: `loadTsconfigAliases` with `extends` support) in `rsg-web preview` plus `--resolution <720p|1080p>`, `--title <name>`, and `--ecp-port <number>` CLI flags.
    - Added strictly `127.0.0.1`-only dedicated ECP HTTP server (`ecp: { port }`, `startDedicatedEcpServer`, `--ecp-port 8060`) sharing the exact same `createEcpMiddleware` instance and closing cleanly on Vite shutdown.
    - Wired end-to-end deep-link & input plumbing (`window.location.search` -> `launchParams`, `POST /launch/dev?...`, and `POST /input?...` -> reactive `inputParams` + `Input` runtime singleton + `rsg:ecp-input`) and stateful `import.meta.hot` HMR remounting preserving Dev HUD state in `rsg-web preview`.
  - **Strict ECP wire-format parity (Phase 6):** Upgraded the opt-in, localhost-only ECP HTTP control bridge (`ecp` plugin option, `createEcpMiddleware`, and `@rsg-web/vite-plugin/client` `attachEcpBridge`) to match standard ECP `:8060` HTTP wire conventions 1:1 with clean-room `rsg-web` metadata:
    - Exact headers & status codes: `Content-Type: text/xml; charset="utf-8"` + `Cache-Control: no-cache`, `<?xml version="1.0" encoding="UTF-8" ?>`, unconditional XML ignoring `Accept: application/json` by default (`?format=json` remains available for local tooling, or set `devExtensions: true`), empty bodies on `POST` actions and `400`/`404` responses, and `404` on unknown `/query/*` routes and wrong HTTP methods (never falling through to Vite's SPA `index.html`).
    - Full endpoint & schema parity: expanded clean-room `GET /query/device-info`, `GET /query/apps`, `GET /query/active-app` (`ui-location="dev"`), `GET /query/icon/:appId` (`image/png` / `404`), `GET /query/app-ui` (PascalCase SceneGraph class tags, brace `bounds`/`translation`, `#rrggbbaa` colors, `loadStatus`, per-tag sibling `index`), `GET /query/sgnodes/all`, `/roots`, `/nodes` (`202` when `node-id` missing), `GET /query/media-player` (wired to live `<Video>`/`<Audio>` state), `GET /query/chanperf`, `GET /query/r2d2-bitmaps`, `GET /query/tv-channels`, `GET /query/tv-active-channel`, `GET /query/fwbeacons`, `GET /query/graphics-frame-rate`, `GET /query/registry/:appId`, `POST /input`, and app-ID validation on `POST /launch/:appId`.
    - Localhost screenshot workflows: `POST /plugin_inspect` + `GET /pkgs/dev.jpg` / `GET /pkgs/dev.png` (Canvas JPEG/PNG raster snapshot with SVG fallback) and `/__rsg_ecp/screenshot` without colliding with strict `:8060` `/query/*` `404` rules, plus opt-in `devExtensions: true` for `/query/scenegraph`, `/query/screenshot`, and `POST /screenshot`.
  - Zero-config local preview CLI (`rsg-web preview [entry]` via `@rsg-web/vite-plugin` `bin` and `@rsg-web/vite-plugin/preview`): auto-discovers entry files and `pkg:/` roots, serves a virtual HTML/TSX bootstrap honoring `@rsg-web/core/shims` load order with Dev HUD enabled, and supports `--port`, `--host`, `--entry`, `--pkg-root`, `--ecp`, `--cors-proxy`, `--open`, and `--help`.
- **Documentation (Phase 9)**
  - Added dedicated clean-room onboarding and workflow guides: `docs/existing-app.md` (zero-config CLI, custom Vite config, `manifest`, `pkg:/` assets, `tsconfig` aliases, fonts, CORS proxy, runtime overrides, Error Overlay, HMR, and Dev HUD tips), `docs/testing.md` (Vitest + `happy-dom`, `@rsg-web/core/testing`, and Playwright 1920×1080 visual regression), and `docs/ecp.md` (localhost-only ECP bridge, endpoints, deep-linking, and screenshot capture).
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
