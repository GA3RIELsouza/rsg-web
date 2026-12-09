# Automated Unit & Visual Regression Testing

`rsg-web` supports two fast, deterministic testing layers for RSG 2.0 SolidJS applications:

1. **Unit & interaction tests** using **Vitest + `happy-dom`** and `@rsg-web/core/testing`.
2. **1920×1080 golden snapshot visual regression tests** using **Playwright**.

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
  - Bound helpers: `pressKey`, `findById`, `queryById`, `findByText`, `queryByText`, `findAllByText`, `queryAllByText`, `waitForTransaction`, `getFocusedNode`, `unmount`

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

#### `cleanupRsg()`

- Disposes all active `renderRsg` mounts, detaches keyboard listeners, and removes auto-created containers. Call it in `afterEach(cleanupRsg)`.

### Avoiding Flaky Timers

Always prefer `await waitForTransaction(view)` (or `await pressRemoteKey(view, key)`) after updating signals or dispatching remote keys. Never rely on `setTimeout` to wait for SceneGraph DOM commits.

---

## 3. Playwright 1920×1080 Visual Regression Setup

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
