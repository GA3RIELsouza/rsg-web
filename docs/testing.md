# Automated Unit & Visual Regression Testing

`rsg-web` supports four deterministic testing layers for RSG 2.0 SolidJS applications:

1. **Fast unit & integration tests** using **Vitest + `happy-dom`** and `@rsg-web/core/testing` (including opt-in strict Roku OS 16.0.4 firmware `fetch` parity mode).
2. **Real-browser component & layout tests** using **Vitest Browser Mode (Chromium)** via `createRsgVitestBrowserConfig` — closing `happy-dom` blind spots for true Canvas 2D font metrics, real `getBoundingClientRect` / `<bounding-tracker>` geometry, and real `<Poster>` bitmap decoding.
3. **1920×1080 golden snapshot visual regression tests** using **Playwright**.
4. **Optional headless native Hermes bytecode & JS boundary verification** using `rsg-web hermes check` / `rsg-web hermes run` (see [`docs/hermes.md`](./hermes.md)).

---

## 1. Vitest + `happy-dom` Setup

> **Quickstart:** Run `pnpm exec rsg-web init` (or `pnpm exec rsg-web init --playwright` to also generate `playwright.config.ts` and a starter `tests/visual/stage.spec.ts`) to scaffold `vitest.config.ts` and the preview entry automatically with non-destructive conflict checks (`--dry-run` / `--force`).

Install Vitest and `happy-dom` in your RSG 2.0 repository:

```bash
pnpm add -D vitest happy-dom @rsg-web/core @rsg-web/vite-plugin
```

Create `vitest.config.ts`:

```ts
import { loadTsconfigAliases, rsgWebPlugin } from "@rsg-web/vite-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [rsgWebPlugin()],
  resolve: {
    alias: loadTsconfigAliases(process.cwd()),
    conditions: ["development", "browser"],
  },
  test: {
    environment: "happy-dom",
    setupFiles: ["@rsg-web/core/shims"],
    server: {
      deps: {
        inline: [/solid-js/, /@roku-sdk/, /@rsg-web\/core/],
      },
    },
    include: ["src/**/*.test.{ts,tsx}", "test/**/*.test.{ts,tsx}"],
  },
});
```

Why each setting matters:

- `plugins: [rsgWebPlugin()]` compiles `.tsx` using universal Solid JSX (`moduleName: "@roku-sdk/solid"`) and transforms raw `.tsx` inside `@roku-sdk/*`.
- `resolve.alias: loadTsconfigAliases(process.cwd())` mirrors your `tsconfig.json` `paths` / `baseUrl` aliases inside Vitest just like `vite.config.ts` and `rsg-web preview`.
- `resolve.conditions: ["development", "browser"]` ensures SolidJS resolves browser/dev reactivity exports rather than SSR stubs.
- `setupFiles: ["@rsg-web/core/shims"]` populates `globalThis.roku` before any `@roku-sdk/*` test import evaluates.
- `server.deps.inline: [/solid-js/, /@roku-sdk/, /@rsg-web\/core/]` ensures Vitest routes `@rsg-web/core` and raw `.ts`/`.tsx` files inside `@roku-sdk/*` through Vite's transform pipeline (avoiding Node's raw-TS `node_modules` rejection) and deduplicates SolidJS runtime state.

---

## 2. Writing Deterministic Unit Tests with `@rsg-web/core/testing`

`@rsg-web/core/testing` eliminates boilerplate around creating containers, wiring `createKeyboardFocusBridge`, pausing focus during modals, awaiting SceneGraph transactions, and cleaning up between tests.

### End-to-End Focus Navigation Example

```tsx
import { RemoteKey } from "@roku-sdk/interfaces";
import {
  cleanupRsg,
  findByRsgId,
  findByRsgText,
  pressRemoteKey,
  renderRsg,
} from "@rsg-web/core/testing";
import { afterEach, describe, expect, it } from "vitest";

import { App } from "../src/App";

describe("App navigation", () => {
  afterEach(() => {
    cleanupRsg();
  });

  it("moves focus across cards and selects an item", async () => {
    const view = await renderRsg((ctx) => (
      <App
        keyEvent={ctx.keyEvent()}
        focusActive={ctx.focusActive()}
        setHandledKeys={ctx.setHandledKeys}
      />
    ));

    expect(findByRsgId(view, "status").textContent).toBe("Last selected: None");
    expect(findByRsgText(view, "[ Home ]").dataset.rsgNode).toBe("label");

    await pressRemoteKey(view, RemoteKey.Right);
    expect(view.findByText("[ Browse ]").dataset.rsgNode).toBe("label");

    await view.pressKey(RemoteKey.Select);
    expect(view.findByText("Last selected: Browse").dataset.rsgId).toBe("status");
  });
});
```

