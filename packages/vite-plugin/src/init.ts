import fs from "node:fs";
import path from "node:path";

import { discoverPkgRoot, discoverPreviewEntry } from "./preview.js";

export interface ParsedInitCliArgs {
  command: "init";
  entry?: string;
  pkgRoot?: string;
  playwright: boolean;
  dryRun: boolean;
  force: boolean;
  help: boolean;
}

export type ScaffoldFileStatus =
  | "created"
  | "skipped"
  | "overwritten"
  | "would-create"
  | "would-overwrite"
  | "would-skip";

export interface ScaffoldedFileResult {
  relativePath: string;
  absolutePath: string;
  status: ScaffoldFileStatus;
}

export interface ScaffoldRsgProjectOptions {
  cwd?: string;
  entry?: string;
  pkgRoot?: string;
  playwright?: boolean;
  dryRun?: boolean;
  force?: boolean;
}

export interface ScaffoldRsgProjectResult {
  files: ScaffoldedFileResult[];
  entryImport: string;
  entryPath: string;
  entryExists: boolean;
  pkgRoot: string;
  pkgRootOption: string;
}

export function formatInitCliHelp(): string {
  return [
    "rsg-web init — scaffold Vite, Vitest, and optional Playwright preview config",
    "",
    "Usage:",
    "  rsg-web init [options]",
    "",
    "Options:",
    "  -e, --entry <path>     Root component entry file (auto-discovers or defaults to src/App.tsx)",
    "      --pkg-root <dir>   Base directory for pkg:/ assets (default: public/ if present, else .)",
    "      --playwright       Also scaffold playwright.config.ts and tests/visual/stage.spec.ts",
    "      --dry-run          Print planned actions without writing files to disk",
    "      --force            Overwrite existing files instead of skipping them",
    "  -h, --help             Show this help message",
    "",
  ].join("\n");
}

