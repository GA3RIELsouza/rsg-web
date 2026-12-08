# Changelog

All notable changes to `rsg-web` (`@rsg-web/core` and `@rsg-web/vite-plugin`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
