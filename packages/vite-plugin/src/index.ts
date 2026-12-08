import path from "node:path";
import { transformAsync } from "@babel/core";
import babelPresetTypescript from "@babel/preset-typescript";
import babelPresetSolid from "babel-preset-solid";
import type { Plugin, ResolvedConfig } from "vite";

export interface RsgWebPluginOptions {
  /** Base directory for resolving static `pkg:/...` imports (defaults to Vite's `publicDir` or `root`). */
  pkgRoot?: string;
  /** Additional package path patterns inside `node_modules` that ship raw RSG Solid JSX. */
  includePackages?: RegExp[];
  /** Override `__DEV__` define value (defaults to Vite's `command === "serve"`). */
  dev?: boolean;
}

const DEFAULT_RSG_PACKAGES = [/[\\/]node_modules[\\/]@roku-sdk[\\/]/];
const JSX_FILE_RE = /\.[jt]sx(\?.*)?$/;
const STUB_EXT_RE = /\.(xml|brs)(\?.*)?$/;
const PKG_URI_PREFIX = "pkg:/";

const DEFAULT_OPTIMIZE_EXCLUDE = [
  "@roku-sdk/solid",
  "@roku-sdk/components",
  "@roku-sdk/navigation",
  "@roku-sdk/rsg-ts",
  "@roku-sdk/runtime",
  "@roku-sdk/common",
  "@roku-sdk/interfaces",
  "@roku-sdk/ts-core",
];

const DEFAULT_DEDUPE = [
  "solid-js",
  "@roku-sdk/solid",
  "@roku-sdk/common",
  "@roku-sdk/interfaces",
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

export function rsgWebPlugin(options: RsgWebPluginOptions = {}): Plugin {
  const includePackages = [...DEFAULT_RSG_PACKAGES, ...(options.includePackages ?? [])];
  let resolvedConfig: ResolvedConfig | undefined;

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
          __BASE_LOG_LEVEL__: JSON.stringify(isDev ? "DEBUG" : "INFO"),
          __CURRENT_LOG_LEVEL__: JSON.stringify(isDev ? "WARN" : "ERROR"),
          ...userConfig.define,
        },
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
    },

    resolveId(source, importer) {
      if (STUB_EXT_RE.test(source)) {
        const cleanSource = stripQuery(source);
        const resolved = importer
          ? path.resolve(path.dirname(stripQuery(importer)), cleanSource)
          : cleanSource;
        return `\0rsg-web-stub:${resolved}`;
      }

      if (source.startsWith(PKG_URI_PREFIX)) {
        const relPath = source.slice(PKG_URI_PREFIX.length).replace(/^\/+/, "");
        const baseDir =
          options.pkgRoot ??
          resolvedConfig?.publicDir ??
          resolvedConfig?.root ??
          process.cwd();
        return path.resolve(baseDir, relPath);
      }

      return null;
    },

    load(id) {
      if (id.startsWith("\0rsg-web-stub:")) {
        const targetPath = id.slice("\0rsg-web-stub:".length);
        const stem = path.basename(targetPath, path.extname(targetPath));
        return `export default ${JSON.stringify(stem)};\n`;
      }
      return null;
    },

    async transform(code, id) {
      if (!shouldTransformJsx(id, includePackages)) {
        return null;
      }

      const filename = stripQuery(id);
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
        code: result.code,
        map: result.map ?? null,
      };
    },
  };
}

export default rsgWebPlugin;