### API Reference

#### `renderRsg(ui, options?)`

- Accepts a zero-arg render function `() => <MyComponent />` or a focus-wired callback `(ctx) => <App keyEvent={ctx.keyEvent()} focusActive={ctx.focusActive()} setHandledKeys={ctx.setHandledKeys} />`.
- Automatically creates and appends a container `<div>` to `document.body` (unless `options.container` is provided).
- Wires `createKeyboardFocusBridge` (attached to `window` unless `attachKeyboard: false`) and pauses `ctx.focusActive` automatically while any modal dialog is open.
- Defaults `errorOverlay` to `false` so render errors propagate directly into Vitest assertions instead of being caught by the preview overlay.
- Awaits the initial SceneGraph transaction before resolving, and registers the instance for `cleanupRsg()`.
- Returns a `RenderRsgResult` exposing:
  - `mounted`, `container`, `stage`, `host`, `focusBridge`, `hud`
  - `keyEvent`, `focusActive`, `setFocusActive`, `setHandledKeys`
  - Bound helpers: `pressKey`, `findById`, `queryById`, `findByText`, `queryByText`, `findAllByText`, `queryAllByText`, `waitForTransaction`, `getFocusedNode`, `getVideo`, `getAudio`, `unmount`

#### `pressRemoteKey(target, key, options?)`

- Accepts a `RenderRsgResult` or a standalone `KeyboardFocusBridge`.
- `options.press`: `"tap"` (default — dispatches `press: true` then `press: false`), `"down"`, or `"up"`.
- `options.awaitTransaction`: defaults to `true` for `RenderRsgResult` (automatically waits for SceneGraph DOM updates to commit); pass `false` to skip or a custom `() => Promise<void>` callback.
- Returns `{ handledDown: boolean; handledUp: boolean; handled: boolean }`.

#### `findByRsgId(root, id)` & `queryByRsgId(root, id)`

- Accepts `RenderRsgResult | MountedRsgApp | ParentNode`.
- Matches exact `data-rsg-id` values safely even when IDs contain CSS selector characters (`:`, `[`, `]`, `"`, `.`), while ignoring any Dev HUD elements.
- `findByRsgId` throws a diagnostic error listing available `data-rsg-id` values in the tree when absent; `queryByRsgId` returns `null`.

#### `findByRsgText`, `queryByRsgText`, `findAllByRsgText`, `queryAllByRsgText`

- Accepts `RenderRsgResult | MountedRsgApp | ParentNode` and a `string | RegExp` matcher.
- Targets rendered SceneGraph text nodes (`label`, `simpleLabel`, `multiStyleLabel`, `scrollingLabel`, `scrollableText`) as well as active `StandardDialog` / `StandardKeyboardDialog` title, body, and button elements — returning the owning SceneGraph/dialog `HTMLElement` rather than an inner `<span>`.
- Options (`FindByRsgTextOptions`):
  - `exact?: boolean` — defaults to `false` (trimmed substring match for strings); set `true` for exact trimmed equality. `RegExp` matchers always run `.test()` against the trimmed text.
  - `includeHidden?: boolean` — defaults to `false` (skips nodes inside `visible={false}` subtrees or hidden dialog layers).
- `findByRsgText` and `queryByRsgText` throw an actionable error if more than one element matches (suggesting `findAllByRsgText` or `{ exact: true }`); `findByRsgText` and `findAllByRsgText` throw with visible text snippets when no element matches.

#### `waitForTransaction(target, options?)`

- Accepts `RenderRsgResult | MountedRsgApp`.
- Awaits `awaitTransaction()` deterministically instead of arbitrary `setTimeout` sleeps. Pass `{ ticks: 2 }` when a reactive effect triggers a follow-up transaction.

#### `cleanupRsg(options?)`

- Disposes all active `renderRsg` mounts, detaches keyboard listeners, removes auto-created containers, restores any active fake clock (`installFakeClock`) and opt-in firmware `fetch` shim (`installFirmwareFetch`), clears global `mockChannelStore` defaults and captured dev-console logs, wipes all `Registry` (`localStorage` + in-memory) sections/keys, and reinstalls fresh default runtime singletons (`DeviceInfo`, `LifecycleAPI`, `SignalBeacon` log, `AudioGuide`/`TextToSpeech` log, `FileSystem`, etc.).
- Call it in `afterEach(cleanupRsg)` for automatic test-to-test isolation. Pass `{ resetRegistry: false }`, `{ resetSingletons: false }`, `{ restoreClock: false }`, or `{ restoreFirmwareFetch: false }` to opt out of individual cleanup steps.

