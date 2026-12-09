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

## Phase 4 — Remaining Primitives & Visual Ecosystem Coverage (Complete)

Goal: Complete the remaining UI primitives used across production RSG 2.0 apps and make cross-OS Playwright visual coverage rock-solid.

- [x] `<MultiStyleLabel>` (`drawingStyles` markup tag parsing, per-span font/color styling, wrapping & alignment)
- [x] `<BusySpinner>` / `<BlendedBusySpinner>` (rotating poster/indicator animation & visibility/control lifecycle) and `<ScrollableText>` (vertical scroll offset, clipping, and D-pad up/down scrolling)
- [x] Non-DRM `<Video>` preview surface (HTML5 `<video>` + clean-room placeholder mode emitting `state`, `position`, `duration`, `control` lifecycle)
- [x] Interactive `?scene=grid` (`@roku-sdk/flex-grid`, including clipping, smooth scroll & zoom-focus) and `?scene=slideshow` (`@roku-sdk/slideshow`, with chevrons & dot indicators) routes in `examples/hello-rsg` + Playwright visual regression coverage
- [x] Clean-room bundled SIL OFL font in `examples/hello-rsg` visual harness for OS-independent Windows/macOS/Linux CI golden snapshots (tightening `maxDiffPixelRatio`)

## Phase 5 — DevEx, HUD Upgrades & ECP-Compatible Local Control Bridge (Complete)

Goal: Best-in-class local development workflow and `curl`/automation interoperability before cutting `v0.1.0`.

- [x] Opt-in, localhost-only **ECP-compatible HTTP control middleware** in `@rsg-web/vite-plugin` (clean-room protocol bridge using neutral `rsg-web` identifiers): `POST /keypress/:key`, `POST /keydown/:key`, `POST /keyup/:key`, `POST /launch/dev` (deep-link query params), `GET /query/device-info`, `GET /query/active-app`, `GET /query/scenegraph`, and stage screenshot capture hook via browser relay
- [x] Dev HUD upgrades: click-to-inspect stage node picker, `720p` HD vs `1080p` FHD resolution switcher, and live transaction/commit counter
- [x] Zero-config local preview starter / CLI (`rsg-web preview`) for existing RSG 2.0 repositories

## Phase 6 — Strict ECP Wire-Format Parity (Complete)

Goal: Make the opt-in localhost ECP bridge 100% drop-in compatible at the HTTP header, route, status code, and XML schema level with existing device automation scripts and tooling (strictly clean-room with neutral `rsg-web` metadata values).

- [x] `GET /query/app-ui`: return standard `<app-ui><status>OK</status><topscreen><plugin id="dev" name="..." /><screen type="SGScreen" focused="...">...</screen></topscreen></app-ui>` XML serialized from the live `DomTreeHost` tree with SceneGraph node names (`Rectangle`, `Label`, `Poster`, `LayoutGroup`, `MaskGroup`, `Video`, `RenderableNode`), `bounds="{x, y, w, h}"`, `translation="{x, y}"`, `children`, `index`, `focused`, `focusable`, `color`, `uri`, `text`, and `loadStatus` attributes (plus `GET /query/sgnodes/all`, `/roots`, `/nodes` and opt-in `devExtensions` `/query/scenegraph`)
- [x] Exact ECP HTTP wire conventions: `Content-Type: text/xml; charset="utf-8"` + `Cache-Control: no-cache` on XML responses, `ui-location="dev"` on `<active-app><app ...>`, `GET /query/apps`, `GET /query/icon/:appId`, `POST /input`, `GET /query/media-player` (wired to live `<Video>`/`<Audio>` runtime fields), telemetry endpoints (`chanperf`, `r2d2-bitmaps`, `tv-channels`, `tv-active-channel`, `fwbeacons`, `graphics-frame-rate`, `registry/:appId`), empty bodies on `POST` key/launch/input and `400`/`404` responses, and `404` on unknown `/query/*` endpoints instead of falling through to Vite's SPA `index.html`
- [x] Complete clean-room `<device-info>` XML schema parity (neutral `rsg-web` values covering standard device/display/capability tags such as `<is-tv>`, `<is-stick>`, `<screen-size>`, `<ui-resolution>`, `<power-mode>`, `<supports-ethernet>`, `<developer-enabled>`, `<software-version>`, `<software-build>`, `<locale>`, `<country>`, `<language>`, `<time-zone>`, `<uptime>`)
- [x] Strict ECP mode by default (unconditional XML ignoring `Accept: application/json`, explicit `?format=json` query helper, and opt-in `devExtensions: true` for `/query/scenegraph`, `/query/screenshot`, `POST /screenshot`, and `Accept: application/json`)
- [x] Localhost-only hardware-compatible screenshot capture parity (`POST /plugin_inspect` + `GET /pkgs/dev.jpg` / `GET /pkgs/dev.png` with Canvas JPEG/PNG rasterization + SVG fallback, plus `/__rsg_ecp/screenshot`) without colliding with strict `:8060` `/query/*` `404` rules
- [x] Wire-format parity test suite verifying exact status codes, headers, XML element/attribute schemas, unknown-route `404` handling, and loopback `403` enforcement

