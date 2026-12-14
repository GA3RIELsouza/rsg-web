import type { PluginOption } from "vite";

import { rsgWebPlugin, type RsgWebPluginOptions } from "./index.js";
import { loadTsconfigAliases, type ViteAliasEntry } from "./tsconfigPaths.js";

export type RsgVitestBrowserResolution = "1080p" | "720p";

export interface RsgVitestBrowserViewport {
  width: number;
  height: number;
}

export interface RsgVitestBrowserInstanceOption {
  browser: string;
  name?: string;
  headless?: boolean;
  viewport?: RsgVitestBrowserViewport;
  [key: string]: unknown;
}

export interface RsgVitestBrowserOptions {
  /** Base working directory used to resolve `tsconfig.json` `paths` aliases (default: `process.cwd()`). */
  cwd?: string;
  /** Optional Vitest project name (useful when embedding inside `test.projects`). */
  name?: string;
  /** Options forwarded to `rsgWebPlugin(...)`. */
  plugin?: RsgWebPluginOptions;
  /** Additional Vite plugins appended after `rsgWebPlugin(...)`. */
  plugins?: PluginOption[];
  /**
   * Vitest Browser Mode provider instance (e.g. `playwright()` from `@vitest/browser-playwright`).
   */
  provider?: unknown;
  /** Target browser name for the default single instance (default: `"chromium"`). Ignored when `instances` is provided. */
  browser?: string;
  /** Explicit browser instances array (defaults to `[{ browser: options.browser ?? "chromium" }]`). */
  instances?: RsgVitestBrowserInstanceOption[];
  /** Run browser headlessly (default: `true`). */
  headless?: boolean;
  /** TV stage resolution preset for default viewport (default: `"1080p"` → `1920×1080`; `"720p"` → `1280×720`). */
  resolution?: RsgVitestBrowserResolution;
  /** Explicit browser viewport override (takes precedence over `resolution`). */
  viewport?: RsgVitestBrowserViewport;
  /** Setup files executed before each browser test file (default: `["@rsg-web/core/shims"]`). */
  setupFiles?: string[];
  /** Test file glob patterns (default: `["src/**\/*.browser.test.{ts,tsx}", "test/**\/*.browser.test.{ts,tsx}"]`). */
  include?: string[];
  /** Additional resolve aliases merged after `loadTsconfigAliases(cwd)`. */
  alias?: ViteAliasEntry[];
  /** Automatically discover `tsconfig.json` `paths`/`baseUrl` aliases (default: `true`). */
  tsconfigAliases?: boolean;
  /** Attribute used by Vitest browser locators `getByTestId()` (default: `"data-rsg-id"`). */
  testIdAttribute?: string;
  /** Capture failure screenshots in browser mode (default: `false`). */
  screenshotFailures?: boolean;
  /** Optional Vite `publicDir` override for serving `pkg:/` assets during browser tests. */
  publicDir?: string | false;
  /** Additional Vitest `test` options merged into the generated config. */
  test?: Record<string, unknown>;
}

export interface RsgVitestBrowserConfig {
  plugins: PluginOption[];
  publicDir?: string | false;
  oxc: {
    jsx: "preserve";
  };
  resolve: {
    alias: ViteAliasEntry[];
    conditions: string[];
    dedupe: string[];
  };
  optimizeDeps: {
    exclude: string[];
    rolldownOptions: {
      transform: {
        jsx: "preserve";
      };
    };
  };
  test: {
    name?: string;
    setupFiles: string[];
    include: string[];
    browser: {
      enabled: true;
      headless: boolean;
      provider?: unknown;
      viewport: RsgVitestBrowserViewport;
      instances: RsgVitestBrowserInstanceOption[];
      locators: {
        testIdAttribute: string;
      };
      screenshotFailures: boolean;
    };
    [key: string]: unknown;
  };
}

