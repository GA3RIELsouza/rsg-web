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

  // Wait for fonts and all poster images on the stage to finish loading cleanly.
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

  test("primitives showcase renders LayoutGroup, Effect, Label wrapping/ellipsis, Poster, MaskGroup, and focus", async ({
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
});