export function parseInitCliArgs(argv: string[]): ParsedInitCliArgs {
  const result: ParsedInitCliArgs = {
    command: "init",
    playwright: false,
    dryRun: false,
    force: false,
    help: false,
  };

  let index = argv[0] === "init" ? 1 : 0;

  for (; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") {
      result.help = true;
      continue;
    }
    if (arg === "--playwright") {
      result.playwright = true;
      continue;
    }
    if (arg === "--dry-run") {
      result.dryRun = true;
      continue;
    }
    if (arg === "--force") {
      result.force = true;
      continue;
    }
    if (arg === "-e" || arg === "--entry") {
      const next = argv[++index];
      if (!next || next.trim().length === 0) {
        throw new Error(`Missing value for ${arg}.`);
      }
      result.entry = next;
      continue;
    }
    if (arg.startsWith("--entry=")) {
      const value = arg.slice("--entry=".length);
      if (!value || value.trim().length === 0) {
        throw new Error("Missing value for --entry.");
      }
      result.entry = value;
      continue;
    }
    if (arg === "--pkg-root") {
      const next = argv[++index];
      if (!next || next.trim().length === 0) {
        throw new Error("Missing value for --pkg-root.");
      }
      result.pkgRoot = next;
      continue;
    }
    if (arg.startsWith("--pkg-root=")) {
      const value = arg.slice("--pkg-root=".length);
      if (!value || value.trim().length === 0) {
        throw new Error("Missing value for --pkg-root.");
      }
      result.pkgRoot = value;
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown option "${arg}". Run "rsg-web init --help" for usage.`);
    }
    throw new Error(`Unexpected positional argument "${arg}". Run "rsg-web init --help" for usage.`);
  }

  return result;
}

function toEntryImportSpecifier(cwd: string, entryPath: string): string {
  const previewDir = path.join(cwd, "src");
  const rel = path
    .relative(previewDir, entryPath)
    .replace(/\\/g, "/")
    .replace(/\.[jt]sx?$/i, "");
  if (rel.startsWith(".")) {
    return rel;
  }
  return `./${rel}`;
}

function toPkgRootConfigValue(cwd: string, pkgRoot: string): string {
  const rel = path.relative(cwd, pkgRoot).replace(/\\/g, "/");
  if (rel === "") {
    return ".";
  }
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
    return rel;
  }
  return pkgRoot.replace(/\\/g, "/");
}

function renderViteConfigTemplate(pkgRootOption: string): string {
  return [
    'import { loadTsconfigAliases, rsgWebPlugin } from "@rsg-web/vite-plugin";',
    'import { defineConfig } from "vite";',
    "",
    "export default defineConfig({",
    "  plugins: [",
    "    rsgWebPlugin({",
    `      pkgRoot: ${JSON.stringify(pkgRootOption)},`,
    '      previewHtml: "preview.html",',
    "    }),",
    "  ],",
    "  resolve: {",
    "    alias: loadTsconfigAliases(process.cwd()),",
    "  },",
    "  server: {",
    "    port: 5173,",
    "  },",
    "});",
    "",
  ].join("\n");
}

function renderVitestConfigTemplate(): string {
  return [
    'import { loadTsconfigAliases, rsgWebPlugin } from "@rsg-web/vite-plugin";',
    'import { defineConfig } from "vitest/config";',
    "",
    "export default defineConfig({",
    "  plugins: [rsgWebPlugin()],",
    "  resolve: {",
    "    alias: loadTsconfigAliases(process.cwd()),",
    '    conditions: ["development", "browser"],',
    "  },",
    "  test: {",
    '    environment: "happy-dom",',
    '    setupFiles: ["@rsg-web/core/shims"],',
    "    server: {",
    "      deps: {",
    "        inline: [/solid-js/, /@roku-sdk/, /@rsg-web\\/core/],",
    "      },",
    "    },",
    '    include: ["src/**/*.test.{ts,tsx}", "test/**/*.test.{ts,tsx}"],',
    "  },",
    "});",
    "",
  ].join("\n");
}

function renderPreviewHtmlTemplate(): string {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "  <head>",
    '    <meta charset="UTF-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    "    <title>rsg-web Preview</title>",
    "    <style>",
    "      html,",
    "      body,",
    "      #app {",
    "        margin: 0;",
    "        padding: 0;",
    "        width: 100%;",
    "        height: 100%;",
    "        overflow: hidden;",
    "        background: #0a0a0c;",
    "      }",
    "    </style>",
    "  </head>",
    "  <body>",
    '    <div id="app"></div>',
    '    <script type="module" src="/src/preview.tsx"></script>',
    "  </body>",
    "</html>",
    "",
  ].join("\n");
}

function renderPreviewEntryTemplate(entryImport: string, entryExists: boolean): string {
  const placeholderNote = entryExists
    ? []
    : [`// Entry file not found during init; create ${entryImport}.tsx or update this import.`];

  return [
    'import "@rsg-web/core/shims";',
    "",
    'import type { RemoteKeyEvent } from "@roku-sdk/interfaces";',
    'import { createSignal, type JSX } from "@roku-sdk/solid";',
    'import { createKeyboardFocusBridge, mountRsgAppWithHmr } from "@rsg-web/core";',
    'import { appInfo, manifest } from "virtual:rsg-web/manifest";',
    "",
    ...placeholderNote,
    `import * as EntryModule from ${JSON.stringify(entryImport)};`,
    "",
    "interface PreviewRootProps {",
    "  keyEvent: RemoteKeyEvent | null;",
    "  focusActive: boolean;",
    "  setHandledKeys: (keys: Record<string, boolean>) => void;",
    "  launchParams: Record<string, string>;",
    "  inputParams: Record<string, string> | null;",
    "}",
    "",
    "type PreviewRootComponent = (props: PreviewRootProps) => JSX.Element;",
    "",
    "function readUrlSearchParams(): Record<string, string> {",
    "  const params: Record<string, string> = {};",
    "  new URLSearchParams(window.location.search).forEach((value, key) => {",
    "    params[key] = value;",
    "  });",
    "  return params;",
    "}",
    "",
    "const entryExports = EntryModule as unknown as Record<string, unknown>;",
    "const resolvedEntry =",
    '  typeof entryExports.default === "function"',
    "    ? (entryExports.default as PreviewRootComponent)",
    '    : typeof entryExports.App === "function"',
    "      ? (entryExports.App as PreviewRootComponent)",
    "      : null;",
    "",
    'const container = document.getElementById("app");',
    "if (!container) {",
    '  throw new Error("Missing #app container in preview.html");',
    "}",
    "",
    "const initialLaunchParams = readUrlSearchParams();",
    "const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);",
    "const [focusActive, setFocusActive] = createSignal(true);",
    "const [launchParams, setLaunchParams] =",
    "  createSignal<Record<string, string>>(initialLaunchParams);",
    "const [inputParams, setInputParams] = createSignal<Record<string, string> | null>(null);",
    "let handledKeys: Record<string, boolean> | undefined;",
    "",
    "const setHandledKeys = (keys: Record<string, boolean>) => {",
    "  handledKeys = keys;",
    "};",
    "",
    "const focusBridge = createKeyboardFocusBridge({",
    "  onKeyEvent: (event) => setKeyEvent(event),",
    "  isFocusActive: () => focusActive(),",
    "  getHandledKeys: () => handledKeys,",
    "});",
    "const detachBridge = focusBridge.attach(window);",
    "",
    "mountRsgAppWithHmr(",
    "  () => {",
    "    if (!resolvedEntry) {",
    "      throw new Error(",
    `        ${JSON.stringify(`Preview entry "${entryImport}" must export a default component or named App component.`)}`,
    "      );",
    "    }",
    "    const RootApp = resolvedEntry;",
    "    return (",
    "      <RootApp",
    "        keyEvent={keyEvent()}",
    "        focusActive={focusActive()}",
    "        setHandledKeys={setHandledKeys}",
    "        launchParams={launchParams()}",
    "        inputParams={inputParams()}",
    "      />",
    "    );",
    "  },",
    "  {",
    "    container,",
    "    hot: import.meta.hot,",
    "    runtime: {",
    "      manifest,",
    "      appInfo,",
    "      launchParams: initialLaunchParams,",
    "    },",
    "    onModalOpenChange: (isOpen) => setFocusActive(!isOpen),",
    "    hud: {",
    "      focusBridge,",
    "      onLaunchParams: (params) => setLaunchParams({ ...params }),",
    "      onInputParams: (params) => setInputParams({ ...params }),",
    "    },",
    "    onBeforeDispose: () => {",
    "      detachBridge();",
    "    },",
    "  }",
    ");",
    "",
  ].join("\n");
}

function renderEnvDtsTemplate(): string {
  return [
    '/// <reference types="vite/client" />',
    '/// <reference types="@rsg-web/vite-plugin/env" />',
    "",
  ].join("\n");
}

function renderPlaywrightConfigTemplate(): string {
  return [
    'import { defineConfig } from "@playwright/test";',
    "",
    "export default defineConfig({",
    '  testDir: "./tests/visual",',
    '  snapshotPathTemplate: "{testDir}/__snapshots__/{arg}{ext}",',
    "  fullyParallel: true,",
    "  forbidOnly: Boolean(process.env.CI),",
    "  retries: process.env.CI ? 1 : 0,",
    "  use: {",
    '    baseURL: "http://127.0.0.1:4173",',
    "    viewport: { width: 1920, height: 1080 },",
    "    deviceScaleFactor: 1,",
    '    colorScheme: "dark",',
    "  },",
    "  expect: {",
    "    toHaveScreenshot: {",
    "      threshold: 0.2,",
    "      maxDiffPixelRatio: 0.01,",
    '      animations: "disabled",',
    "    },",
    "  },",
    '  projects: [{ name: "chromium", use: { browserName: "chromium" } }],',
    "  webServer: {",
    '    command: "pnpm vite --host 127.0.0.1 --port 4173 --strictPort",',
    '    url: "http://127.0.0.1:4173/preview.html",',
    "    reuseExistingServer: !process.env.CI,",
    "    timeout: 60_000,",
    "  },",
    "});",
    "",
  ].join("\n");
}

function renderVisualSpecTemplate(): string {
  return [
    'import { expect, test } from "@playwright/test";',
    "",
    'test("renders initial 1920x1080 stage", async ({ page }) => {',
    '  await page.goto("/preview.html");',
    `  const stage = page.locator('[data-rsg-stage="1920x1080"]');`,
    "  await expect(stage).toBeVisible();",
    "",
    "  await page.evaluate(async () => {",
    "    if (document.fonts) {",
    "      await document.fonts.ready;",
    "    }",
    '    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>("[data-rsg-poster-img]"));',
    "    await Promise.all(",
    "      imgs.map((img) =>",
    "        img.complete",
    "          ? Promise.resolve()",
    "          : new Promise<void>((resolve) => {",
    '              img.addEventListener("load", () => resolve(), { once: true });',
    '              img.addEventListener("error", () => resolve(), { once: true });',
    "            })",
    "      )",
    "    );",
    "    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));",
    "  });",
    "",
    '  await page.addStyleTag({ content: "[data-rsg-hud] { display: none !important; }" });',
    '  await expect(stage).toHaveScreenshot("stage-initial.png");',
    "});",
    "",
  ].join("\n");
}

function resolveInitEntry(
  cwd: string,
  explicitEntry?: string
): { entryPath: string; entryExists: boolean } {
  if (explicitEntry) {
    const resolved = path.resolve(cwd, explicitEntry);
    const exists = fs.existsSync(resolved) && fs.statSync(resolved).isFile();
    return { entryPath: resolved, entryExists: exists };
  }

  try {
    const discovered = discoverPreviewEntry(cwd);
    return { entryPath: discovered, entryExists: true };
  } catch {
    return { entryPath: path.join(cwd, "src", "App.tsx"), entryExists: false };
  }
}

export function scaffoldRsgProject(
  options: ScaffoldRsgProjectOptions = {}
): ScaffoldRsgProjectResult {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const dryRun = options.dryRun === true;
  const force = options.force === true;
  const playwright = options.playwright === true;

  const { entryPath, entryExists } = resolveInitEntry(cwd, options.entry);
  const entryImport = toEntryImportSpecifier(cwd, entryPath);
  const pkgRoot = discoverPkgRoot(cwd, options.pkgRoot);
  const pkgRootOption = toPkgRootConfigValue(cwd, pkgRoot);

  const plannedFiles: Array<{ relativePath: string; content: string }> = [
    { relativePath: "vite.config.ts", content: renderViteConfigTemplate(pkgRootOption) },
    { relativePath: "vitest.config.ts", content: renderVitestConfigTemplate() },
    { relativePath: "preview.html", content: renderPreviewHtmlTemplate() },
    {
      relativePath: "src/preview.tsx",
      content: renderPreviewEntryTemplate(entryImport, entryExists),
    },
    { relativePath: "src/rsg-web-env.d.ts", content: renderEnvDtsTemplate() },
  ];

  if (playwright) {
    plannedFiles.push(
      { relativePath: "playwright.config.ts", content: renderPlaywrightConfigTemplate() },
      { relativePath: "tests/visual/stage.spec.ts", content: renderVisualSpecTemplate() }
    );
  }

  const files: ScaffoldedFileResult[] = [];

  for (const planned of plannedFiles) {
    const absolutePath = path.join(cwd, planned.relativePath);
    const exists = fs.existsSync(absolutePath);

    if (dryRun) {
      const status: ScaffoldFileStatus = exists
        ? force
          ? "would-overwrite"
          : "would-skip"
        : "would-create";
      files.push({ relativePath: planned.relativePath, absolutePath, status });
      continue;
    }

    if (exists && !force) {
      files.push({ relativePath: planned.relativePath, absolutePath, status: "skipped" });
      continue;
    }

    fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
    fs.writeFileSync(absolutePath, planned.content, "utf8");
    files.push({
      relativePath: planned.relativePath,
      absolutePath,
      status: exists ? "overwritten" : "created",
    });
  }

  return {
    files,
    entryImport,
    entryPath,
    entryExists,
    pkgRoot,
    pkgRootOption,
  };
}

function formatActionLabel(status: ScaffoldFileStatus): string {
  switch (status) {
    case "created":
      return "create";
    case "overwritten":
      return "overwrite";
    case "skipped":
      return "skip (exists)";
    case "would-create":
      return "create (dry-run)";
    case "would-overwrite":
      return "overwrite (dry-run)";
    case "would-skip":
      return "skip (exists, dry-run)";
  }
}

export function formatScaffoldSummary(
  result: ScaffoldRsgProjectResult,
  options: { dryRun?: boolean; playwright?: boolean } = {}
): string {
  const lines: string[] = [
    options.dryRun
      ? "[rsg-web] Dry run — planned scaffold actions (no files written):"
      : "[rsg-web] Scaffolded rsg-web configuration:",
  ];

  for (const file of result.files) {
    lines.push(`  ${formatActionLabel(file.status).padEnd(24)} ${file.relativePath}`);
  }

  if (!result.entryExists) {
    lines.push(
      `[rsg-web] Note: entry "${result.entryImport}" was not found yet; create it or pass --entry <path>.`
    );
  }

  const skippedCount = result.files.filter(
    (f) => f.status === "skipped" || f.status === "would-skip"
  ).length;
  if (skippedCount > 0) {
    lines.push(
      `[rsg-web] ${skippedCount} existing file(s) skipped. Re-run with --force to overwrite.`
    );
  }

  lines.push(
    "",
    "[rsg-web] Suggested package.json scripts:",
    '  "preview:web": "vite --open /preview.html"',
    '  "test:web": "vitest run"'
  );
  if (options.playwright) {
    lines.push('  "test:visual": "playwright test"');
  }

  return lines.join("\n");
}
