import fs from "node:fs";
import path from "node:path";
import { transformAsync } from "@babel/core";
import babelPresetTypescript from "@babel/preset-typescript";
import babelPresetSolid from "babel-preset-solid";
import type { Plugin, ResolvedConfig } from "vite";

import {
  createEcpMiddleware,
  startDedicatedEcpServer,
  startDevConsoleTcpServer,
  type DedicatedConsoleServer,
  type DedicatedEcpServer,
  type RsgEcpOptions,
} from "./ecp.js";
import {
  checkHermesBytecode,
  type RsgHermesCheckPluginOptions,
} from "./hermes.js";
import {
  discoverRsgManifest,
  resolveManifestIconPath,
  type DiscoveredRsgManifest,
} from "./manifest.js";
import { createCorsProxyMiddleware, type RsgCorsProxyOptions } from "./proxy.js";

export {
  attachEcpBridge,
  buildCorsProxyUrl,
  createCorsProxyFetch,
  createSvgStageScreenshot,
  DEFAULT_CORS_PROXY_PATH,
  DEFAULT_ECP_RELAY_PATH,
  installCorsProxyFetch,
  mapEcpKeyToRemoteKey,
  mapLoadStatusToCode,
  mapTagToSgClassName,
  normalizeProxyPath,
  normalizeRelayPath,
  normalizeRsgColorHex,
  serializeHostTree,
  type CorsProxyFetchOptions,
  type EcpActiveAppSnapshot,
  type EcpAppUiSnapshot,
  type EcpBeaconEntry,
  type EcpBitmapEntry,
  type EcpBitmapsSnapshot,
  type EcpBridgeHandle,
  type EcpBridgeOptions,
  type EcpDevConsoleLogEntry,
  type EcpDeviceInfoSnapshot,
  type EcpEventSourceConstructor,
  type EcpEventSourceLike,
  type EcpFocusBridgeLike,
  type EcpFwBeaconsSnapshot,
  type EcpHostLike,
  type EcpHostNodeLike,
  type EcpMediaPlayerSnapshot,
  type EcpRegistryItem,
  type EcpRegistrySection,
  type EcpRegistrySnapshot,
  type EcpRelayCommand,
  type EcpRelayReply,
  type EcpScreenshotFormat,
  type EcpScreenshotResult,
  type EcpSerializedNode,
  type EcpSgNodesSnapshot,
  type EcpStageElementLike,
  type EcpStageLike,
} from "./client.js";
export {
  createEcpMiddleware,
  formatActiveAppXml,
  formatAppsXml,
  formatAppUiXml,
  formatBitmapsXml,
  formatChanperfXml,
  formatDeviceInfoXml,
  formatFwBeaconsXml,
  formatMediaPlayerXml,
  formatRegistryErrorXml,
  formatRegistryXml,
  formatScenegraphXml,
  formatSgNodesErrorXml,
  formatSgNodesXml,
  isLoopbackAddress,
  isLoopbackRequest,
  startDedicatedEcpServer,
  startDevConsoleTcpServer,
  type DedicatedConsoleServer,
  type DedicatedEcpServer,
  type EcpMiddleware,
  type EcpPackageReloadInfo,
  type RsgEcpOptions,
} from "./ecp.js";
export {
  bundleRsgForHermes,
  checkHermesBytecode,
  downlevelCodeForHermes,
  findHermesBinary,
  findHermescBinary,
  formatHermesCheckSummary,
  formatHermesCliHelp,
  formatHermesRunSummary,
  HERMES_BYTECODE_MAGIC,
  isHermesEngineVersionOutput,
  parseHbcHeader,
  parseHermesCliArgs,
  resolveHermesTarget,
  runHermesSmoke,
  TARGET_ROKU_OS_16_HBC_VERSION,
  validateHermesBinary,
  type FindHermesBinaryOptions,
  type HbcHeaderInfo,
  type HermesBinaryInfo,
  type HermesBytecodeCheckOptions,
  type HermesBytecodeCheckResult,
  type HermesRunnerOptions,
  type HermesRunnerResult,
  type ParsedHermesCliArgs,
  type RsgHermesCheckPluginOptions,
} from "./hermes.js";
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
export {
  discoverRokuConfig,
  discoverRsgManifest,
  inferIconContentType,
  parseRsgManifest,
  readManifestIcon,
  resolveManifestIconPath,
  type DiscoveredRokuConfig,
  type DiscoveredRsgManifest,
  type LoadedManifestIcon,
  type ManifestResolution,
  type ParsedRsgManifest,
} from "./manifest.js";
export {
  assertCorePackageInstalled,
  createVirtualBootstrapCode,
  createVirtualPreviewHtml,
  DEFAULT_ENTRY_CANDIDATES,
  discoverPkgRoot,
  discoverPreviewEntry,
  formatCliHelp,
  parsePreviewCliArgs,
  resolvePreviewCssPaths,
  startPreviewServer,
  VIRTUAL_PREVIEW_ENTRY_ID,
  VIRTUAL_PREVIEW_ENTRY_URL,
  type ParsedPreviewCliArgs,
  type RsgPreviewServerOptions,
  type StartedPreviewServer,
  type VirtualBootstrapCodeOptions,
} from "./preview.js";
export {
  loadTsconfigAliases,
  stripJsonCommentsAndTrailingCommas,
  type ViteAliasEntry,
} from "./tsconfigPaths.js";
export {
  createCorsProxyMiddleware,
  isHostAllowed,
  type CorsProxyMiddleware,
  type RsgCorsProxyOptions,
} from "./proxy.js";
export {
  createRsgVitestBrowserConfig,
  DEFAULT_VITEST_BROWSER_INCLUDE,
  DEFAULT_VITEST_BROWSER_SETUP_FILES,
  resolveVitestBrowserViewport,
  type RsgVitestBrowserConfig,
  type RsgVitestBrowserInstanceOption,
  type RsgVitestBrowserOptions,
  type RsgVitestBrowserResolution,
  type RsgVitestBrowserViewport,
} from "./vitestBrowser.js";

