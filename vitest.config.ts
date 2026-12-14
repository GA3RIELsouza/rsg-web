import { defineConfig } from "vitest/config";

import { rsgWebPlugin } from "./packages/vite-plugin/src/index.ts";

export default defineConfig({
  plugins: [rsgWebPlugin()],
  resolve: {
    conditions: ["development", "browser"],
  },
  test: {
    environment: "happy-dom",
    setupFiles: ["./packages/core/src/runtime/autoInstall.ts"],
    server: {
      deps: {
        inline: [/solid-js/, /@roku-sdk/],
      },
    },
    include: [
      "packages/*/test/**/*.test.{ts,tsx}",
      "examples/*/test/**/*.test.{ts,tsx}",
    ],
    exclude: ["**/*.browser.test.{ts,tsx}"],
  },
});