export const DEFAULT_VITEST_BROWSER_INCLUDE = [
  "src/**/*.browser.test.{ts,tsx}",
  "test/**/*.browser.test.{ts,tsx}",
];

export const DEFAULT_VITEST_BROWSER_SETUP_FILES = ["@rsg-web/core/shims"];

const BROWSER_DEDUPE = [
  "solid-js",
  "@rsg-web/core",
  "@roku-sdk/solid",
  "@roku-sdk/common",
  "@roku-sdk/interfaces",
];

const BROWSER_OPTIMIZE_EXCLUDE = [
  "@rsg-web/core",
  "@roku-sdk/solid",
  "@roku-sdk/components",
  "@roku-sdk/navigation",
  "@roku-sdk/rsg-ts",
  "@roku-sdk/runtime",
  "@roku-sdk/common",
  "@roku-sdk/interfaces",
  "@roku-sdk/ts-core",
  "@roku-sdk/text-layout",
  "@roku-sdk/flex-grid",
  "@roku-sdk/slideshow",
];

export function resolveVitestBrowserViewport(
  resolution: RsgVitestBrowserResolution = "1080p",
  override?: RsgVitestBrowserViewport
): RsgVitestBrowserViewport {
  if (override) {
    return { width: override.width, height: override.height };
  }
  return resolution === "720p" ? { width: 1280, height: 720 } : { width: 1920, height: 1080 };
}

export function createRsgVitestBrowserConfig(
  options: RsgVitestBrowserOptions = {}
): RsgVitestBrowserConfig {
  const cwd = options.cwd ?? process.cwd();
  const viewport = resolveVitestBrowserViewport(options.resolution ?? "1080p", options.viewport);
  const tsconfigAliases = options.tsconfigAliases === false ? [] : loadTsconfigAliases(cwd);
  const alias = [...tsconfigAliases, ...(options.alias ?? [])];
  const instances: RsgVitestBrowserInstanceOption[] =
    options.instances && options.instances.length > 0
      ? options.instances.map((inst) => ({ ...inst }))
      : [{ browser: options.browser ?? "chromium" }];

  const browserConfig: RsgVitestBrowserConfig["test"]["browser"] = {
    enabled: true,
    headless: options.headless ?? true,
    viewport,
    instances,
    locators: {
      testIdAttribute: options.testIdAttribute ?? "data-rsg-id",
    },
    screenshotFailures: options.screenshotFailures ?? false,
    ...(options.provider !== undefined ? { provider: options.provider } : {}),
  };

  const extraTest = options.test ?? {};
  const extraBrowser =
    extraTest.browser && typeof extraTest.browser === "object"
      ? (extraTest.browser as Record<string, unknown>)
      : {};

  const config: RsgVitestBrowserConfig = {
    plugins: [rsgWebPlugin(options.plugin), ...(options.plugins ?? [])],
    ...(options.publicDir !== undefined ? { publicDir: options.publicDir } : {}),
    // Keep Vite 8's Oxc dependency scanner from rewriting RSG JSX into `react/jsx-dev-runtime` before Babel runs.
    oxc: {
      jsx: "preserve",
    },
    resolve: {
      alias,
      conditions: ["development", "browser"],
      dedupe: [...BROWSER_DEDUPE],
    },
    optimizeDeps: {
      exclude: [...BROWSER_OPTIMIZE_EXCLUDE],
      // Prevent Vite 8's Rolldown dependency scanner from emitting `react/jsx-dev-runtime` on RSG `.tsx` test files.
      rolldownOptions: {
        transform: {
          jsx: "preserve",
        },
      },
    },
    test: {
      ...extraTest,
      ...(options.name !== undefined ? { name: options.name } : {}),
      setupFiles: options.setupFiles ?? [...DEFAULT_VITEST_BROWSER_SETUP_FILES],
      include: options.include ?? [...DEFAULT_VITEST_BROWSER_INCLUDE],
      browser: {
        ...browserConfig,
        ...extraBrowser,
      },
    },
  };

  return config;
}
