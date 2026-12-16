import fs from "node:fs";
import path from "node:path";
import type { Plugin, ViteDevServer } from "vite";

import type { RsgEcpOptions } from "./ecp.js";
import { rsgWebPlugin } from "./index.js";
import {
  discoverRokuConfig,
  discoverRsgManifest,
  resolveManifestIconPath,
  type ManifestResolution,
  type ParsedRsgManifest,
} from "./manifest.js";
import { loadTsconfigAliases } from "./tsconfigPaths.js";

export const VIRTUAL_PREVIEW_ENTRY_URL = "/@rsg-web-preview-entry.tsx";
export const VIRTUAL_PREVIEW_ENTRY_ID = "\0rsg-web-preview-entry.tsx";

export const DEFAULT_ENTRY_CANDIDATES = [
  "src/index.tsx",
  "src/App.tsx",
  "src/main.tsx",
  "src/index.jsx",
  "src/App.jsx",
  "src/main.jsx",
  "src/index.ts",
  "src/main.ts",
  "index.tsx",
  "App.tsx",
  "index.ts",
] as const;

export interface ParsedPreviewCliArgs {
  command: "preview" | "help";
  entry?: string;
  port: number;
  host: string;
  pkgRoot?: string;
  resolution?: ManifestResolution;
  title?: string;
  css?: string[];
  ecp: boolean;
  ecpPort?: number;
  ecpLiveRegistry?: boolean;
  ecpPluginInstall?: boolean;
  ecpConsolePort?: number;
  strictFetch?: boolean;
  corsProxy: boolean;
  open: boolean;
  help: boolean;
}

export interface RsgPreviewServerOptions {
  cwd?: string;
  entry?: string;
  port?: number;
  host?: string;
  pkgRoot?: string;
  manifestPath?: string | false;
  resolution?: ManifestResolution;
  title?: string;
  css?: string | string[];
  ecp?: boolean | RsgEcpOptions;
  ecpPort?: number;
  ecpLiveRegistry?: boolean;
  ecpPluginInstall?: boolean;
  ecpConsolePort?: number;
  strictFetch?: boolean;
  corsProxy?: boolean;
  open?: boolean;
  /** Verify `@rsg-web/core/shims` is resolvable from `cwd` before booting Vite (default: true). */
  checkCorePackage?: boolean;
  logLevel?: "info" | "warn" | "error" | "silent";
}

export interface StartedPreviewServer {
  server: ViteDevServer;
  url: string;
  port: number;
  ecpUrl?: string;
  ecpPort?: number;
  consolePort?: number;
  resolution: ManifestResolution;
  title: string;
  manifest?: ParsedRsgManifest;
  manifestPath?: string;
  entryPath: string;
  pkgRoot: string;
  cssPaths?: string[];
  close: () => Promise<void>;
}

export interface VirtualBootstrapCodeOptions {
  cwd: string;
  entryPath: string;
  cssPaths?: string[];
  ecp?: boolean;
  strictFetch?: boolean;
  corsProxy?: boolean;
  resolution?: ManifestResolution;
  title?: string;
  manifest?: ParsedRsgManifest | null;
}