## Phase 7 — Real-App Onboarding, HMR & Runtime Resilience (Complete)

Goal: Make dropping `rsg-web` into any real-world RSG 2.0 repository work cleanly out of the box with fast HMR, readable error recovery, and zero-hack runtime/CLI defaults.

- [x] Automatic `manifest` parsing (`title`, `major_version`/`minor_version`/`build_version`, `ui_resolutions`, custom keys, and `mm_icon_focus_hd`/`fhd` for `/query/icon/dev`) wired into `AppInfo` and `AppInfo.getManifestValue()` in both `rsgWebPlugin` and `rsg-web preview`
- [x] `tsconfig.json` `paths` / `baseUrl` resolution in `rsg-web preview` (plus `--resolution 720p|1080p` and `--title` CLI flags) so production repos with path aliases run with zero custom Vite config
- [x] Dedicated localhost-only ECP HTTP port option (`--ecp-port 8060` / `ecp: { port: 8060 }`) backed by `createEcpMiddleware`, plus end-to-end deep-link & input plumbing (`URL` query params, `POST /launch/dev?...`, and `POST /input?...` wired into the mounted app root and `Input` runtime events)
- [x] Clean-room runtime singleton coverage: add safe shims for commonly accessed runtime singletons (`Input`, `LaunchConfig`, `SignalBeacon`, `AppManager`, read-only `ChannelStore` stub) with actionable diagnostic messages when an unsupported singleton is requested
- [x] In-stage Error Overlay & SolidJS error boundary in `mountRsgApp`: catch render, effect, and runtime errors and render readable stack traces with a retry/reload control over the stage instead of failing silently to a blank black screen
- [x] Clean HMR remounting (`import.meta.hot` dispose/remount in `rsg-web preview` and a reusable helper for custom entries) that preserves Dev HUD state (open drawer, resolution, device profile, focus-bounds overlay) across `.tsx` edits without full page reloads

## Phase 8 — Dev HUD Debugging Suite (Complete)

Goal: Turn the collapsible Dev HUD into a full local TV debugger for diagnosing D-pad focus issues, persistent registry state, media playback, and SceneGraph trees.