export interface RsgWebPluginOptions {
  /** Base directory for resolving static `pkg:/...` imports (defaults to Vite's `publicDir` or `root`). */
  pkgRoot?: string;
  /** Optional path to RSG `manifest` file (auto-discovers `<root>/manifest` by default; pass `false` to disable). */
  manifestPath?: string | false;
  /** Additional package path patterns inside `node_modules` that ship raw RSG Solid JSX. */
  includePackages?: RegExp[];
  /** Override `__DEV__` define value (defaults to Vite's `command === "serve"`). */
  dev?: boolean;
  /** Opt-in dev-server-only CORS proxy middleware for cross-origin API/media requests. */
  corsProxy?: boolean | RsgCorsProxyOptions;
  /** Opt-in, localhost-only dev-server ECP-compatible HTTP control bridge (default: false). */
  ecp?: boolean | RsgEcpOptions;
  /**
   * Optional HTML file relative to Vite `root` (e.g. `"preview.html"`) served for `GET /`
   * when `<root>/index.html` does not exist, preserving query strings.
   */
  previewHtml?: string;
  /**
   * Opt-in `hermesc` bytecode compilation check run on emitted JS chunks during `vite build`
   * to catch Hermes syntax or transform regressions in CI.
   */
  hermesCheck?: boolean | RsgHermesCheckPluginOptions;
}

export const VIRTUAL_MANIFEST_ID = "virtual:rsg-web/manifest";
const RESOLVED_VIRTUAL_MANIFEST_ID = "\0rsg-web-manifest";

