# AGENTS.md

Engineering rules and architecture invariants for `rsg-web`.

## Positioning & Legal Boundaries

- **Clean-room only:** Never bundle, extract, or vendor proprietary OS binaries, firmware, artwork, or system font outlines.
- **Dependencies:** Use only MIT-licensed `@roku-sdk/*` npm packages (target `2.20.0`) and consumer-provided assets.
- Frame `rsg-web` as a local browser renderer / UI preview harness for RSG 2.0 SolidJS apps, never as a hardware or OS emulator.

## Architecture Invariants

1. **Universal Solid compilation only:** `@rsg-web/vite-plugin` must compile JSX via `babel-preset-solid` with `{ generate: "universal", moduleName: "@roku-sdk/solid" }`. Never compile to `solid-js/web`, and never add Hermes-only transforms.
2. **Raw TSX in `@roku-sdk/*`:** `@roku-sdk/*` packages ship raw `.ts`/`.tsx` source. Keep them excluded from Vite `optimizeDeps` and included in the plugin's Babel JSX transform.
3. **Singleton deduplication & shim load order:** `solid-js`, `@roku-sdk/solid`, `@roku-sdk/common`, `@roku-sdk/interfaces`, and `@rsg-web/core` hold module-level state; keep `@roku-sdk/*` and `solid-js` in `peerDependencies` of `@rsg-web/core` and deduplicate them in Vite `resolve.dedupe`. Import `@rsg-web/core/shims` before `@roku-sdk/*` so `globalThis.roku` (`LoggerAPI`, `LogLevel`, `getRuntimeSingletonSync`) exists when `@roku-sdk/common` evaluates.
4. **Transaction batching:** Queue `TreeManipulationApi` mutations and flush DOM updates on `@roku-sdk/common/transaction` `preCommit`. Guard preCommit hooks with an active flag because `@roku-sdk/common` does not unregister hooks.
5. **Non-visual metadata nodes:** Keep `font`, `effect`, `contentNode`, `animation`, interpolators, and `rsgPalette` in the host tree without attaching visual DOM boxes to the stage.
6. **SceneGraph fidelity rules:**
   - Convert `0xRRGGBBAA` colors to `#RRGGBBAA`.
   - `rotation` in SceneGraph is counter-clockwise radians (`-rotation` in CSS).
   - `<effect>` borders (`borderWidth` + `borderPadding`) draw outside the content box and must **not** clip child nodes.
   - `<label>` auto-sizes when `width=0` or `height=0`.
   - Pause `focusActive` in the keyboard bridge while a modal dialog is open.
7. **Real-hardware parity gate:** Behavioral parity with real Roku hardware is our top priority (strictly clean-room — observe via clean-room test apps, never extract firmware assets). For any phase in `ROADMAP.md` marked `Requires Real Roku TV on LAN`, **refuse to start implementation or mark the phase complete** unless the user confirms a developer-mode Roku TV is reachable on the local network (ECP + sideloading enabled) to validate ground-truth behavior.

## Workspace Commands

- `pnpm install` — install workspace packages
- `pnpm build` — compile `@rsg-web/core` and `@rsg-web/vite-plugin`
- `pnpm typecheck` — TypeScript checks across all packages and examples
- `pnpm test` — run Vitest suite (`happy-dom`)
- `pnpm test:browser` — run Vitest Browser Mode suite in headless Chromium
- `pnpm test:visual` — run Playwright 1920×1080 golden snapshot visual tests
- `pnpm test:visual:update` — regenerate Playwright golden snapshots
- `pnpm build:example` — verify Vite production bundle of `examples/hello-rsg`
- `pnpm dev` — run `examples/hello-rsg` preview server

## Code Conventions

- Strict TypeScript ESM (prefer `import type` for type-only imports; keep `verbatimModuleSyntax` off because `@roku-sdk/*` ships raw TS source).
- Keep comments rare and focused on *why*, not *what*.
- Keep tests fast and deterministic using `awaitTransaction()` instead of arbitrary timers.