export function formatCliHelp(): string {
  return [
    "rsg-web — local browser preview & scaffolding CLI for RSG 2.0 SolidJS applications",
    "",
    "Usage:",
    "  rsg-web preview [entry] [options]",
    "  rsg-web init [options]",
    "  rsg-web hermes <check|run> [entry-or-bundle] [options]",
    "",
    "Preview options:",
    "  -e, --entry <path>            Entry component file (auto-discovers src/index.tsx, src/App.tsx, src/main.tsx)",
    "  -p, --port <number>           Dev server port (default: 5173)",
    "      --host [host]             Host to bind (default: localhost)",
    "      --pkg-root <dir>          Base directory for pkg:/ assets (default: public/, pkg/, or cwd)",
    "      --resolution <720p|1080p> Stage resolution (default: inferred from manifest ui_resolutions or 1080p)",
    "      --title <name>            Override HTML <title> and AppInfo.title",
    "      --css <path>              Inject custom stylesheet (e.g. @font-face); repeatable",
    "      --ecp                     Enable localhost-only ECP-compatible HTTP control bridge + browser relay",
    "      --ecp-port <number>       Expose ECP bridge on a dedicated 127.0.0.1-only port (e.g. 8060; implies --ecp)",
    "      --ecp-live-registry       Serve live Registry shim sections on GET /query/registry/dev (implies --ecp)",
    "      --ecp-plugin-install      Enable local mock package-reload hook at /plugin_install (implies --ecp)",
    "      --ecp-console-port <num>  Expose 127.0.0.1-only TCP dev-console stream (e.g. 8085; implies --ecp)",
    "      --strict-fetch            Enable strict Roku OS firmware fetch compatibility mode",
    "      --cors-proxy              Enable dev-server CORS proxy middleware + browser fetch helper",
    "      --open                    Open preview automatically in default browser",
    "  -h, --help                    Show this help message",
    "",
    "Init options (run `rsg-web init --help` for details):",
    "  -e, --entry <path>            Root component entry file (auto-discovers or defaults to src/App.tsx)",
    "      --pkg-root <dir>          Base directory for pkg:/ assets (default: public/ or pkg/ if present)",
    "      --playwright              Also scaffold playwright.config.ts and tests/visual/stage.spec.ts",
    "      --dry-run                 Print planned file actions without writing to disk",
    "      --force                   Overwrite existing files instead of skipping them",
    "",
  ].join("\n");
}

function parsePort(raw: string, flagName = "--port"): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0 || num > 65535) {
    throw new Error(`Invalid ${flagName} value "${raw}". Expected an integer between 0 and 65535.`);
  }
  return num;
}

function parseResolution(raw: string): ManifestResolution {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "720p" || normalized === "1080p") {
    return normalized;
  }
  throw new Error(`Invalid --resolution value "${raw}". Expected "720p" or "1080p".`);
}

