import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

import { createRsgVitestBrowserConfig } from "./packages/vite-plugin/src/vitestBrowser.ts";

export default defineConfig(
  createRsgVitestBrowserConfig({
    provider: playwright(),
    setupFiles: ["./packages/core/src/runtime/autoInstall.ts"],
    include: [
      "packages/*/test/**/*.browser.test.{ts,tsx}",
      "examples/*/test/**/*.browser.test.{ts,tsx}",
    ],
  }) as Parameters<typeof defineConfig>[0]
);