- [x] Keyboard bridge input safety & discoverability: ignore desktop shortcut interception in `createKeyboardFocusBridge` when focus is inside `<input>`, `<textarea>`, `<select>`, or `[contenteditable]` elements, and add a desktop-to-remote shortcut cheat sheet in the HUD
- [x] Focus & Input Debugger panel in `attachDevHud`: live `focusActive` indicator, current `handledKeys` map, focused ancestor chain, and a timestamped remote key-event stream (showing handled vs blocked by `focusActive` vs unhandled by `handledKeys`)
- [x] Registry Inspector (`rsg-web:registry:*`): browse sections/keys, live-edit values, add/delete entries, and clear individual sections or the full registry directly from the HUD
- [x] Node Inspector upgrades: display `HostNode.runtimeFields` (Poster `loadStatus` / bitmap dimensions, Video/Audio `state` / `position` / `duration`), live SceneGraph tree search/filter by tag/id/text, and quick actions (toggle `visible`, copy node path)

## Phase 9 — Consumer Testing Utilities & Onboarding Docs (Complete)

Goal: Make automated unit/visual testing and team adoption in external RSG 2.0 repositories straightforward and well-documented before tagging `v0.1.0`.

- [x] Export `@rsg-web/core/testing` public subpath (`renderRsg`, `pressRemoteKey`, `findByRsgId`, `queryByRsgId`, `findByRsgText`, `queryByRsgText`, `findAllByRsgText`, `queryAllByRsgText`, `waitForTransaction`, `cleanupRsg`) with full TypeScript types and Vitest (`happy-dom`) coverage
- [x] Dedicated onboarding & workflow documentation (`docs/existing-app.md`, `docs/testing.md`, `docs/ecp.md`): end-to-end guides covering `manifest`, `pkg:/` assets, custom fonts, CORS proxy for live APIs, ECP automation, and Vitest + Playwright visual regression setup

## Phase 10 — Packaging, Type Declarations & Entrypoint Hardening (Complete)

Goal: Eliminate first-run consumer paper cuts across TypeScript virtual module types, CLI execution/discovery, and npm package publishing hygiene.

- [x] Ship ambient TypeScript declarations for `virtual:rsg-web/manifest` (exported from `@rsg-web/vite-plugin/env`) so strict TypeScript consumers import manifest metadata with zero `TS2307` errors
- [x] Replace the silent blank screen in `rsg-web preview` when an entry file lacks a `default` or `App` export with an actionable in-stage Error Overlay diagnostic (explaining how to export a root component or pass `--entry <path>`)
- [x] Harden `packages/vite-plugin/src/cli.ts` direct-execution detection using `fs.realpathSync` + `pathToFileURL` so symlinked and Windows `.cmd`/`.ps1` shims execute reliably
- [x] Bundle `LICENSE` inside published `@rsg-web/core` and `@rsg-web/vite-plugin` npm tarballs and verify tarball file lists via `pnpm pack --dry-run`

## Phase 11 — Runtime Diagnostics, Unknown-Node Warnings & Asset Visibility (Complete)

Goal: Make missing `pkg:/` assets, unsupported SceneGraph tags, and unsupported runtime singletons immediately visible instead of failing silently.

- [x] Collect structured runtime diagnostics on `DomTreeHost` and runtime shims: unimplemented/unknown SceneGraph node tags, failed `<Poster>` image loads, failed `<Font>` loads, and unsupported `getRuntimeSingletonSync` requests (with deduplicated counts and node/URI metadata)
- [x] Surface a live **Diagnostics / Warnings** badge and filterable list inside the Dev HUD (plus optional console warnings), with click-to-inspect navigation straight to the offending SceneGraph node
- [x] Add Vitest coverage for diagnostic recording, deduplication, click-to-inspect linking, and clean disposal

## Phase 12 — TV Ergonomics: Safe-Area Guides, In-HUD Deep-Link/Input & Key Repeat (Complete)

Goal: Deliver day-to-day TV UI development controls directly inside the Dev HUD and realistic remote hold/repeat behavior.