export function parsePreviewCliArgs(argv: string[]): ParsedPreviewCliArgs {
  const result: ParsedPreviewCliArgs = {
    command: "preview",
    port: 5173,
    host: "localhost",
    ecp: false,
    corsProxy: false,
    open: false,
    help: false,
  };

  let index = 0;
  if (argv[0] && !argv[0].startsWith("-")) {
    if (argv[0] === "preview") {
      result.command = "preview";
      index = 1;
    } else if (argv[0] === "help") {
      result.command = "help";
      result.help = true;
      return result;
    } else {
      throw new Error(`Unknown command "${argv[0]}". Run "rsg-web --help" for usage.`);
    }
  }

  for (; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") {
      result.help = true;
      result.command = "help";
      continue;
    }
    if (arg === "--ecp") {
      result.ecp = true;
      continue;
    }
    if (arg === "--ecp-port") {
      const next = argv[++index];
      if (!next) {
        throw new Error("Missing value for --ecp-port.");
      }
      result.ecpPort = parsePort(next, "--ecp-port");
      result.ecp = true;
      continue;
    }
    if (arg.startsWith("--ecp-port=")) {
      result.ecpPort = parsePort(arg.slice("--ecp-port=".length), "--ecp-port");
      result.ecp = true;
      continue;
    }
    if (arg === "--ecp-live-registry") {
      result.ecpLiveRegistry = true;
      result.ecp = true;
      continue;
    }
    if (arg === "--ecp-plugin-install") {
      result.ecpPluginInstall = true;
      result.ecp = true;
      continue;
    }
    if (arg === "--ecp-console-port") {
      const next = argv[++index];
      if (!next) {
        throw new Error("Missing value for --ecp-console-port.");
      }
      result.ecpConsolePort = parsePort(next, "--ecp-console-port");
      result.ecp = true;
      continue;
    }
    if (arg.startsWith("--ecp-console-port=")) {
      result.ecpConsolePort = parsePort(
        arg.slice("--ecp-console-port=".length),
        "--ecp-console-port"
      );
      result.ecp = true;
      continue;
    }
    if (arg === "--strict-fetch") {
      result.strictFetch = true;
      continue;
    }
    if (arg === "--resolution") {
      const next = argv[++index];
      if (!next) {
        throw new Error("Missing value for --resolution.");
      }
      result.resolution = parseResolution(next);
      continue;
    }
    if (arg.startsWith("--resolution=")) {
      result.resolution = parseResolution(arg.slice("--resolution=".length));
      continue;
    }
    if (arg === "--title") {
      const next = argv[++index];
      if (!next) {
        throw new Error("Missing value for --title.");
      }
      result.title = next;
      continue;
    }
    if (arg.startsWith("--title=")) {
      const value = arg.slice("--title=".length);
      if (!value) {
        throw new Error("Missing value for --title.");
      }
      result.title = value;
      continue;
    }
    if (arg === "--css") {
      const next = argv[++index];
      if (!next || next.trim().length === 0) {
        throw new Error("Missing value for --css.");
      }
      (result.css ??= []).push(next);
      continue;
    }
    if (arg.startsWith("--css=")) {
      const value = arg.slice("--css=".length);
      if (!value || value.trim().length === 0) {
        throw new Error("Missing value for --css.");
      }
      (result.css ??= []).push(value);
      continue;
    }
    if (arg === "--cors-proxy") {
      result.corsProxy = true;
      continue;
    }
    if (arg === "--open") {
      result.open = true;
      continue;
    }
    if (arg === "-p" || arg === "--port") {
      const next = argv[++index];
      if (!next) {
        throw new Error(`Missing value for ${arg}.`);
      }
      result.port = parsePort(next, arg);
      continue;
    }
    if (arg.startsWith("--port=")) {
      result.port = parsePort(arg.slice("--port=".length), "--port");
      continue;
    }
    if (arg === "--host") {
      const next = argv[index + 1];
      if (next && !next.startsWith("-")) {
        result.host = next;
        index++;
      } else {
        result.host = "0.0.0.0";
      }
      continue;
    }
    if (arg.startsWith("--host=")) {
      result.host = arg.slice("--host=".length) || "localhost";
      continue;
    }
    if (arg === "-e" || arg === "--entry") {
      const next = argv[++index];
      if (!next) {
        throw new Error(`Missing value for ${arg}.`);
      }
      result.entry = next;
      continue;
    }
    if (arg.startsWith("--entry=")) {
      result.entry = arg.slice("--entry=".length);
      continue;
    }
    if (arg === "--pkg-root") {
      const next = argv[++index];
      if (!next) {
        throw new Error("Missing value for --pkg-root.");
      }
      result.pkgRoot = next;
      continue;
    }
    if (arg.startsWith("--pkg-root=")) {
      result.pkgRoot = arg.slice("--pkg-root=".length);
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown option "${arg}". Run "rsg-web --help" for usage.`);
    }
    if (!result.entry) {
      result.entry = arg;
    } else {
      throw new Error(`Unexpected extra positional argument "${arg}".`);
    }
  }

  return result;
}

export function discoverPreviewEntry(cwd: string, explicitEntry?: string): string {
  const baseDir = path.resolve(cwd);
  if (explicitEntry) {
    const resolved = path.resolve(baseDir, explicitEntry);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`Preview entry file not found: ${resolved}`);
    }
    return resolved;
  }

  const rokuConfig = discoverRokuConfig(baseDir);
  if (rokuConfig?.entryPoint) {
    const configEntry = path.resolve(baseDir, rokuConfig.entryPoint);
    if (fs.existsSync(configEntry) && fs.statSync(configEntry).isFile()) {
      return configEntry;
    }
  }

  for (const candidate of DEFAULT_ENTRY_CANDIDATES) {
    const fullPath = path.join(baseDir, candidate);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      return fullPath;
    }
  }

  throw new Error(
    `Could not auto-discover an RSG 2.0 entry file in ${baseDir}. Checked: roku-config.ts entryPoint, ${DEFAULT_ENTRY_CANDIDATES.join(", ")}. Pass --entry <path> to specify one explicitly.`
  );
}

export function discoverPkgRoot(cwd: string, explicitPkgRoot?: string): string {
  const baseDir = path.resolve(cwd);
  if (explicitPkgRoot) {
    return path.resolve(baseDir, explicitPkgRoot);
  }
  for (const candidate of ["public", "pkg"]) {
    const candidateDir = path.join(baseDir, candidate);
    if (fs.existsSync(candidateDir) && fs.statSync(candidateDir).isDirectory()) {
      return candidateDir;
    }
  }
  return baseDir;
}

export function assertCorePackageInstalled(cwd: string): string {
  const baseDir = path.resolve(cwd);
  let current = baseDir;
  while (true) {
    const candidate = path.join(current, "node_modules", "@rsg-web", "core", "package.json");
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  throw new Error(
    `Cannot resolve "@rsg-web/core" from ${baseDir}. Install it alongside @rsg-web/vite-plugin (e.g. "pnpm add -D @rsg-web/core").`
  );
}

export function resolvePreviewCssPaths(cwd: string, css?: string | string[]): string[] {
  if (!css) {
    return [];
  }
  const rawEntries = Array.isArray(css) ? css : [css];
  const baseDir = path.resolve(cwd);
  const seen = new Set<string>();
  const resolvedPaths: string[] = [];

  for (const rawEntry of rawEntries) {
    const trimmed = rawEntry.trim();
    if (!trimmed) {
      throw new Error("Invalid --css value: expected a non-empty file path.");
    }
    const resolved = path.resolve(baseDir, trimmed);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`Preview stylesheet file not found: ${resolved}`);
    }
    if (!seen.has(resolved)) {
      seen.add(resolved);
      resolvedPaths.push(resolved);
    }
  }

  return resolvedPaths;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function createVirtualPreviewHtml(
  title = "rsg-web Preview",
  cssUrls: string[] = []
): string {
  const stylesheetLinks = cssUrls.map(
    (href) => `    <link rel="stylesheet" href="${escapeHtml(href)}" />`
  );

  return [
    "<!doctype html>",
    '<html lang="en">',
    "  <head>",
    '    <meta charset="UTF-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `    <title>${escapeHtml(title)}</title>`,
    "    <style>",
    "      html, body, #app {",
    "        margin: 0;",
    "        padding: 0;",
    "        width: 100%;",
    "        height: 100%;",
    "        overflow: hidden;",
    "        background: #0a0a0c;",
    "      }",
    "    </style>",
    ...stylesheetLinks,
    "  </head>",
    "  <body>",
    '    <div id="app"></div>',
    `    <script type="module" src="${VIRTUAL_PREVIEW_ENTRY_URL}"></script>`,
    "  </body>",
    "</html>",
    "",
  ].join("\n");
}

function toViteImportSpecifier(cwd: string, targetFilePath: string): string {
  const rel = path.relative(cwd, targetFilePath).replace(/\\/g, "/");
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
    return `/${rel}`;
  }
  const normalized = targetFilePath.replace(/\\/g, "/");
  return normalized.startsWith("/") ? `/@fs${normalized}` : `/@fs/${normalized}`;
}

export function createVirtualBootstrapCode(options: VirtualBootstrapCodeOptions): string {
  const entryImport = toViteImportSpecifier(options.cwd, options.entryPath);
  const relativeEntry = path.relative(options.cwd, options.entryPath).replace(/\\/g, "/");
  const displayEntryPath =
    relativeEntry && !relativeEntry.startsWith("..") && !path.isAbsolute(relativeEntry)
      ? relativeEntry
      : options.entryPath.replace(/\\/g, "/");
  const resolution: ManifestResolution =
    options.resolution ?? options.manifest?.preferredResolution ?? "1080p";
  const stageDims =
    resolution === "720p" ? { width: 1280, height: 720 } : { width: 1920, height: 1080 };

  const manifestRaw = options.manifest?.raw ?? {};
  const appInfoOverrides: Record<string, string> = {};
  if (options.title) {
    appInfoOverrides.title = options.title;
  } else if (options.manifest?.title) {
    appInfoOverrides.title = options.manifest.title;
  }
  if (options.manifest?.subtitle !== undefined) {
    appInfoOverrides.subtitle = options.manifest.subtitle;
  }
  if (options.manifest?.version) {
    appInfoOverrides.version = options.manifest.version;
  }

  const clientImports: string[] = [];
  if (options.corsProxy) {
    clientImports.push("installCorsProxyFetch");
  }
  if (options.ecp) {
    clientImports.push("attachEcpBridge");
  }

  const coreImports = [
    "applyHudStateToMountOptions",
    "captureHudState",
    "createKeyboardFocusBridge",
    "dispatchRuntimeInput",
    "dispatchRuntimeLaunchParams",
    "hasRegisteredMainComponent",
    "mountRegisteredMainApp",
    "mountRsgApp",
    "resolvePreviewEntryComponent",
    "type DevHudStateSnapshot",
  ];

  const cssImports = (options.cssPaths ?? []).map(
    (cssPath) => `import ${JSON.stringify(toViteImportSpecifier(options.cwd, cssPath))};`
  );

  const lines: string[] = [
    'import "@rsg-web/core/shims";',
    ...(cssImports.length > 0 ? ["", ...cssImports] : []),
    "",
    'import type { RemoteKeyEvent } from "@roku-sdk/interfaces";',
    'import { createSignal } from "@roku-sdk/solid";',
    `import { ${coreImports.join(", ")} } from "@rsg-web/core";`,
  ];

  if (clientImports.length > 0) {
    lines.push(
      `import { ${clientImports.join(", ")} } from "@rsg-web/vite-plugin/client";`
    );
  }

  lines.push(`import * as EntryModule from ${JSON.stringify(entryImport)};`, "");

  if (options.corsProxy) {
    lines.push("const uninstallCorsProxy = installCorsProxyFetch();", "");
  }

  lines.push(
    'const container = document.getElementById("app");',
    "if (!container) {",
    '  throw new Error("[rsg-web preview] Missing #app container");',
    "}",
    "",
    `const INITIAL_STAGE = ${JSON.stringify(stageDims)};`,
    `const MANIFEST_RAW: Record<string, string> = ${JSON.stringify(manifestRaw)};`,
    `const APP_INFO_OVERRIDES: Record<string, string> = ${JSON.stringify(appInfoOverrides)};`,
    `const ENTRY_DISPLAY_PATH = ${JSON.stringify(displayEntryPath)};`,
    `const STRICT_FETCH = ${JSON.stringify(options.strictFetch === true)};`,
    "",
    "function formatModuleExports(mod: Record<string, unknown>): string {",
    '  const keys = Object.keys(mod).filter((key) => key !== "__esModule");',
    "  if (keys.length === 0) {",
    '    return "(none)";',
    "  }",
    '  return keys.map((key) => `${key} (${typeof mod[key]})`).join(", ");',
    "}",
    "",
    "function createInvalidEntryError(mod: Record<string, unknown>): Error {",
    "  const exported = formatModuleExports(mod);",
    "  const err = new Error(",
    '    `[rsg-web preview] Entry "${ENTRY_DISPLAY_PATH}" does not export a root component function or defineAnchorNode() tuple.\\n` +',
    '      `Exported keys: ${exported}.\\n` +',
    '      "Export a root component as `export default function App(...)`, `export function App(...)`, " +',
    '      "or `export default defineAnchorNode(descriptor, Component)`, " +',
    '      "or pass `--entry <path>` pointing to the component file (e.g. `rsg-web preview --entry src/App.tsx`)."',
    "  );",
    '  err.name = "InvalidPreviewEntryError";',
    "  return err;",
    "}",
    "",
    "function readUrlSearchParams(): Record<string, string> {",
    "  const params: Record<string, string> = {};",
    "  new URLSearchParams(window.location.search).forEach((value, key) => {",
    "    params[key] = value;",
    "  });",
    "  return params;",
    "}",
    "",
    "let lastLaunchParams: Record<string, string> = readUrlSearchParams();",
    "",
    "function mountEntry(",
    "  mod: Record<string, unknown>,",
    "  savedHudState?: DevHudStateSnapshot | null",
    "): () => DevHudStateSnapshot | null {",
    "  const TargetApp = resolvePreviewEntryComponent(mod);",
    "",
    "  const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);",
    "  const [focusActive, setFocusActive] = createSignal(true);",
    "  const [launchParams, setLaunchParams] = createSignal<Record<string, string>>({ ...lastLaunchParams });",
    "  const [inputParams, setInputParams] = createSignal<Record<string, string> | null>(null);",
    "  let handledKeys: Record<string, boolean> | undefined;",
    "",
    "  const setHandledKeys = (keys: Record<string, boolean>) => {",
    "    handledKeys = keys;",
    "  };",
    "",
    "  const bridge = createKeyboardFocusBridge({",
    "    onKeyEvent: (event) => setKeyEvent(event),",
    "    isFocusActive: () => focusActive(),",
    "    getHandledKeys: () => handledKeys,",
    "  });",
    "  const detachBridge = bridge.attach(window);",
    "",
    "  const applyLaunchParams = (params: Record<string, string>, appId = \"dev\") => {",
    "    lastLaunchParams = { ...params };",
    "    setLaunchParams({ ...params });",
    "    if (window.location?.href && window.history?.replaceState) {",
    "      const nextUrl = new URL(window.location.href);",
    "      for (const [k, v] of Object.entries(params)) {",
    "        nextUrl.searchParams.set(k, v);",
    "      }",
    '      window.history.replaceState(null, "", nextUrl.toString());',
    "    }",
    '    if (typeof CustomEvent === "function") {',
    '      window.dispatchEvent(new CustomEvent("rsg:ecp-launch", { detail: { appId, params } }));',
    "    }",
    "  };",
    "",
    "  const applyInputParams = (params: Record<string, string>) => {",
    "    setInputParams({ ...params });",
    "  };",
    "",
    "  const mountOptions = applyHudStateToMountOptions(",
    "    {",
    "      container,",
    "      stage: INITIAL_STAGE,",
    "      runtime: {",
    "        manifest: MANIFEST_RAW,",
    "        appInfo: APP_INFO_OVERRIDES,",
    "        launchParams: lastLaunchParams,",
    "        ...(STRICT_FETCH ? { firmwareFetch: true } : {}),",
    "      },",
    "      onModalOpenChange: (isOpen) => setFocusActive(!isOpen),",
    "      hud: {",
    "        focusBridge: bridge,",
    "        onLaunchParams: (params) => applyLaunchParams(params),",
    "        onInputParams: (params) => applyInputParams(params),",
    "      },",
    "      errorOverlay: true,",
    "    },",
    "    savedHudState",
    "  );",
    "",
    "  const mounted =",
    "    !TargetApp && hasRegisteredMainComponent()",
    "      ? mountRegisteredMainApp(mountOptions)",
    "      : mountRsgApp(",
    "          () => {",
    "            if (!TargetApp) {",
    "              throw createInvalidEntryError(mod);",
    "            }",
    "            return (",
    "              <TargetApp",
    "                keyEvent={keyEvent()}",
    "                focusActive={focusActive()}",
    "                setHandledKeys={setHandledKeys}",
    "                launchParams={launchParams()}",
    "                inputParams={inputParams()}",
    "              />",
    "            );",
    "          },",
    "          mountOptions",
    "        );",
    "  bridge.attachHost(mounted.host);"
  );

  if (options.ecp) {
    lines.push(
      "  const ecpBridge = attachEcpBridge({",
      "    host: mounted.host,",
      "    stage: mounted.stage,",
      "    focusBridge: bridge,",
      "    svgScreenshotFallback: true,",
      "    onLaunch: (params, appId) => {",
      "      applyLaunchParams(params, appId);",
      "      dispatchRuntimeLaunchParams(params);",
      "    },",
      "    onInput: (params) => {",
      "      applyInputParams(params);",
      "      dispatchRuntimeInput(params);",
      "    },",
      "    onReload: () => {",
      "      const savedHudState = cleanupCurrent?.() ?? null;",
      "      cleanupCurrent = mountEntry(currentEntryMod, savedHudState);",
      "    },",
      "  });"
    );
  }

  lines.push(
    "",
    "  return () => {",
    "    const hudState = captureHudState(mounted);"
  );
  if (options.ecp) {
    lines.push("    ecpBridge.disconnect();");
  }
  lines.push(
    "    detachBridge();",
    "    mounted.dispose();",
    "    return hudState;",
    "  };",
    "}",
    "",
    "const hot = (import.meta as unknown as {",
    "  hot?: {",
    "    data: Record<string, unknown>;",
    "    accept: (deps: string[], cb: (mods: Array<Record<string, unknown> | undefined>) => void) => void;",
    "    dispose: (cb: (data: Record<string, unknown>) => void) => void;",
    "  };",
    "}).hot;",
    "",
    "let currentEntryMod: Record<string, unknown> = EntryModule as Record<string, unknown>;",
    "const restoredHudState =",
    "  (hot?.data?.__rsgWebHudState as DevHudStateSnapshot | null | undefined) ?? null;",
    "let cleanupCurrent: (() => DevHudStateSnapshot | null) | null = mountEntry(",
    "  currentEntryMod,",
    "  restoredHudState",
    ");",
    "",
    "if (hot) {",
    `  hot.accept([${JSON.stringify(entryImport)}], (mods) => {`,
    "    const nextMod = Array.isArray(mods) ? mods[0] : undefined;",
    "    if (!nextMod) {",
    "      return;",
    "    }",
    "    currentEntryMod = nextMod;",
    "    const savedHudState = cleanupCurrent?.() ?? null;",
    "    cleanupCurrent = mountEntry(nextMod, savedHudState);",
    "  });",
    "  hot.dispose((data) => {",
    "    data.__rsgWebHudState = cleanupCurrent?.() ?? null;",
    "    cleanupCurrent = null;"
  );
  if (options.corsProxy) {
    lines.push("    uninstallCorsProxy();");
  }
  lines.push("  });", "}", "");

  return lines.join("\n");
}

function createVirtualPreviewPlugin(options: {
  cwd: string;
  entryPath: string;
  cssPaths: string[];
  ecp: boolean;
  strictFetch: boolean;
  corsProxy: boolean;
  resolution: ManifestResolution;
  title: string;
  manifest: ParsedRsgManifest | null;
}): Plugin {
  const html = createVirtualPreviewHtml(options.title);
  const bootstrapCode = createVirtualBootstrapCode({
    cwd: options.cwd,
    entryPath: options.entryPath,
    cssPaths: options.cssPaths,
    ecp: options.ecp,
    strictFetch: options.strictFetch,
    corsProxy: options.corsProxy,
    resolution: options.resolution,
    title: options.title,
    manifest: options.manifest,
  });

  return {
    name: "rsg-web-preview-virtual",
    enforce: "pre",

    resolveId(id) {
      if (id === VIRTUAL_PREVIEW_ENTRY_URL || id === VIRTUAL_PREVIEW_ENTRY_ID) {
        return VIRTUAL_PREVIEW_ENTRY_ID;
      }
      return null;
    },

    load(id) {
      if (id === VIRTUAL_PREVIEW_ENTRY_ID) {
        return bootstrapCode;
      }
      return null;
    },

    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? "/";
        const method = (req.method ?? "GET").toUpperCase();
        if (method !== "GET" && method !== "HEAD") {
          next();
          return;
        }
        let pathname: string;
        try {
          pathname = new URL(rawUrl, "http://localhost").pathname;
        } catch {
          next();
          return;
        }
        if (pathname !== "/" && pathname !== "/index.html") {
          next();
          return;
        }
        void server
          .transformIndexHtml(rawUrl, html)
          .then((transformed) => {
            res.statusCode = 200;
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(transformed);
          })
          .catch(next);
      });
    },
  };
}

export async function startPreviewServer(
  options: RsgPreviewServerOptions = {}
): Promise<StartedPreviewServer> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  if (options.checkCorePackage !== false) {
    assertCorePackageInstalled(cwd);
  }
  const entryPath = discoverPreviewEntry(cwd, options.entry);
  const cssPaths = resolvePreviewCssPaths(cwd, options.css);
  const pkgRoot = discoverPkgRoot(cwd, options.pkgRoot);
  const discoveredManifest = discoverRsgManifest(cwd, options.manifestPath);
  const manifest = discoveredManifest?.manifest ?? null;
  const resolution: ManifestResolution =
    options.resolution ?? manifest?.preferredResolution ?? "1080p";
  const title =
    options.title ?? manifest?.title ?? `rsg-web Preview · ${path.basename(entryPath)}`;

  const ecpBaseOptions: RsgEcpOptions | undefined =
    typeof options.ecp === "object" ? options.ecp : undefined;
  const ecpEnabled =
    Boolean(options.ecp) ||
    typeof options.ecpPort === "number" ||
    options.ecpLiveRegistry === true ||
    options.ecpPluginInstall === true ||
    typeof options.ecpConsolePort === "number";
  const requestedEcpPort = options.ecpPort ?? ecpBaseOptions?.port;
  const requestedConsolePort = options.ecpConsolePort ?? ecpBaseOptions?.consolePort;
  const strictFetch = options.strictFetch === true;
  const corsProxy = options.corsProxy === true;
  const host = options.host ?? "localhost";
  const port = options.port ?? 5173;

  const tsconfigAliases = loadTsconfigAliases(cwd);
  const manifestIconPath = resolveManifestIconPath(manifest, pkgRoot, cwd);

  let boundEcpInfo: { port: number; url: string } | undefined;
  let boundConsoleInfo: { port: number; host: string } | undefined;
  const ecpPluginOption: boolean | RsgEcpOptions = ecpEnabled
    ? {
        ...ecpBaseOptions,
        ...(typeof requestedEcpPort === "number" ? { port: requestedEcpPort } : {}),
        ...(typeof requestedConsolePort === "number" ? { consolePort: requestedConsolePort } : {}),
        ...(options.ecpLiveRegistry ? { liveRegistry: true } : {}),
        ...(options.ecpPluginInstall ? { pluginInstall: true } : {}),
        ...(manifestIconPath && !ecpBaseOptions?.appIconPath
          ? { appIconPath: manifestIconPath }
          : {}),
        onServerReady: (info) => {
          boundEcpInfo = info;
          ecpBaseOptions?.onServerReady?.(info);
        },
        onConsoleServerReady: (info) => {
          boundConsoleInfo = info;
          ecpBaseOptions?.onConsoleServerReady?.(info);
        },
      }
    : false;

  const { createServer, searchForWorkspaceRoot } = await import("vite");
  const server = await createServer({
    root: cwd,
    publicDir: pkgRoot !== cwd ? pkgRoot : false,
    configFile: false,
    logLevel: options.logLevel ?? "info",
    resolve: tsconfigAliases.length > 0 ? { alias: tsconfigAliases } : undefined,
    server: {
      host,
      port,
      open: options.open ?? false,
      fs: {
        allow: Array.from(
          new Set([
            searchForWorkspaceRoot(cwd),
            cwd,
            path.dirname(entryPath),
            ...cssPaths.map((cssPath) => path.dirname(cssPath)),
          ])
        ),
      },
    },
    plugins: [
      createVirtualPreviewPlugin({
        cwd,
        entryPath,
        cssPaths,
        ecp: ecpEnabled,
        strictFetch,
        corsProxy,
        resolution,
        title,
        manifest,
      }),
      rsgWebPlugin({
        pkgRoot,
        manifestPath: options.manifestPath,
        ecp: ecpPluginOption,
        corsProxy,
      }),
    ],
  });

  await server.listen();

  const address = server.httpServer?.address();
  const actualPort =
    address && typeof address === "object" && typeof address.port === "number"
      ? address.port
      : port;
  const displayHost = host === "0.0.0.0" ? "localhost" : host;
  const url = `http://${displayHost}:${actualPort}`;

  return {
    server,
    url,
    port: actualPort,
    ...(boundEcpInfo ? { ecpUrl: boundEcpInfo.url, ecpPort: boundEcpInfo.port } : {}),
    ...(boundConsoleInfo ? { consolePort: boundConsoleInfo.port } : {}),
    resolution,
    title,
    ...(manifest ? { manifest, manifestPath: discoveredManifest?.filePath } : {}),
    entryPath,
    pkgRoot,
    ...(cssPaths.length > 0 ? { cssPaths } : {}),
    close: () => server.close(),
  };
}

export {
  formatInitCliHelp,
  formatScaffoldSummary,
  parseInitCliArgs,
  scaffoldRsgProject,
  type ParsedInitCliArgs,
  type ScaffoldedFileResult,
  type ScaffoldFileStatus,
  type ScaffoldRsgProjectOptions,
  type ScaffoldRsgProjectResult,
} from "./init.js";