#### Async & Timing Utilities

- **`waitFor(callback, options?)`**: Re-runs `callback` on DOM mutations (`MutationObserver`), microtasks, and polling intervals (`interval`, default `20ms`) until it stops throwing or `timeout` (`1000ms`) expires. Pass `target: view` to automatically await SceneGraph transactions before each check, or `onTimeout` to customize failure errors.
- **`waitForElementToBeRemoved(targetOrGetter, options?)`**: Waits until an element (or array of elements) is disconnected from the DOM or hidden via RSG `visible={false}` (`treatHiddenAsRemoved: true` by default). Accepts either a static `Element` reference or a getter (`() => view.queryById("spinner")` or `() => view.findByText("Loading")`). Rejects immediately if the element is already absent.
- **`installFakeClock(options?)` / `restoreFakeClock()` / `advanceTime(ms, options?)` / `advanceAnimationFrames(frames?, options?)`**: Deterministic virtual clock controlling `requestAnimationFrame`, `cancelAnimationFrame`, `performance.now()`, `setTimeout`, `setInterval`, and `Date.now()` in chronological order — ideal for testing `<animation>`, `<sequentialAnimation>`, `<parallelAnimation>`, tweens, and debounced timers with zero wall-clock sleeps. Automatically restored on `cleanupRsg()`.

```tsx
const clock = installFakeClock({ performanceNow: 0 });
const view = await renderRsg(() => <AnimatedCard />);

await view.pressKey(RemoteKey.Select);
await advanceTime(250, { target: view }); // halfway through a 500ms animation
expect(Number(view.findById("card").style.opacity)).toBeCloseTo(0.5, 2);

await clock.runAllTimersAndFrames({ afterAdvance: () => view.waitForTransaction() });
expect(Number(view.findById("card").style.opacity)).toBeCloseTo(1, 2);
```

#### Test Isolation & Scenario Helpers

- **`seedRegistry(sections, options?)` / `clearRegistry(prefix?)`**: Seed `Registry` sections/keys before or after `renderRsg()` (pass `null` as a value to delete a key, or `{ clear: true }` to wipe existing sections first).
- **`mockChannelStore(fixtures)` / `mockChannelStore(target, fixtures)`**: Configure `<channelStoreExt>` mock catalog, user data, purchases, and order handlers either globally before `renderRsg()` (automatically reset on `cleanupRsg()`) or scoped to a mounted `RenderRsgResult` / `ChannelStoreController`.
- **`triggerLifecycleSuspend(reasonOrOptions?)` / `triggerLifecycleResume(reasonOrOptions?, extraLaunchParams?)` / `getLifecycleState()`**: Dispatch hardware-validated `LifecycleAPI` suspend/resume events (`"home"` / `"screensaver"`), await SceneGraph transactions, and inspect `{ handled, state }`.
- **`dispatchDeviceEvent(event, options?)`**: Dispatch `DeviceInfo` and `AppMemoryMonitor` events (`{ type: "network", online: false }`, `{ type: "linkStatus", connected }`, `{ type: "internetStatus", connected }`, `{ type: "lowGeneralMemory", level: "critical" | "low" | "normal" | number }`, `{ type: "memoryWarning", memoryUsagePercent }`, `{ type: "screensaverExited" }`, `{ type: "resolution", width, height }`) and settle transactions.
- **`getRecordedBeacons()` / `clearRecordedBeacons()` / `expectBeacon(name, options?)`**: Assert `SignalBeacon.signal()` emissions (e.g. `expectBeacon("AppLaunchComplete")` or `expectBeacon("AppDialogInitiate", { times: 2 })`) with clear diagnostics listing all recorded beacons on failure.
- **`getAudioGuideUtterances(options?)` / `getSpeechLog()` / `clearSpeechLog()`**: Inspect captured CVAA `AudioGuide` spoken utterances (pass `{ includeTextToSpeech: true }` or `{ includeControlEvents: true }` to include `TextToSpeech` or `silence`/`flush` entries).
- **`view.getVideo(id?)` / `view.getAudio(id?)`** (`getVideoTestHandle` / `getAudioTestHandle` from `@rsg-web/core`): Deterministically drive `<Video>` / `<Audio>` playback states, buffering stalls, error codes, bitrate/segment switches, audio/subtitle track changes, and timed metadata cues without a live media server.
- **`getDevConsoleLogs()` / `clearDevConsoleLogs()`**: Inspect or clear structured `:8085`-compatible `LoggerAPI` and `SignalBeacon` dev-console log entries recorded during a test.
- **`installFirmwareFetch(options?)` / `restoreFirmwareFetch()` / `createFirmwareFetchEnvironment(options?)`** (or `renderRsg(ui, { runtime: { firmwareFetch: true } })`): Opt-in strict Roku OS 16.0.4 firmware `fetch` compatibility mode catching Web-vs-device bugs in CI:
  - Case-sensitive `Headers` returning `undefined` (not `null`) on missing keys, insert-if-absent `append()`, plain-Array `keys()`/`values()`, and no `entries`/`forEach`/`Symbol.iterator`.
  - `Response.blob()` resolving an `ArrayBuffer` (no `Blob`), `Response.error === ""`, single-read body guard, and `SyntaxError` rejection on invalid JSON.
  - `Request` readable field parity (`body: { used: false }`, string-only body enforcement, no readable `signal`/`agent`) and `HttpsAgent({ certificatesFile })` tolerance.
  - Firmware `AbortController` / `AbortSignal` (`reason` starts as `""`, no `addEventListener`, string-only `abort(reason?)`, firmware `{ name: "AbortError", message }` rejection objects).
  - Automatically restored on `cleanupRsg()` (opt out with `cleanupRsg({ restoreFirmwareFetch: false })`).