- [x] Add toggleable TV overscan **Safe-Area Guides** (`90%` Title-Safe and `93%` Action-Safe dashed overlays scaled to `1920×1080` / `1280×720`, persisted in HUD state across HMR and off by default so Playwright golden snapshots remain pixel-identical)
- [x] Add an in-HUD **Deep-Link & Input Tester** (key/value pairs with **Send Launch** and **Send Input** actions wired to `dispatchRuntimeLaunchParams` / `dispatchRuntimeInput` and preview root props) so developers can test deep links without `--ecp` or `curl`
- [x] Add a one-click **Save PNG Screenshot** action inside the Dev HUD (backed by Canvas rasterization with clean-room SVG fallback)
- [x] Support realistic remote key-repeat / hold behavior in `createKeyboardFocusBridge` (`KeyboardEvent.repeat` handling) and press-and-hold repeat on HUD virtual remote D-pad buttons

## Phase 13 — Consumer Scaffolding (`rsg-web init`), Custom Preview CSS & Pre-Release DX Polish (Complete)

Goal: Remove the manual setup cliff between zero-config `rsg-web preview` and a full custom Vite + Vitest + Playwright workflow, and eliminate first-run consumer paper cuts before `v0.1.0`.

- [x] Add `--css <path>` flag to `rsg-web preview` to inject custom `@font-face` / global stylesheets into the virtual preview HTML without requiring a full custom `vite.config.ts`
- [x] Add `rsg-web init` CLI subcommand to scaffold a clean custom setup (`vite.config.ts`, `vitest.config.ts`, `preview.html`, `src/preview.tsx`, `src/rsg-web-env.d.ts`, optional Playwright visual spec template) with safe non-destructive conflict checks (`--dry-run`, `--force`)
- [x] Wire `loadTsconfigAliases(process.cwd())` into scaffolded `vitest.config.ts` so `tsconfig.json` path aliases work out of the box in Vitest as well as Vite
- [x] Add `previewHtml` option to `rsgWebPlugin` (enabled as `"preview.html"` in scaffolded `vite.config.ts`) so `GET /` serves `preview.html` (preserving query strings) whenever `<root>/index.html` does not exist
- [x] Add upfront `@rsg-web/core` resolvability preflight check (`assertCorePackageInstalled`) in `startPreviewServer`, optional `@rsg-web/core` peer metadata in `@rsg-web/vite-plugin`, and `^2.20.0` peer ranges for `@roku-sdk/*` in `@rsg-web/core`
- [x] Add native `@roku-sdk/rsg-ts` `defineAnchorNode(descriptor, implementation)` tuple support (`isAnchorNodeTuple`, `adaptAnchorNodeToComponent`, `resolvePreviewEntryComponent`) across `rsg-web preview` and `rsg-web init`, plus `pkg/` directory auto-discovery (`public/` → `pkg/` → `cwd`) and automatic `publicDir` wiring in scaffolded `vite.config.ts`
- [x] Update `docs/existing-app.md`, `docs/testing.md`, and package READMEs to cover `virtual:rsg-web/manifest` types, Diagnostics, Safe-Area Guides, In-HUD Deep-Link/Input testing, `--css`, `previewHtml`, `defineAnchorNode`, and `rsg-web init`

## Release — `v0.1.0` Public Launch (Next Priority)

- [x] Consolidate Phases 0–13 release notes into `## [0.1.0]` in `CHANGELOG.md`
- [x] Run outside-monorepo tarball install smoke test (`pnpm pack` → clean temp consumer install → `rsg-web init`, `rsg-web preview`, `vitest run`)
- [ ] Verify green GitHub Actions across Node 20/22 + Ubuntu Playwright visual regression on `main`
- [ ] Run `Release` workflow dispatch with `dry_run: true`, then tag `v0.1.0` to publish `@rsg-web/core` and `@rsg-web/vite-plugin` to npm

## Post-`v0.1.0` — Ecosystem Ideas (Exploratory)

- [ ] Optional Storybook Vite preset (`@storybook/html-vite` built on top of `@rsg-web/vite-plugin`) for component-catalog workflows (keeping Vite as the single maintained bundler/dev-server foundation)
