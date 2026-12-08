import { expect, test, type Page } from "@playwright/test";

async function gotoScene(page: Page, path: string) {
  const errors: string[] = [];
  page.on("pageerror", (err) => {
    errors.push(`pageerror: ${err.message}`);
    console.error("[visual] pageerror:", err);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`console.error: ${msg.text()}`);
      console.error("[visual] console.error:", msg.text());
    }
  });
  page.on("response", (res) => {
    if (res.status() >= 400) {
      errors.push(`HTTP ${res.status()} ${res.url()}`);
      console.error("[visual] HTTP error:", res.status(), res.url());
    }
  });

  await page.goto(path);
  const stage = page.locator('[data-rsg-stage="1920x1080"]');
  await expect(stage).toBeVisible({ timeout: 10_000 });
  expect(errors, "Unexpected browser errors").toEqual([]);

  // Wait for bundled SIL OFL Inter font and all poster images on the stage to finish loading cleanly.
  await page.evaluate(async () => {
    if (document.fonts) {
      await Promise.all([
        document.fonts.load("400 24px Inter"),
        document.fonts.load("700 24px Inter"),
      ]);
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

  // Ensure the collapsible Dev HUD panel is collapsed on load, then hide the fixed toggle pill
  // so 1920x1080 stage screenshots contain only SceneGraph output.
  const hudPanel = page.locator("[data-rsg-hud-panel]");
  if (await hudPanel.count()) {
    await expect(hudPanel).toBeHidden();
  }
  await page.addStyleTag({ content: "[data-rsg-hud] { display: none !important; }" });

  return stage;
}

test.describe("1920x1080 Stage Visual Regression", () => {
  test("hello-rsg scene renders and updates focus + selection via keyboard", async ({ page }) => {
    const stage = await gotoScene(page, "/");

    await expect(stage).toHaveScreenshot("hello-rsg-initial.png");

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-rsg-id="status"]')).toContainText("Last selected: Browse");
    await expect(stage).toHaveScreenshot("hello-rsg-focused.png");
  });

  test("primitives showcase renders Effect, Label, MultiStyleLabel, Poster, MaskGroup, BusySpinner, ScrollableText, and Video", async ({
    page,
  }) => {
    const stage = await gotoScene(page, "/?scene=showcase");

    // Verify wrapped text layout computed 2 lines with ellipsization in Chromium.
    const wrappedText = page.locator('[data-rsg-id="text-wrapped"] [data-rsg-label-text]');
    await expect(wrappedText).toHaveAttribute("data-rsg-ellipsized", "true");
    await expect(wrappedText).toHaveAttribute("data-rsg-line-count", "2");

    // Verify leading ellipsis & delimiter truncation rendered deterministically.
    await expect(page.locator('[data-rsg-id="text-leading-ellipsis"]')).toContainText("...");
    await expect(page.locator('[data-rsg-id="text-delimiter-truncate"]')).not.toContainText("History");

    // Verify Phase 4 primitives mounted cleanly.
    await expect(page.locator('[data-rsg-id="text-multistyle"] [data-rsg-style-name="badge"]')).toHaveText("4K HDR");
    await expect(page.locator('[data-rsg-id="showcase-spinner"]')).toHaveAttribute("data-rsg-spinner-state", "running");
    await expect(page.locator('[data-rsg-id="showcase-blended-spinner"]')).toHaveAttribute("data-rsg-spinner-direction", "ccw");
    await expect(page.locator('[data-rsg-id="showcase-scrollable-text"]')).toHaveAttribute("data-rsg-has-scrollbar", "true");
    await expect(page.locator('[data-rsg-id="showcase-video"] [data-rsg-video-timecode]')).toHaveText("00:45 / 03:00");

    await expect(stage).toHaveScreenshot("showcase-primitives.png");

    // Move focus to second pill and select it.
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-rsg-id="showcase-subtitle"]')).toContainText("Active section: Layout");
    await expect(stage).toHaveScreenshot("showcase-primitives-focused.png");
  });

  test("StandardDialog overlay renders over stage and responds to keyboard dismissal", async ({
    page,
  }) => {
    const stage = await gotoScene(page, "/?scene=dialog");

    const dialog = page.locator('[data-rsg-dialog="standardDialogExt"]');
    await expect(dialog).toBeVisible();
    await expect(stage).toHaveScreenshot("showcase-standard-dialog.png");

    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
  });

  test("flex-grid showcase renders clipped zoom-focus grid and scrolls smoothly on D-pad navigation", async ({
    page,
  }) => {
    const stage = await gotoScene(page, "/?scene=grid");

    await expect(page.locator('[data-rsg-id="grid-status"]')).toContainText(
      "Focused: row 0, col 0 (Orbital Horizon)"
    );
    // Allow initial zoom-focus scale tween (120ms) to settle cleanly.
    await page.waitForTimeout(250);
    await expect(stage).toHaveScreenshot("showcase-grid-initial.png");

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");

    await expect(page.locator('[data-rsg-id="grid-status"]')).toContainText(
      "Focused: row 1, col 2 (Radio Interferometry)  |  Selected: Radio Interferometry"
    );
    // Wait for smooth scroll & zoom-focus tweens (120ms) to finish before capturing golden frame.
    await page.waitForTimeout(300);
    await expect(stage).toHaveScreenshot("showcase-grid-navigated.png");
  });

  test("slideshow showcase renders chevrons, dots, and tweened strip navigation", async ({
    page,
  }) => {
    const stage = await gotoScene(page, "/?scene=slideshow");

    await expect(page.locator('[data-rsg-id="slideshow-status"]')).toContainText(
      "Active slide: 1 / 4 (Aurora Borealis Expedition)"
    );
    await expect(stage).toHaveScreenshot("showcase-slideshow-initial.png");

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");

    await expect(page.locator('[data-rsg-id="slideshow-status"]')).toContainText(
      "Active slide: 2 / 4 (Pacific Current Observatory)  |  Selected: Pacific Current Observatory"
    );
    const strip = page.locator('[data-rsg-id^="slideshowStrip_"]');
    await expect(strip).toHaveAttribute("style", /translate\(-1408px, 0px\)/, { timeout: 2_000 });
    await expect(stage).toHaveScreenshot("showcase-slideshow-navigated.png");
  });
});