const DEFAULT_RSG_PACKAGES = [/[\\/]node_modules[\\/]@roku-sdk[\\/]/];
const JSX_FILE_RE = /\.[jt]sx(\?.*)?$/;
const STUB_EXT_RE = /\.(xml|brs)(\?.*)?$/;
const KDF_EXT_RE = /\.keyboard\.json(\?.*)?$/i;
const RSG_IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;
const PKG_URI_PREFIX = "pkg:/";
const RSG_IMAGE_VIRTUAL_PREFIX = "\0rsg-web-image:";
const RSG_KDF_VIRTUAL_PREFIX = "\0rsg-web-kdf:";
const SHIMS_SIDE_EFFECT_RE = /^[ \t]*import\s+["']@rsg-web\/core\/shims["']\s*;?[ \t]*$/gm;

// babel-preset-solid prepends `@roku-sdk/solid` helper imports at line 1; keep `@rsg-web/core/shims`
// ahead of them so `globalThis.roku` is populated before `@roku-sdk/common` evaluates.
function hoistShimsImport(code: string): string {
  const matches = code.match(SHIMS_SIDE_EFFECT_RE);
  if (!matches || matches.length === 0) {
    return code;
  }
  const withoutShims = code.replace(SHIMS_SIDE_EFFECT_RE, "");
  return `import "@rsg-web/core/shims";\n${withoutShims.replace(/^\r?\n/, "")}`;
}

const DEFAULT_OPTIMIZE_EXCLUDE = [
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
  "@roku-sdk/native",
  "@roku-sdk/ads",
  "@roku-sdk/compat",
];

const DEFAULT_DEDUPE = [
  "solid-js",
  "@rsg-web/core",
  "@roku-sdk/solid",
  "@roku-sdk/common",
  "@roku-sdk/interfaces",
  "@roku-sdk/rsg-ts",
  "@roku-sdk/ts-core",
  "@roku-sdk/native",
];

function stripQuery(id: string): string {
  const queryIndex = id.indexOf("?");
  return queryIndex === -1 ? id : id.slice(0, queryIndex);
}

function shouldTransformJsx(id: string, includePackages: RegExp[]): boolean {
  const cleanId = stripQuery(id);
  if (!JSX_FILE_RE.test(cleanId)) {
    return false;
  }
  if (!cleanId.includes("node_modules")) {
    return true;
  }
  return includePackages.some((pattern) => pattern.test(cleanId));
}

function readPngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    return null;
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function readJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buf[offset + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) {
      break;
    }
    const segmentLen = buf.readUInt16BE(offset + 2);
    if (
      marker === 0xc0 ||
      marker === 0xc1 ||
      marker === 0xc2 ||
      marker === 0xc3 ||
      marker === 0xc5 ||
      marker === 0xc6 ||
      marker === 0xc7 ||
      marker === 0xc9 ||
      marker === 0xca ||
      marker === 0xcb
    ) {
      return {
        height: buf.readUInt16BE(offset + 5),
        width: buf.readUInt16BE(offset + 7),
      };
    }
    if (segmentLen < 2) {
      break;
    }
    offset += 2 + segmentLen;
  }
  return null;
}

function readWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (
    buf.length < 30 ||
    buf.toString("ascii", 0, 4) !== "RIFF" ||
    buf.toString("ascii", 8, 12) !== "WEBP"
  ) {
    return null;
  }
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8X") {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }
  if (chunk === "VP8 " && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  return null;
}

