// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  createRsgVitestBrowserConfig,
  DEFAULT_VITEST_BROWSER_INCLUDE,
  DEFAULT_VITEST_BROWSER_SETUP_FILES,
  resolveVitestBrowserViewport,
} from "../src/index";

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rsg-web-vitest-browser-"));
  tempDirs.push(dir);
  return dir;
}

describe("Phase 19 — createRsgVitestBrowserConfig preset", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("builds a complete 1080p Chromium Vitest Browser Mode preset with RSG defaults", () => {
    const fakeProvider = { name: "playwright" };
    const config = createRsgVitestBrowserConfig({
      provider: fakeProvider,
      tsconfigAliases: false,
    });

    expect(config.plugins).toHaveLength(1);
    expect(config.oxc).toEqual({ jsx: "preserve" });
    expect(config.resolve.conditions).toEqual(["development", "browser"]);
    expect(config.resolve.dedupe).toEqual(
      expect.arrayContaining([
        "solid-js",
        "@rsg-web/core",
        "@roku-sdk/solid",
        "@roku-sdk/common",
        "@roku-sdk/interfaces",
      ])
    );
    expect(config.optimizeDeps.exclude).toEqual(
      expect.arrayContaining(["@rsg-web/core", "@roku-sdk/solid", "@roku-sdk/components"])
    );
    expect(config.test.setupFiles).toEqual(DEFAULT_VITEST_BROWSER_SETUP_FILES);
    expect(config.test.include).toEqual(DEFAULT_VITEST_BROWSER_INCLUDE);
    expect(config.test.browser).toEqual({
      enabled: true,
      headless: true,
      provider: fakeProvider,
      viewport: { width: 1920, height: 1080 },
      instances: [{ browser: "chromium" }],
      locators: {
        testIdAttribute: "data-rsg-id",
      },
      screenshotFailures: false,
    });
  });

  it("supports 720p resolution, custom viewports, tsconfig aliases, multi-project names, and overrides", () => {
    const dir = createTempDir();
    fs.writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
          paths: {
            "@app/*": ["src/*"],
          },
        },
      })
    );

    expect(resolveVitestBrowserViewport("720p")).toEqual({ width: 1280, height: 720 });
    expect(resolveVitestBrowserViewport("1080p", { width: 1600, height: 900 })).toEqual({
      width: 1600,
      height: 900,
    });

    const config = createRsgVitestBrowserConfig({
      cwd: dir,
      name: "rsg-chromium",
      resolution: "720p",
      headless: false,
      browser: "chromium",
      include: ["packages/*/test/**/*.browser.test.tsx"],
      setupFiles: ["./custom-setup.ts"],
      testIdAttribute: "data-custom-id",
      screenshotFailures: true,
      publicDir: "pkg",
      alias: [{ find: "@extra", replacement: path.join(dir, "extra") }],
      test: {
        testTimeout: 15_000,
      },
    });

    expect(config.publicDir).toBe("pkg");
    expect(config.test.name).toBe("rsg-chromium");
    expect(config.test.testTimeout).toBe(15_000);
    expect(config.test.setupFiles).toEqual(["./custom-setup.ts"]);
    expect(config.test.include).toEqual(["packages/*/test/**/*.browser.test.tsx"]);
    expect(config.test.browser.headless).toBe(false);
    expect(config.test.browser.viewport).toEqual({ width: 1280, height: 720 });
    expect(config.test.browser.locators.testIdAttribute).toBe("data-custom-id");
    expect(config.test.browser.screenshotFailures).toBe(true);
    expect(config.resolve.alias.some((entry) => String(entry.find).includes("@app"))).toBe(true);
    expect(config.resolve.alias.some((entry) => entry.find === "@extra")).toBe(true);
  });
});