```tsx
import { cleanupRsg, installFirmwareFetch, renderRsg } from "@rsg-web/core/testing";

afterEach(cleanupRsg);

it("catches firmware fetch header & blob assumptions", async () => {
  installFirmwareFetch({ fetch: mockFetch });
  const res = await fetch("https://api.example.com/item");
  expect(res.headers.get("x-missing")).toBeUndefined(); // not null!
  expect(await res.blob()).toBeInstanceOf(ArrayBuffer); // not Blob!
});
```

### Avoiding Flaky Timers

Always prefer `await waitForTransaction(view)`, `await waitFor(...)`, or `installFakeClock()` + `advanceTime(...)` / `advanceAnimationFrames(...)` instead of arbitrary real-time `setTimeout` sleeps.

---

## 3. Vitest Browser Mode (Real Chromium)

`happy-dom` is fast for unit and navigation logic, but it does not implement real Canvas 2D text rendering, CSS box layout (`getBoundingClientRect()` returns zeros), or real image decoding (`<img>` bitmaps). Use **Vitest Browser Mode** with `@rsg-web/vite-plugin`'s `createRsgVitestBrowserConfig` preset to run component and layout suites in real headless Chromium.

### Install Provider

```bash
pnpm add -D @vitest/browser-playwright playwright
pnpm exec playwright install chromium
```

### Standalone `vitest.browser.config.ts`

```ts
import { createRsgVitestBrowserConfig } from "@rsg-web/vite-plugin";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig(
  createRsgVitestBrowserConfig({
    provider: playwright(),
    // Optional: "1080p" (default 1920x1080) or "720p" (1280x720)
    resolution: "1080p",
    // Defaults to ["src/**/*.browser.test.{ts,tsx}", "test/**/*.browser.test.{ts,tsx}"]
  })
);
```

Run it with:

```bash
pnpm exec vitest run --config vitest.browser.config.ts
```

What `createRsgVitestBrowserConfig` configures automatically:

- Universal Solid JSX compilation via `rsgWebPlugin()` with `oxc: { jsx: "preserve" }` so Vite 8's dependency scanner does not rewrite RSG JSX to `react/jsx-dev-runtime`.
- `tsconfig.json` `paths`/`baseUrl` alias mirroring (`loadTsconfigAliases`), browser/dev SolidJS conditions, and singleton deduplication (`solid-js`, `@rsg-web/core`, `@roku-sdk/*`).
- Native TV viewport (`1920×1080` for `1080p` or `1280×720` for `720p`) instead of Vitest's mobile default, plus `locators.testIdAttribute: "data-rsg-id"` so browser locators query RSG IDs out of the box.
- `@rsg-web/core/shims` in `setupFiles` and headless Chromium by default (`headless: true`).

### Multi-Project `vitest.config.ts` (Fast `happy-dom` + Real Chromium)

You can also embed `createRsgVitestBrowserConfig` directly inside Vitest's `test.projects` alongside your `happy-dom` suite:

```ts
import { createRsgVitestBrowserConfig, loadTsconfigAliases, rsgWebPlugin } from "@rsg-web/vite-plugin";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [rsgWebPlugin()],
        resolve: {
          alias: loadTsconfigAliases(process.cwd()),
          conditions: ["development", "browser"],
        },
        test: {
          name: "unit",
          environment: "happy-dom",
          setupFiles: ["@rsg-web/core/shims"],
          include: ["src/**/*.test.{ts,tsx}", "test/**/*.test.{ts,tsx}"],
          exclude: ["**/*.browser.test.{ts,tsx}"],
        },
      },
      createRsgVitestBrowserConfig({
        name: "browser",
        provider: playwright(),
      }),
    ],
  },
});
```

### Example Browser Test (`src/Card.browser.test.tsx`)

```tsx
import { cleanupRsg, renderRsg, waitFor } from "@rsg-web/core/testing";
import { afterEach, describe, expect, it } from "vitest";

describe("Card real Chromium geometry & poster decoding", () => {
  afterEach(() => {
    cleanupRsg();
  });

  it("measures real getBoundingClientRect() and decodes <poster> bitmaps", async () => {
    let loadStatus = "none";
    let bitmapWidth = 0;

    const view = await renderRsg(() => (
      <bounding-tracker id="card" translation={[100, 60]}>
        <poster
          id="art"
          uri="pkg:/images/hero.png"
          width={320}
          height={180}
          onLoadStatus={(s: string) => {
            loadStatus = s;
          }}
          onBitmapWidth={(w: number) => {
            bitmapWidth = w;
          }}
        />
      </bounding-tracker>
    ));

    const rect = view.findById("art").getBoundingClientRect();
    expect(Math.round(rect.width)).toBe(320);
    expect(Math.round(rect.height)).toBe(180);

    await waitFor(() => {
      expect(loadStatus).toBe("ready");
      expect(bitmapWidth).toBeGreaterThan(0);
    });
  });
});
```

---

## 4. Playwright 1920×1080 Visual Regression Setup

> **Tip:** `pnpm exec rsg-web init --playwright` scaffolds both `playwright.config.ts` and a starter `tests/visual/stage.spec.ts` automatically.

For pixel-level layout, border, gradient, text wrapping, mask, and dialog verification, run Playwright against your Vite preview server on a fixed `1920×1080` viewport.

### Deterministic Cross-OS Font Metrics

System fonts differ between Windows, macOS, and Linux CI runners. Bundle an open-licensed font (such as SIL OFL `@fontsource/inter`) in your preview entry and pass it via `stage.fontFamily`:

```tsx
import "@rsg-web/core/shims";
import "@fontsource/inter/400.css";
import "@fontsource/inter/700.css";

mountRsgApp(() => <App />, {
  container,
  stage: {
    width: 1920,
    height: 1080,
    fontFamily: "'Inter', sans-serif",
  },
  hud: { focusBridge: bridge }, // Collapsed by default!
});
```

Keep `hud.defaultOpen` at its default (`false`) so the Dev HUD drawer does not cover the stage during visual tests.

### `playwright.config.ts`

```ts
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/visual",
  snapshotPathTemplate: "{testDir}/__snapshots__/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    colorScheme: "dark",
  },
  expect: {
    toHaveScreenshot: {
      threshold: 0.2,
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
    },
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: {
    command: "pnpm vite --host 127.0.0.1 --port 4173 --strictPort",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
```

### Example Visual Spec (`tests/visual/stage.spec.ts`)

```ts
import { expect, test } from "@playwright/test";

test("home screen renders and updates focus cleanly", async ({ page }) => {
  await page.goto("/");
  const stage = page.locator('[data-rsg-stage="1920x1080"]');
  await expect(stage).toBeVisible();

  // Wait for bundled webfonts and stage posters before capturing.
  await page.evaluate(async () => {
    if (document.fonts) {
      await document.fonts.ready;
    }
    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>("[data-rsg-poster-img]"));
    await Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.addEventListener("load", () => resolve(), { once: true });
              img.addEventListener("error", () => resolve(), { once: true });
            })
      )
    );
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });

  // Hide the collapsed HUD toggle pill so screenshots capture pure SceneGraph output.
  await page.addStyleTag({ content: "[data-rsg-hud] { display: none !important; }" });

  await expect(stage).toHaveScreenshot("home-initial.png");

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(stage).toHaveScreenshot("home-selected.png");
});
```

### Running & Updating Snapshots

```bash
# Run visual regression suite
pnpm exec playwright test

# Regenerate golden snapshots after intentional UI changes
pnpm exec playwright test --update-snapshots
```