function escapeRegexChars(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Resolves RSG 2.0 resolution-wildcard image imports such as `./images/sc-logo-*.webp`
 * or `../images/focus-highlight-*.9.png` to the best matching concrete asset file.
 */
export function resolveWildcardRsgImage(
  patternPath: string,
  preferredResolution: "720p" | "1080p" = "1080p"
): string | null {
  const dir = path.dirname(patternPath);
  const base = path.basename(patternPath);
  if (!base.includes("*") || !fs.existsSync(dir)) {
    return null;
  }

  const order =
    preferredResolution === "720p"
      ? ["hd", "fhd", "sd", "uhd"]
      : ["fhd", "hd", "sd", "uhd"];

  for (const suffix of order) {
    const candidate = path.join(dir, base.replace(/\*/g, suffix));
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }

  const parts = base.split("*").map(escapeRegexChars);
  const matcher = new RegExp(`^${parts.join(".+")}$`, "i");
  try {
    const entries = fs.readdirSync(dir).sort();
    for (const entry of entries) {
      if (matcher.test(entry)) {
        const candidate = path.join(dir, entry);
        if (fs.statSync(candidate).isFile()) {
          return candidate;
        }
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function readImageDimensions(filePath: string): { width: number; height: number } {
  try {
    const fd = fs.openSync(filePath, "r");
    try {
      const buf = Buffer.alloc(65536);
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
      const slice = buf.subarray(0, bytesRead);
      const ext = path.extname(filePath).toLowerCase();
      if (ext === ".png") {
        return readPngDimensions(slice) ?? { width: 0, height: 0 };
      }
      if (ext === ".jpg" || ext === ".jpeg") {
        return readJpegDimensions(slice) ?? { width: 0, height: 0 };
      }
      if (ext === ".webp") {
        return readWebpDimensions(slice) ?? { width: 0, height: 0 };
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // Missing or unreadable files fall back to zero dimensions.
  }
  return { width: 0, height: 0 };
}

export function rsgWebPlugin(options: RsgWebPluginOptions = {}): Plugin {
  const includePackages = [...DEFAULT_RSG_PACKAGES, ...(options.includePackages ?? [])];
  let resolvedConfig: ResolvedConfig | undefined;
  let discoveredManifest: DiscoveredRsgManifest | null = null;
  let dedicatedEcpServer: DedicatedEcpServer | null = null;
  let dedicatedConsoleServer: DedicatedConsoleServer | null = null;

  const resolveCurrentManifest = (): DiscoveredRsgManifest | null => {
    const rootDir = resolvedConfig?.root ?? process.cwd();
    return discoverRsgManifest(rootDir, options.manifestPath);
  };

  return {
    name: "rsg-web",
    enforce: "pre",

    config(userConfig, env) {
      const isDev = options.dev ?? env.command === "serve";
      const existingExclude = userConfig.optimizeDeps?.exclude ?? [];
      const existingDedupe = userConfig.resolve?.dedupe ?? [];

      return {
        define: {
          __DEV__: JSON.stringify(isDev),
          __SIGNAL__: JSON.stringify(false),
          __BASE_LOG_LEVEL__: JSON.stringify(isDev ? "DEBUG" : "INFO"),
          __CURRENT_LOG_LEVEL__: JSON.stringify(isDev ? "WARN" : "ERROR"),
          ...userConfig.define,
        },
        // Keep Vite 8's Oxc dependency scanner from rewriting RSG JSX into `react/jsx-dev-runtime` before Babel runs.
        ...(userConfig.oxc !== false
          ? {
              oxc: {
                jsx: "preserve" as const,
                ...(typeof userConfig.oxc === "object" ? userConfig.oxc : {}),
              },
            }
          : {}),
        optimizeDeps: {
          // @roku-sdk/* packages ship raw TSX source and must go through universal Solid JSX compilation.
          exclude: Array.from(new Set([...existingExclude, ...DEFAULT_OPTIMIZE_EXCLUDE])),
        },
        resolve: {
          dedupe: Array.from(new Set([...existingDedupe, ...DEFAULT_DEDUPE])),
        },
      };
    },

    configResolved(config) {
      resolvedConfig = config;
      discoveredManifest = resolveCurrentManifest();
    },

    configureServer(server) {
      if (options.previewHtml) {
        const relativePreviewHtml = options.previewHtml
          .replace(/\\/g, "/")
          .replace(/^\.\/+/, "")
          .replace(/^\/+/, "");
        if (relativePreviewHtml.length > 0 && !relativePreviewHtml.includes("..")) {
          const targetPathname = `/${relativePreviewHtml}`;
          const rootDir = resolvedConfig?.root ?? server.config?.root ?? process.cwd();
          server.middlewares.use((req, _res, next) => {
            const method = (req.method ?? "GET").toUpperCase();
            if (method !== "GET" && method !== "HEAD") {
              next();
              return;
            }
            const rawUrl = req.url ?? "/";
            let parsedUrl: URL;
            try {
              parsedUrl = new URL(rawUrl, "http://localhost");
            } catch {
              next();
              return;
            }
            if (parsedUrl.pathname === "/") {
              const hasIndexHtml = fs.existsSync(path.join(rootDir, "index.html"));
              const hasPreviewHtml = fs.existsSync(path.join(rootDir, relativePreviewHtml));
              if (!hasIndexHtml && hasPreviewHtml) {
                req.url = `${targetPathname}${parsedUrl.search}`;
              }
            }
            next();
          });
        }
      }
      if (options.corsProxy) {
        const proxyOptions = typeof options.corsProxy === "object" ? options.corsProxy : {};
        server.middlewares.use(createCorsProxyMiddleware(proxyOptions));
      }
      if (options.ecp) {
        const rawEcpOptions: RsgEcpOptions = typeof options.ecp === "object" ? options.ecp : {};
        const rootDir = resolvedConfig?.root ?? server.config?.root ?? process.cwd();
        const pkgBase =
          options.pkgRoot ??
          (resolvedConfig?.publicDir && resolvedConfig.publicDir !== ""
            ? resolvedConfig.publicDir
            : rootDir);
        const autoIconPath =
          rawEcpOptions.appIconPath ??
          resolveManifestIconPath(discoveredManifest?.manifest, pkgBase, rootDir) ??
          undefined;

        const ecpMiddleware = createEcpMiddleware({
          ...rawEcpOptions,
          ...(autoIconPath ? { appIconPath: autoIconPath } : {}),
        });
        server.middlewares.use(ecpMiddleware);

        const shutdownEcp = () => {
          ecpMiddleware.close();
          if (dedicatedEcpServer) {
            const toClose = dedicatedEcpServer;
            dedicatedEcpServer = null;
            void toClose.close();
          }
          if (dedicatedConsoleServer) {
            const toCloseConsole = dedicatedConsoleServer;
            dedicatedConsoleServer = null;
            void toCloseConsole.close();
          }
        };

        server.httpServer?.once("close", shutdownEcp);
        if (typeof server.close === "function") {
          // Wrap `server.close` so dedicated ECP/console sockets finish closing before `server.close()` resolves.
          const origClose = server.close.bind(server);
          server.close = async () => {
            const toClose = dedicatedEcpServer;
            const toCloseConsole = dedicatedConsoleServer;
            dedicatedEcpServer = null;
            dedicatedConsoleServer = null;
            ecpMiddleware.close();
            if (toClose) {
              await toClose.close();
            }
            if (toCloseConsole) {
              await toCloseConsole.close();
            }
            await origClose();
          };
        }

        const startupTasks: Array<Promise<void>> = [];
        if (typeof rawEcpOptions.port === "number") {
          startupTasks.push(
            startDedicatedEcpServer(ecpMiddleware, rawEcpOptions.port).then((started) => {
              dedicatedEcpServer = started;
              rawEcpOptions.onServerReady?.({
                port: started.port,
                url: started.url,
              });
            })
          );
        }
        if (typeof rawEcpOptions.consolePort === "number") {
          startupTasks.push(
            startDevConsoleTcpServer(ecpMiddleware, rawEcpOptions.consolePort).then((started) => {
              dedicatedConsoleServer = started;
              rawEcpOptions.onConsoleServerReady?.({
                port: started.port,
                host: started.host,
              });
            })
          );
        }
        if (startupTasks.length > 0) {
          return Promise.all(startupTasks).then(() => undefined);
        }
      }
      return undefined;
    },

    async resolveId(source, importer, resolveOptions) {
      if (source === VIRTUAL_MANIFEST_ID || source === RESOLVED_VIRTUAL_MANIFEST_ID) {
        return RESOLVED_VIRTUAL_MANIFEST_ID;
      }

      if (STUB_EXT_RE.test(source)) {
        const cleanSource = stripQuery(source);
        const resolved = importer
          ? path.resolve(path.dirname(stripQuery(importer)), cleanSource)
          : cleanSource;
        return `\0rsg-web-stub:${resolved}`;
      }

      if (source.startsWith(RSG_KDF_VIRTUAL_PREFIX)) {
        return source;
      }

      if (!source.includes("?") && KDF_EXT_RE.test(source)) {
        const resolvedPath = importer
          ? path.resolve(path.dirname(stripQuery(importer)), source)
          : path.resolve(source);
        return `${RSG_KDF_VIRTUAL_PREFIX}${resolvedPath}.js`;
      }

      let targetSource = source;
      if (source.startsWith(PKG_URI_PREFIX)) {
        const relPath = source.slice(PKG_URI_PREFIX.length).replace(/^\/+/, "");
        const baseDir =
          options.pkgRoot ??
          resolvedConfig?.publicDir ??
          resolvedConfig?.root ??
          process.cwd();
        targetSource = path.resolve(baseDir, relPath);
      }

      // Wrap bare image imports (including RSG resolution wildcards like `foo-*.webp` and `foo-*.9.png`)
      // into RSG's `{ uri, dimensions }` contract unless a query like `?url` is present.
      if (!targetSource.includes("?") && RSG_IMAGE_EXT_RE.test(targetSource)) {
        let resolvedPath: string | null = null;
        if (targetSource.includes("*")) {
          const patternPath = path.isAbsolute(targetSource)
            ? targetSource
            : importer
              ? path.resolve(path.dirname(stripQuery(importer)), targetSource)
              : path.resolve(resolvedConfig?.root ?? process.cwd(), targetSource);
          const prefRes =
            (discoveredManifest ?? resolveCurrentManifest())?.manifest.preferredResolution ??
            "1080p";
          resolvedPath = resolveWildcardRsgImage(patternPath, prefRes);
        } else if (path.isAbsolute(targetSource)) {
          resolvedPath = targetSource;
        } else if (typeof this?.resolve === "function") {
          const resolved = await this.resolve(targetSource, importer, {
            ...resolveOptions,
            skipSelf: true,
          });
          if (resolved && !resolved.external) {
            resolvedPath = stripQuery(resolved.id);
          }
        } else if (importer) {
          resolvedPath = path.resolve(path.dirname(stripQuery(importer)), targetSource);
        }
        if (resolvedPath) {
          return `${RSG_IMAGE_VIRTUAL_PREFIX}${resolvedPath}`;
        }
      }

      if (targetSource !== source) {
        return targetSource;
      }

      return null;
    },

    load(id) {
      if (id === RESOLVED_VIRTUAL_MANIFEST_ID) {
        const current = discoveredManifest ?? resolveCurrentManifest();
        const parsed = current?.manifest ?? null;
        const raw = parsed?.raw ?? {};
        const appInfo: Record<string, string> = {};
        if (parsed?.title !== undefined) {
          appInfo.title = parsed.title;
        }
        if (parsed?.subtitle !== undefined) {
          appInfo.subtitle = parsed.subtitle;
        }
        if (parsed?.version !== undefined) {
          appInfo.version = parsed.version;
        }
        return [
          `export const manifest = ${JSON.stringify(raw)};`,
          `export const parsed = ${JSON.stringify(parsed)};`,
          `export const appInfo = ${JSON.stringify(appInfo)};`,
          `export default { manifest, parsed, appInfo };`,
          "",
        ].join("\n");
      }

      if (id.startsWith("\0rsg-web-stub:")) {
        const targetPath = id.slice("\0rsg-web-stub:".length);
        const stem = path.basename(targetPath, path.extname(targetPath));
        return `export default ${JSON.stringify(stem)};\n`;
      }

      if (id.startsWith(RSG_KDF_VIRTUAL_PREFIX)) {
        const rawTarget = id.slice(RSG_KDF_VIRTUAL_PREFIX.length);
        const filePath = rawTarget.endsWith(".js") ? rawTarget.slice(0, -3) : rawTarget;
        const filename = path.basename(filePath);
        const uri = `pkg:/components/keyboards/${filename}`;
        let rawJson = "{}";
        try {
          rawJson = fs.readFileSync(filePath, "utf8");
          JSON.parse(rawJson);
        } catch {
          rawJson = "{}";
        }
        return [
          `const kdfUri = ${JSON.stringify(uri)};`,
          `const kdfData = ${rawJson};`,
          `globalThis.__rsgWebKdfs = globalThis.__rsgWebKdfs || {};`,
          `globalThis.__rsgWebKdfs[kdfUri] = kdfData;`,
          `export default kdfUri;`,
          "",
        ].join("\n");
      }

      if (id.startsWith(RSG_IMAGE_VIRTUAL_PREFIX)) {
        const filePath = id.slice(RSG_IMAGE_VIRTUAL_PREFIX.length);
        const dims = readImageDimensions(filePath);
        const normalizedPath = filePath.replace(/\\/g, "/");
        const urlImport = JSON.stringify(`${normalizedPath}?url`);
        return [
          `import assetUrl from ${urlImport};`,
          `export const uri = assetUrl;`,
          `export const dimensions = { fhd: ${JSON.stringify(dims)} };`,
          `export default { uri, dimensions };`,
          "",
        ].join("\n");
      }

      return null;
    },

    async transform(code, id) {
      if (!shouldTransformJsx(id, includePackages)) {
        return null;
      }

      const filename = stripQuery(id).replace(/^\0/, "");
      const isTsx = filename.endsWith(".tsx");

      const presets: Array<unknown> = [];
      if (isTsx) {
        presets.push([babelPresetTypescript, { isTSX: true, allExtensions: true }]);
      }
      presets.push([
        babelPresetSolid,
        {
          generate: "universal",
          moduleName: "@roku-sdk/solid",
        },
      ]);

      const result = await transformAsync(code, {
        filename,
        presets: presets as NonNullable<Parameters<typeof transformAsync>[1]>["presets"],
        sourceMaps: true,
        babelrc: false,
        configFile: false,
      });

      if (!result?.code) {
        return null;
      }

      return {
        code: hoistShimsImport(result.code),
        map: result.map ?? null,
      };
    },

    async writeBundle(outputOptions, bundle) {
      if (!options.hermesCheck) {
        return;
      }
      const cfg: RsgHermesCheckPluginOptions =
        typeof options.hermesCheck === "object" ? options.hermesCheck : {};
      const failOnError = cfg.failOnError !== false;
      const failOnMissingBinary = cfg.failOnMissingBinary === true;
      const outDir =
        outputOptions.dir ??
        (outputOptions.file ? path.dirname(outputOptions.file) : resolvedConfig?.build.outDir) ??
        process.cwd();
      const rootDir = resolvedConfig?.root ?? process.cwd();

      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== "chunk" || !/\.(m?js|cjs)$/i.test(fileName)) {
          continue;
        }
        const chunkPath = path.resolve(outDir, fileName);
        if (!fs.existsSync(chunkPath)) {
          continue;
        }
        const result = await checkHermesBytecode({
          bundlePath: chunkPath,
          cwd: rootDir,
          hermescPath: cfg.hermescPath,
          optimize: cfg.optimize,
        });
        cfg.onResult?.(result, fileName);

        if (result.missingBinary) {
          const msg = result.errors[0] ?? "hermesc binary not found.";
          if (failOnMissingBinary) {
            throw new Error(`[rsg-web hermesCheck] ${msg}`);
          }
          this.warn(`[rsg-web hermesCheck] ${msg}`);
          return;
        }
        for (const warning of result.warnings) {
          this.warn(`[rsg-web hermesCheck] (${fileName}) ${warning}`);
        }
        if (!result.ok && failOnError) {
          throw new Error(
            `[rsg-web hermesCheck] Hermes bytecode compilation failed for "${fileName}":\n${result.errors.join("\n")}`
          );
        }
      }
    },
  };
}

export default rsgWebPlugin;
