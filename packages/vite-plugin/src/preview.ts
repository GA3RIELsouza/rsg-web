import fs from "node:fs";
import path from "node:path";
import type { Plugin, ViteDevServer } from "vite";

import { rsgWebPlugin } from "./index.js";

export const VIRTUAL_PREVIEW_ENTRY_URL = "/@rsg-web-preview-entry.tsx";
export const VIRTUAL_PREVIEW_ENTRY_ID = "\0rsg-web-preview-entry.tsx";

export const DEFAULT_ENTRY_CANDIDATES = [
  "src/index.tsx",
  "src/App.tsx",
  "src/main.tsx",
  "src/index.jsx",
  "src/App.jsx",
  "src/main.jsx",
  "index.tsx",
  "App.tsx",
] as const;

export interface ParsedPreviewCliArgs {
  command: "preview" | "help";
  entry?: string;
  port: number;
  host: string;
  pkgRoot?: string;
  ecp: boolean;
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
  ecp?: boolean;
  corsProxy?: boolean;
  open?: boolean;
  logLevel?: "info" | "warn" | "error" | "silent";
}

export interface StartedPreviewServer {
  server: ViteDevServer;
  url: string;
  port: number;
  entryPath: string;
  pkgRoot: string;
  close: () => Promise<void>;
}

export function formatCliHelp(): string {
  return [
    "rsg-web — local browser preview CLI for RSG 2.0 SolidJS applications",
    "",
    "Usage:",
    "  rsg-web preview [entry] [options]",
    "",
    "Options:",
    "  -e, --entry <path>     Entry component file (auto-discovers src/index.tsx, src/App.tsx, src/main.tsx)",
    "  -p, --port <number>    Dev server port (default: 5173)",
    "      --host [host]      Host to bind (default: localhost)",
    "      --pkg-root <dir>   Base directory for pkg:/ assets (default: public/ or cwd)",
    "      --ecp              Enable localhost-only ECP-compatible HTTP control bridge + browser relay",
    "      --cors-proxy       Enable dev-server CORS proxy middleware + browser fetch helper",
    "      --open             Open preview automatically in default browser",
    "  -h, --help             Show this help message",
    "",
  ].join("\n");
}

function parsePort(raw: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0 || num > 65535) {
    throw new Error(`Invalid --port value "${raw}". Expected an integer between 0 and 65535.`);
  }
  return num;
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
      result.port = parsePort(next);
      continue;
    }
    if (arg.startsWith("--port=")) {
      result.port = parsePort(arg.slice("--port=".length));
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

  for (const candidate of DEFAULT_ENTRY_CANDIDATES) {
    const fullPath = path.join(baseDir, candidate);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      return fullPath;
    }
  }

  throw new Error(
    `Could not auto-discover an RSG 2.0 entry file in ${baseDir}. Checked: ${DEFAULT_ENTRY_CANDIDATES.join(", ")}. Pass --entry <path> to specify one explicitly.`
  );
}

export function discoverPkgRoot(cwd: string, explicitPkgRoot?: string): string {
  const baseDir = path.resolve(cwd);
  if (explicitPkgRoot) {
    return path.resolve(baseDir, explicitPkgRoot);
  }
  const publicDir = path.join(baseDir, "public");
  if (fs.existsSync(publicDir) && fs.statSync(publicDir).isDirectory()) {
    return publicDir;
  }
  return baseDir;
}

export function createVirtualPreviewHtml(title = "rsg-web Preview"): string {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "  <head>",
    '    <meta charset="UTF-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `    <title>${title}</title>`,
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

export function createVirtualBootstrapCode(options: {
  cwd: string;
  entryPath: string;
  ecp?: boolean;
  corsProxy?: boolean;
}): string {
  const entryImport = toViteImportSpecifier(options.cwd, options.entryPath);
  const clientImports: string[] = [];
  if (options.corsProxy) {
    clientImports.push("installCorsProxyFetch");
  }
  if (options.ecp) {
    clientImports.push("attachEcpBridge");
  }

  const lines: string[] = [
    'import "@rsg-web/core/shims";',
    "",
    'import type { RemoteKeyEvent } from "@roku-sdk/interfaces";',
    'import { createSignal } from "@roku-sdk/solid";',
    'import { createKeyboardFocusBridge, mountRsgApp } from "@rsg-web/core";',
  ];

  if (clientImports.length > 0) {
    lines.push(
      `import { ${clientImports.join(", ")} } from "@rsg-web/vite-plugin/client";`
    );
  }

  lines.push(`import * as EntryModule from ${JSON.stringify(entryImport)};`, "");

  if (options.corsProxy) {
    lines.push("installCorsProxyFetch();", "");
  }

  lines.push(
    'const container = document.getElementById("app");',
    "if (!container) {",
    '  throw new Error("[rsg-web preview] Missing #app container");',
    "}",
    "",
    "const mod = EntryModule as Record<string, unknown>;",
    'const TargetApp = typeof mod.default === "function"',
    "  ? (mod.default as (props: Record<string, unknown>) => any)",
    '  : typeof mod.App === "function"',
    "    ? (mod.App as (props: Record<string, unknown>) => any)",
    "    : null;",
    "",
    "if (TargetApp) {",
    "  const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);",
    "  const [focusActive, setFocusActive] = createSignal(true);",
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
    "  bridge.attach(window);",
    "",
    "  const mounted = mountRsgApp(",
    "    () => (",
    "      <TargetApp",
    "        keyEvent={keyEvent()}",
    "        focusActive={focusActive()}",
    "        setHandledKeys={setHandledKeys}",
    "      />",
    "    ),",
    "    {",
    "      container,",
    "      onModalOpenChange: (isOpen) => setFocusActive(!isOpen),",
    "      hud: { focusBridge: bridge },",
    "    }",
    "  );"
  );

  if (options.ecp) {
    lines.push(
      "  attachEcpBridge({",
      "    host: mounted.host,",
      "    stage: mounted.stage,",
      "    focusBridge: bridge,",
      "    svgScreenshotFallback: true,",
      "  });"
    );
  }

  lines.push("}", "");

  return lines.join("\n");
}

function createVirtualPreviewPlugin(options: {
  cwd: string;
  entryPath: string;
  ecp: boolean;
  corsProxy: boolean;
}): Plugin {
  const html = createVirtualPreviewHtml(`rsg-web Preview · ${path.basename(options.entryPath)}`);
  const bootstrapCode = createVirtualBootstrapCode({
    cwd: options.cwd,
    entryPath: options.entryPath,
    ecp: options.ecp,
    corsProxy: options.corsProxy,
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
  const entryPath = discoverPreviewEntry(cwd, options.entry);
  const pkgRoot = discoverPkgRoot(cwd, options.pkgRoot);
  const ecp = options.ecp === true;
  const corsProxy = options.corsProxy === true;
  const host = options.host ?? "localhost";
  const port = options.port ?? 5173;

  const { createServer, searchForWorkspaceRoot } = await import("vite");
  const server = await createServer({
    root: cwd,
    publicDir: pkgRoot !== cwd ? pkgRoot : false,
    configFile: false,
    logLevel: options.logLevel ?? "info",
    server: {
      host,
      port,
      open: options.open ?? false,
      fs: {
        allow: Array.from(new Set([searchForWorkspaceRoot(cwd), cwd, path.dirname(entryPath)])),
      },
    },
    plugins: [
      createVirtualPreviewPlugin({ cwd, entryPath, ecp, corsProxy }),
      rsgWebPlugin({
        pkgRoot,
        ecp,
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
    entryPath,
    pkgRoot,
    close: () => server.close(),
  };
}
