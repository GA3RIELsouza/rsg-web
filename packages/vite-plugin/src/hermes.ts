import * as babel from "@babel/core";
import babelPresetEnv from "@babel/preset-env";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import type {
  HeadlessHermesHostOptions,
  HeadlessHermesReport,
} from "@rsg-web/core/hermes";
import { discoverRsgManifest } from "./manifest.js";
import { discoverPkgRoot, discoverPreviewEntry } from "./preview.js";
import { loadTsconfigAliases } from "./tsconfigPaths.js";

const execFileAsync = promisify(execFile);

/** Standard open-source Hermes bytecode (.hbc) 8-byte file magic header. */
export const HERMES_BYTECODE_MAGIC = Buffer.from([
  0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f,
]);

/** Hermes bytecode version verified on Roku OS 16.0.4 (Hermes OSS 0.12.0). */
export const TARGET_ROKU_OS_16_HBC_VERSION = 96;

const HERMES_REPORT_PREFIX = "__RSG_HERMES_REPORT__:";

export interface HermesBinaryInfo {
  path: string;
  version: string;
  source: "explicit" | "env" | "node_modules" | "home_bin" | "path" | "fallback";
}

export interface FindHermesBinaryOptions {
  binaryPath?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  /** Skip running `--version` validation (useful for synthetic test stubs). */
  skipValidation?: boolean;
}

export interface HbcHeaderInfo {
  valid: boolean;
  version?: number;
  byteLength: number;
}

export interface HermesBytecodeCheckOptions {
  /** Path to a pre-built JavaScript bundle to compile with `hermesc`. */
  bundlePath?: string;
  /** Raw JavaScript source string to compile with `hermesc`. */
  code?: string;
  /** Path to a `.ts`/`.tsx`/`.js`/`.jsx` RSG 2.0 entry file (auto-bundled for Hermes before compilation). */
  entry?: string;
  cwd?: string;
  pkgRoot?: string;
  manifestPath?: string | false;
  /** Explicit path to `hermesc` (or `hermes`) executable. */
  hermescPath?: string;
  /** Optional destination path to keep the emitted `.hbc` bytecode file (otherwise written to a temp file and removed). */
  outputPath?: string;
  /** Pass `-O` bytecode optimization flag to `hermesc` (default: `false`). */
  optimize?: boolean;
  /** Pass `-strict` flag to `hermesc` (default: `false`). */
  strict?: boolean;
  /** Extra CLI flags forwarded to `hermesc`. */
  extraArgs?: string[];
  /** Timeout in milliseconds for `hermesc` invocation (default: 30000). */
  timeoutMs?: number;
  /** Skip `--version` validation when resolving `hermesc` (for custom wrappers/tests). */
  skipBinaryValidation?: boolean;
}

export interface HermesBytecodeCheckResult {
  ok: boolean;
  missingBinary?: boolean;
  hermescPath?: string;
  hermescVersion?: string;
  inputPath?: string;
  outputPath?: string;
  hbcVersion?: number;
  targetRokuHbcVersion: number;
  bytecodeSizeBytes?: number;
  durationMs: number;
  warnings: string[];
  errors: string[];
  rawOutput?: string;
}

export interface HermesRunnerOptions {
  /** Path to an RSG 2.0 app component or smoke test entry file (`.tsx`/`.ts`/`.jsx`/`.js`). */
  entry?: string;
  /** Raw JavaScript source to execute directly under the headless Hermes host. */
  code?: string;
  /** Path to an existing JS bundle to execute directly under the headless Hermes host. */
  bundlePath?: string;
  /**
   * Execution mode when `entry` is provided:
   * - `"app"` (default for `.tsx`/`.jsx` entries): bundles with universal SolidJS JSX and mounts the exported root component.
   * - `"script"` (default for `code` / `bundlePath` or `.js`/`.ts` scripts): evaluates the script directly with `globalThis.roku` and `__rsgHermesHost`.
   */
  mode?: "app" | "script";
  cwd?: string;
  pkgRoot?: string;
  manifestPath?: string | false;
  /** Explicit path to the native `hermes` CLI binary. */
  hermesPath?: string;
  /** Explicit path to `hermesc` when `compileBytecode: true`. */
  hermescPath?: string;
  /** Compile the combined host + bundle to `.hbc` bytecode before executing inside `hermes` (default: `false`). */
  compileBytecode?: boolean;
  /** Headless Hermes host options (strict global boundaries, manifest, deviceInfo, mockFetchResponses, etc.). */
  host?: HeadlessHermesHostOptions;
  /** Optional custom prelude string overriding `generateHeadlessHermesHostPrelude`. */
  prelude?: string;
  /** Extra CLI flags passed to `hermes`. */
  extraArgs?: string[];
  /** Timeout in milliseconds for `hermes` execution (default: 30000). */
  timeoutMs?: number;
  /** Skip `--version` validation when resolving binaries (for test stubs). */
  skipBinaryValidation?: boolean;
}

export interface HermesRunnerResult {
  ok: boolean;
  missingBinary?: boolean;
  engine: "hermes";
  hermesPath?: string;
  hermesVersion?: string;
  bytecodeCheck?: HermesBytecodeCheckResult;
  report: HeadlessHermesReport | null;
  stdout: string;
  stderr: string;
  errors: string[];
  exitCode: number;
  durationMs: number;
}

export interface RsgHermesCheckPluginOptions {
  /** Explicit path to `hermesc` (or `hermes`) executable. */
  hermescPath?: string;
  /** Pass `-O` optimization flag to `hermesc` (default: `false`). */
  optimize?: boolean;
  /** Fail the Vite build if `hermesc` reports compilation errors (default: `true`). */
  failOnError?: boolean;
  /** Fail the Vite build if no `hermesc` binary is installed (default: `false`; logs a warning instead). */
  failOnMissingBinary?: boolean;
  /** Optional callback receiving each compiled chunk's `HermesBytecodeCheckResult`. */
  onResult?: (result: HermesBytecodeCheckResult, chunkFileName: string) => void;
}

export interface ParsedHermesCliArgs {
  subcommand: "check" | "run" | "help";
  target?: string;
  hermesPath?: string;
  hermescPath?: string;
  outputPath?: string;
  pkgRoot?: string;
  mode?: "app" | "script";
  optimize: boolean;
  strictGlobals: boolean;
  compileBytecode: boolean;
  timeoutMs?: number;
  json: boolean;
  help: boolean;
}

export function parseHbcHeader(buf: Buffer): HbcHeaderInfo {
  if (buf.length < 12) {
    return { valid: false, byteLength: buf.length };
  }
  const magicMatches = buf.subarray(0, 8).equals(HERMES_BYTECODE_MAGIC);
  if (!magicMatches) {
    return { valid: false, byteLength: buf.length };
  }
  return {
    valid: true,
    version: buf.readUInt32LE(8),
    byteLength: buf.length,
  };
}

/**
 * Verifies `--version` output belongs to Meta's Hermes JS engine / compiler so unrelated
 * binaries on PATH that happen to be named `hermes` (such as agent CLIs) are safely skipped.
 */
export function isHermesEngineVersionOutput(output: string): boolean {
  const normalized = output.toLowerCase();
  return (
    normalized.includes("hermes javascript") ||
    normalized.includes("hermes compiler") ||
    normalized.includes("hermes release version") ||
    normalized.includes("hbc bytecode version") ||
    (normalized.includes("hermes") && normalized.includes("bytecode version"))
  );
}

function getPlatformHermescRelativePaths(platform: NodeJS.Platform): string[] {
  if (platform === "win32") {
    return [
      path.join("@roku-sdk", "tooling", "bin", "win32", "x64", "hermesc.exe"),
      path.join("hermes-compiler", "hermesc", "win64-bin", "hermesc.exe"),
      path.join("react-native", "sdks", "hermesc", "win64-bin", "hermesc.exe"),
    ];
  }
  if (platform === "darwin") {
    return [
      path.join("@roku-sdk", "tooling", "bin", "darwin", "arm64", "hermesc"),
      path.join("hermes-compiler", "hermesc", "osx-bin", "hermesc"),
      path.join("react-native", "sdks", "hermesc", "osx-bin", "hermesc"),
    ];
  }
  return [
    path.join("@roku-sdk", "tooling", "bin", "linux", "x64", "hermesc"),
    path.join("hermes-compiler", "hermesc", "linux64-bin", "hermesc"),
    path.join("react-native", "sdks", "hermesc", "linux64-bin", "hermesc"),
  ];
}

function findInPath(
  names: string[],
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform
): string[] {
  const pathEnv = env.PATH ?? env.Path ?? "";
  if (!pathEnv) {
    return [];
  }
  const sep = platform === "win32" ? ";" : ":";
  const dirs = pathEnv
    .split(sep)
    .map((d) => d.trim())
    .filter(Boolean);
  const found: string[] = [];
  const seen = new Set<string>();
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      const key = platform === "win32" ? candidate.toLowerCase() : candidate;
      if (seen.has(key)) {
        continue;
      }
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          seen.add(key);
          found.push(candidate);
        }
      } catch {
        // Ignore unreadable PATH entries.
      }
    }
  }
  return found;
}

function execBinarySync(
  binaryPath: string,
  args: string[],
  timeout: number
): string {
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(binaryPath)) {
    return execFileSync(process.env.ComSpec || "cmd.exe", ["/d", "/c", binaryPath, ...args], {
      encoding: "utf8",
      timeout,
      stdio: ["ignore", "pipe", "pipe"],
    });
  }
  return execFileSync(binaryPath, args, {
    encoding: "utf8",
    timeout,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function execBinaryAsync(
  binaryPath: string,
  args: string[],
  timeout: number
): Promise<{ stdout: string; stderr: string }> {
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(binaryPath)) {
    return execFileAsync(process.env.ComSpec || "cmd.exe", ["/d", "/c", binaryPath, ...args], {
      encoding: "utf8",
      timeout,
      maxBuffer: 10 * 1024 * 1024,
    });
  }
  return execFileAsync(binaryPath, args, {
    encoding: "utf8",
    timeout,
    maxBuffer: 10 * 1024 * 1024,
  });
}

function extractHermesVersionLine(output: string): string {
  const lines = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    lines.find((l) => /hermes\s+release\s+version/i.test(l)) ??
    lines.find((l) => /hermes\s+javascript/i.test(l)) ??
    lines.find((l) => /hbc\s+bytecode\s+version/i.test(l)) ??
    lines[0] ??
    "Hermes"
  );
}

export function validateHermesBinary(
  binaryPath: string,
  options: { skipValidation?: boolean } = {}
): { ok: boolean; version: string } {
  if (!binaryPath || !fs.existsSync(binaryPath)) {
    return { ok: false, version: "" };
  }
  if (options.skipValidation) {
    return { ok: true, version: "custom" };
  }
  try {
    const out = execBinarySync(binaryPath, ["--version"], 5000);
    if (isHermesEngineVersionOutput(out)) {
      return { ok: true, version: extractHermesVersionLine(out) };
    }
    return { ok: false, version: "" };
  } catch (err) {
    const stdout =
      err && typeof err === "object" && "stdout" in err ? String((err as { stdout: unknown }).stdout ?? "") : "";
    const stderr =
      err && typeof err === "object" && "stderr" in err ? String((err as { stderr: unknown }).stderr ?? "") : "";
    const combined = `${stdout}\n${stderr}`;
    if (isHermesEngineVersionOutput(combined)) {
      return { ok: true, version: extractHermesVersionLine(combined) };
    }
    return { ok: false, version: "" };
  }
}

export function findHermesBinary(options: FindHermesBinaryOptions = {}): HermesBinaryInfo | null {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const exeNames = platform === "win32" ? ["hermes.exe", "hermes.cmd", "hermes"] : ["hermes"];

  const candidates: Array<{ path: string; source: HermesBinaryInfo["source"] }> = [];
  if (options.binaryPath) {
    candidates.push({ path: path.resolve(options.binaryPath), source: "explicit" });
  }
  const envPath = env.RSG_WEB_HERMES || env.HERMES_BIN;
  if (envPath) {
    candidates.push({ path: path.resolve(envPath), source: "env" });
  }

  const homeDir = os.homedir();
  if (homeDir) {
    for (const managerDir of [".esvu", ".jsvu"]) {
      for (const exe of exeNames) {
        candidates.push({
          path: path.join(homeDir, managerDir, "bin", exe),
          source: "home_bin",
        });
      }
    }
  }

  for (const found of findInPath(exeNames, env, platform)) {
    candidates.push({ path: found, source: "path" });
  }

  for (const candidate of candidates) {
    const check = validateHermesBinary(candidate.path, {
      skipValidation: options.skipValidation,
    });
    if (check.ok) {
      return {
        path: candidate.path,
        version: check.version,
        source: candidate.source,
      };
    }
  }

  return null;
}

export function findHermescBinary(options: FindHermesBinaryOptions = {}): HermesBinaryInfo | null {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const exeNames = platform === "win32" ? ["hermesc.exe", "hermesc.cmd", "hermesc"] : ["hermesc"];

  const candidates: Array<{ path: string; source: HermesBinaryInfo["source"] }> = [];
  if (options.binaryPath) {
    candidates.push({ path: path.resolve(options.binaryPath), source: "explicit" });
  }
  const envPath = env.RSG_WEB_HERMESC || env.HERMESC_BIN;
  if (envPath) {
    candidates.push({ path: path.resolve(envPath), source: "env" });
  }

  // Walk up from cwd checking open-source `hermes-compiler` and `react-native` packages.
  const relPaths = getPlatformHermescRelativePaths(platform);
  let dir = cwd;
  while (true) {
    for (const rel of relPaths) {
      candidates.push({
        path: path.join(dir, "node_modules", rel),
        source: "node_modules",
      });
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }

  for (const found of findInPath(exeNames, env, platform)) {
    candidates.push({ path: found, source: "path" });
  }

  for (const candidate of candidates) {
    const check = validateHermesBinary(candidate.path, {
      skipValidation: options.skipValidation,
    });
    if (check.ok) {
      return {
        path: candidate.path,
        version: check.version,
        source: candidate.source,
      };
    }
  }

  // Fall back to the full `hermes` CLI binary, which also supports `-emit-binary -out`.
  const hermesFallback = findHermesBinary({
    cwd,
    env,
    platform,
    skipValidation: options.skipValidation,
  });
  if (hermesFallback) {
    return {
      path: hermesFallback.path,
      version: hermesFallback.version,
      source: "fallback",
    };
  }

  return null;
}

function parseHermescDiagnostics(rawOutput: string): {
  warnings: string[];
  errors: string[];
} {
  const warnings: string[] = [];
  const errors: string[] = [];
  for (const rawLine of rawOutput.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    if (/\berror\s*:/i.test(line)) {
      errors.push(line);
    } else if (/\bwarning\s*:/i.test(line)) {
      warnings.push(line);
    }
  }
  return { warnings, errors };
}

function findNearestPackageRoot(entryPath: string, fallbackCwd: string): string {
  let dir = path.dirname(entryPath);
  while (true) {
    if (
      fs.existsSync(path.join(dir, "package.json")) ||
      fs.existsSync(path.join(dir, "node_modules"))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return fallbackCwd;
}

/**
 * Downlevels a bundled JS script so it compiles cleanly on Hermes 0.12.0 (including Roku OS
 * 16.0.4 HBC v96 `hermesc` and desktop `hermes` 0.12.0), which rejects ES6 `class` syntax and
 * native `async`/`await` while natively supporting ES6 `function*` generators (no
 * `regeneratorRuntime` required).
 */
export function downlevelCodeForHermes(
  code: string,
  filename = "rsg-hermes-bundle.js"
): string {
  const transformed = babel.transformSync(code, {
    filename,
    babelrc: false,
    configFile: false,
    sourceType: "script",
    compact: false,
    presets: [
      [
        babelPresetEnv,
        {
          modules: false,
          targets: { chrome: "54" },
          include: [
            "@babel/plugin-transform-block-scoping",
            "@babel/plugin-transform-classes",
            "@babel/plugin-transform-class-properties",
            "@babel/plugin-transform-private-methods",
            "@babel/plugin-transform-private-property-in-object",
            "@babel/plugin-transform-class-static-block",
            "@babel/plugin-transform-async-to-generator",
            "@babel/plugin-transform-async-generator-functions",
          ],
          exclude: ["@babel/plugin-transform-regenerator"],
        },
      ],
    ],
  });
  return transformed?.code ?? code;
}

/**
 * Bundles an RSG 2.0 `.ts`/`.tsx`/`.js`/`.jsx` entry into a single IIFE JS bundle suitable for
 * `hermesc` bytecode verification and headless native `hermes` execution.
 */
export async function bundleRsgForHermes(options: {
  entry: string;
  cwd?: string;
  pkgRoot?: string;
  manifestPath?: string | false;
  mode?: "app" | "script";
}): Promise<string> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const entryPath = path.resolve(cwd, options.entry);
  if (!fs.existsSync(entryPath) || !fs.statSync(entryPath).isFile()) {
    throw new Error(`Hermes entry file not found: ${entryPath}`);
  }

  const projectRoot = findNearestPackageRoot(entryPath, cwd);
  const mode =
    options.mode ?? (/\.[jt]sx$/i.test(entryPath) ? "app" : "script");
  const pkgRoot = discoverPkgRoot(projectRoot, options.pkgRoot);
  const tsconfigAliases = loadTsconfigAliases(projectRoot);
  const { build } = await import("vite");
  const { rsgWebPlugin } = await import("./index.js");

  // Anchor the virtual entry inside the nearest package root so Vite/Rolldown resolves consumer `node_modules` cleanly.
  const virtualEntryId = path.join(projectRoot, "__rsg-web-hermes-entry.tsx");
  const normalizedEntry = entryPath.replace(/\\/g, "/");

  const wrapperCode =
    mode === "app"
      ? [
          'import { registerInternStringApi } from "@roku-sdk/common/string-interner";',
          'import { registerTransactionApi } from "@roku-sdk/common/transaction";',
          'import { domNodeSymbol } from "@roku-sdk/interfaces";',
          'import { makeSolidRenderer } from "@roku-sdk/solid";',
          'import { provideRenderAnchor } from "@roku-sdk/solid/internal";',
          `import * as EntryMod from ${JSON.stringify(normalizedEntry)};`,
          "",
          "const __host = (globalThis as unknown as { __rsgHermesHost?: { anchorNodeRef: object; recordError: (e: unknown) => void; commitTransaction: () => void } }).__rsgHermesHost;",
          "if (__host) {",
          "  const rawMod = EntryMod as Record<string, unknown>;",
          "  const isAnchorTuple = (val: unknown): val is [Record<string, unknown>, (inputs: Record<string, unknown>, outputs: Record<string, (value: unknown) => void>) => unknown] =>",
          "    Array.isArray(val) && val.length === 2 && val[0] !== null && typeof val[0] === 'object' && typeof (val[0] as { componentName?: unknown }).componentName === 'string' && typeof val[1] === 'function';",
          "  const coerceLaunchParam = (raw: string, defaultValue: unknown): unknown => {",
          "    if (typeof defaultValue === 'boolean') {",
          "      const norm = raw.trim().toLowerCase();",
          "      if (norm === 'true' || norm === '1') return true;",
          "      if (norm === 'false' || norm === '0') return false;",
          "      return defaultValue;",
          "    }",
          "    if (typeof defaultValue === 'number') {",
          "      const num = Number(raw);",
          "      return Number.isFinite(num) ? num : defaultValue;",
          "    }",
          "    if (defaultValue !== null && typeof defaultValue === 'object') {",
          "      try { return JSON.parse(raw); } catch { return defaultValue; }",
          "    }",
          "    return raw;",
          "  };",
          "  const adaptAnchorTuple = (tuple: [Record<string, unknown>, (inputs: Record<string, unknown>, outputs: Record<string, (value: unknown) => void>) => unknown]) => {",
          "    const descriptor = tuple[0];",
          "    const implementation = tuple[1];",
          "    const inputFields = (descriptor.inputFields ?? {}) as Record<string, (() => unknown) | undefined>;",
          "    const outputFields = (descriptor.outputFields ?? {}) as Record<string, (() => unknown) | undefined>;",
          "    return (props: Record<string, unknown>) => {",
          "      const inputs: Record<string, unknown> = {};",
          "      Object.keys(inputFields).forEach((key) => {",
          "        const defaultFn = inputFields[key];",
          "        const defaultValue = typeof defaultFn === 'function' ? defaultFn() : undefined;",
          "        Object.defineProperty(inputs, key, {",
          "          enumerable: true,",
          "          configurable: true,",
          "          get: () => {",
          "            if (props[key] !== undefined) return props[key];",
          "            const launch = props.launchParams as Record<string, string> | undefined;",
          "            if (launch && Object.prototype.hasOwnProperty.call(launch, key)) {",
          "              return coerceLaunchParam(launch[key], defaultValue);",
          "            }",
          "            return defaultValue;",
          "          },",
          "        });",
          "      });",
          "      const outputs: Record<string, (value: unknown) => void> = {};",
          "      const setHandledKeys = props.setHandledKeys as ((keys: Record<string, boolean>) => void) | undefined;",
          "      Object.keys(outputFields).forEach((key) => {",
          "        if (key === 'handledKeys') {",
          "          outputs[key] = (value: unknown) => {",
          "            if (value && typeof value === 'object') setHandledKeys?.(value as Record<string, boolean>);",
          "          };",
          "        } else {",
          "          outputs[key] = () => {};",
          "        }",
          "      });",
          "      if (!('handledKeys' in outputs)) {",
          "        outputs.handledKeys = (value: unknown) => {",
          "          if (value && typeof value === 'object') setHandledKeys?.(value as Record<string, boolean>);",
          "        };",
          "      }",
          "      return implementation(inputs, outputs);",
          "    };",
          "  };",
          "  let Comp: ((props: Record<string, unknown>) => unknown) | null = null;",
          "  if (typeof rawMod.default === 'function') Comp = rawMod.default as (props: Record<string, unknown>) => unknown;",
          "  else if (isAnchorTuple(rawMod.default)) Comp = adaptAnchorTuple(rawMod.default);",
          "  else if (typeof rawMod.App === 'function') Comp = rawMod.App as (props: Record<string, unknown>) => unknown;",
          "  else if (isAnchorTuple(rawMod.App)) Comp = adaptAnchorTuple(rawMod.App);",
          "  else {",
          "    const tuples = Object.keys(rawMod).filter((k) => k !== '__esModule').map((k) => rawMod[k]).filter(isAnchorTuple);",
          "    if (tuples.length === 1) Comp = adaptAnchorTuple(tuples[0]);",
          "    else {",
          "      const keys = Object.keys(rawMod).filter((k) => k !== '__esModule');",
          "      const descKey = keys.find((k) => rawMod[k] !== null && typeof rawMod[k] === 'object' && !Array.isArray(rawMod[k]) && typeof (rawMod[k] as { componentName?: unknown }).componentName === 'string');",
          "      if (descKey) {",
          "        const desc = rawMod[descKey] as Record<string, unknown>;",
          "        const baseName = descKey.replace(/(Description|Descriptor)$/, '');",
          "        const impl = typeof rawMod[String(desc.componentName)] === 'function' ? rawMod[String(desc.componentName)] : (typeof rawMod[baseName] === 'function' ? rawMod[baseName] : null);",
          "        if (typeof impl === 'function') Comp = adaptAnchorTuple([desc, impl as (inputs: Record<string, unknown>, outputs: Record<string, (value: unknown) => void>) => unknown]);",
          "      }",
          "    }",
          "  }",
          "  if (typeof Comp === 'function') {",
          "    try {",
          "      registerInternStringApi(globalThis.roku.InternStringApi);",
          "      registerTransactionApi(globalThis.roku.Transaction);",
          "      const sdApi = globalThis.roku.StructuredDataApi;",
          "      const solidRenderer = makeSolidRenderer(globalThis.roku.TreeManipulationApi, sdApi, sdApi);",
          "      const anchorNode = { c: [], r: __host.anchorNodeRef, o: {}, n: {}, isAnchor: true, canReceiveFocus: true, _s: domNodeSymbol } as never;",
          "      const rawLaunch = (__host as unknown as { launchParams?: Record<string, string> }).launchParams;",
          "      const launchParams: Record<string, string> = rawLaunch && typeof rawLaunch === 'object' ? rawLaunch : {};",
          "      solidRenderer.renderer.render(() => provideRenderAnchor(anchorNode, () => Comp!({ keyEvent: null, focusActive: true, setHandledKeys: () => {}, launchParams, inputParams: null })) as never, anchorNode);",
          "      __host.commitTransaction();",
          "    } catch (err) {",
          "      __host.recordError(err);",
          "    }",
          "  } else if (typeof (__host as unknown as { mountDeclaredComponents?: () => boolean }).mountDeclaredComponents === 'function') {",
          "    (__host as unknown as { mountDeclaredComponents: () => boolean }).mountDeclaredComponents();",
          "  }",
          "}",
          "",
        ].join("\n")
      : [
          `import * as EntryMod from ${JSON.stringify(normalizedEntry)};`,
          "const __host = (globalThis as unknown as { __rsgHermesHost?: { recordError: (e: unknown) => void; trackPromise?: (p: unknown) => void; mountDeclaredComponents?: () => boolean } }).__rsgHermesHost;",
          "const rawMod = EntryMod as Record<string, unknown>;",
          "const runner = typeof rawMod.run === 'function' ? rawMod.run : (typeof rawMod.default === 'function' ? rawMod.default : null);",
          "if (runner) {",
          "  try {",
          "    const res = (runner as () => unknown)();",
          "    if (res && typeof (res as Promise<unknown>).catch === 'function') {",
          "      const handled = (res as Promise<unknown>).catch((err) => __host?.recordError(err));",
          "      __host?.trackPromise?.(handled);",
          "    }",
          "  } catch (err) {",
          "    __host?.recordError(err);",
          "  }",
          "} else if (__host && typeof __host.mountDeclaredComponents === 'function') {",
          "  __host.mountDeclaredComponents();",
          "}",
          "",
        ].join("\n");

  const buildResult = await build({
    root: projectRoot,
    mode: "production",
    configFile: false,
    logLevel: "silent",
    resolve: {
      conditions: ["production", "import", "module", "default"],
      ...(tsconfigAliases.length > 0 ? { alias: tsconfigAliases } : {}),
    },
    plugins: [
      {
        name: "rsg-web-hermes-virtual-entry",
        enforce: "pre",
        async resolveId(id, importer, resolveOptions) {
          if (
            id === virtualEntryId ||
            id.replace(/\\/g, "/") === virtualEntryId.replace(/\\/g, "/")
          ) {
            return virtualEntryId;
          }
          if (
            importer &&
            importer.replace(/\\/g, "/") === virtualEntryId.replace(/\\/g, "/") &&
            (id.startsWith("@roku-sdk/common") ||
              id.startsWith("@roku-sdk/interfaces") ||
              id.startsWith("@roku-sdk/solid"))
          ) {
            const direct = await this.resolve(id, importer, { ...resolveOptions, skipSelf: true });
            if (direct) {
              return direct;
            }
            // Under strict pnpm where `@roku-sdk/common` is a transitive dependency of `@roku-sdk/solid`
            // or `@roku-sdk/rsg-ts`, resolve through Vite's ESM resolver anchored at those packages so
            // the exact same module instance is shared (never duplicating CJS/ESM singletons).
            for (const anchorSpec of ["@roku-sdk/solid", "@roku-sdk/rsg-ts"]) {
              const anchor = await this.resolve(anchorSpec, importer, {
                ...resolveOptions,
                skipSelf: true,
              });
              if (anchor?.id) {
                const transitive = await this.resolve(id, anchor.id, {
                  ...resolveOptions,
                  skipSelf: true,
                });
                if (transitive) {
                  return transitive;
                }
              }
            }
          }
          return null;
        },
        load(id) {
          if (
            id === virtualEntryId ||
            id.replace(/\\/g, "/") === virtualEntryId.replace(/\\/g, "/")
          ) {
            return wrapperCode;
          }
          return null;
        },
      },
      rsgWebPlugin({
        pkgRoot,
        manifestPath: options.manifestPath,
        dev: false,
      }),
    ],
    build: {
      write: false,
      minify: false,
      sourcemap: false,
      target: "es2019",
      rollupOptions: {
        input: virtualEntryId,
        output: {
          format: "iife",
        },
      },
    },
  });

  const outputs = Array.isArray(buildResult) ? buildResult : [buildResult];
  for (const out of outputs) {
    if ("output" in out && Array.isArray(out.output)) {
      const chunk = out.output.find((item) => item.type === "chunk");
      if (chunk && chunk.type === "chunk") {
        return downlevelCodeForHermes(chunk.code, `${path.basename(entryPath)}.hermes.js`);
      }
    }
  }
  throw new Error("Vite produced no JavaScript chunk when bundling for Hermes.");
}

export async function checkHermesBytecode(
  options: HermesBytecodeCheckOptions
): Promise<HermesBytecodeCheckResult> {
  const startedAt = Date.now();
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const hermesc = findHermescBinary({
    binaryPath: options.hermescPath,
    cwd,
    skipValidation: options.skipBinaryValidation,
  });

  if (!hermesc) {
    return {
      ok: false,
      missingBinary: true,
      targetRokuHbcVersion: TARGET_ROKU_OS_16_HBC_VERSION,
      durationMs: Date.now() - startedAt,
      warnings: [],
      errors: [
        "Could not locate a valid Hermes bytecode compiler (`hermesc` or `hermes`). " +
          'Install the open-source `hermes-compiler` package (`pnpm add -D hermes-compiler`), ' +
          "add `hermesc` to PATH, or pass `--hermesc <path>` / `RSG_WEB_HERMESC=<path>`.",
      ],
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsg-web-hermesc-"));
  try {
    let inputPath: string;
    if (options.bundlePath) {
      inputPath = path.resolve(cwd, options.bundlePath);
      if (!fs.existsSync(inputPath)) {
        return {
          ok: false,
          hermescPath: hermesc.path,
          hermescVersion: hermesc.version,
          targetRokuHbcVersion: TARGET_ROKU_OS_16_HBC_VERSION,
          durationMs: Date.now() - startedAt,
          warnings: [],
          errors: [`Bundle file not found: ${inputPath}`],
        };
      }
    } else if (typeof options.code === "string") {
      inputPath = path.join(tmpDir, "bundle.js");
      fs.writeFileSync(inputPath, options.code, "utf8");
    } else if (options.entry) {
      const bundled = await bundleRsgForHermes({
        entry: options.entry,
        cwd,
        pkgRoot: options.pkgRoot,
        manifestPath: options.manifestPath,
      });
      inputPath = path.join(tmpDir, "bundle.js");
      fs.writeFileSync(inputPath, bundled, "utf8");
    } else {
      throw new Error("checkHermesBytecode requires `bundlePath`, `code`, or `entry`.");
    }

    const outputPath = options.outputPath
      ? path.resolve(cwd, options.outputPath)
      : path.join(tmpDir, "bundle.hbc");
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    const args = ["-emit-binary", "-out", outputPath];
    if (options.optimize) {
      args.push("-O");
    }
    if (options.strict) {
      args.push("-strict");
    }
    if (options.extraArgs && options.extraArgs.length > 0) {
      args.push(...options.extraArgs);
    }
    args.push(inputPath);

    let stdout = "";
    let stderr = "";
    let exitOk = true;
    try {
      const res = await execBinaryAsync(hermesc.path, args, options.timeoutMs ?? 30_000);
      stdout = res.stdout ?? "";
      stderr = res.stderr ?? "";
    } catch (err) {
      exitOk = false;
      stdout =
        err && typeof err === "object" && "stdout" in err
          ? String((err as { stdout: unknown }).stdout ?? "")
          : "";
      stderr =
        err && typeof err === "object" && "stderr" in err
          ? String((err as { stderr: unknown }).stderr ?? "")
          : err instanceof Error
            ? err.message
            : String(err);
    }

    const rawOutput = [stdout, stderr].filter(Boolean).join("\n").trim();
    const { warnings, errors } = parseHermescDiagnostics(rawOutput);

    if (!exitOk) {
      if (errors.length === 0) {
        errors.push(rawOutput || `hermesc exited with non-zero status.`);
      }
      return {
        ok: false,
        hermescPath: hermesc.path,
        hermescVersion: hermesc.version,
        inputPath,
        targetRokuHbcVersion: TARGET_ROKU_OS_16_HBC_VERSION,
        durationMs: Date.now() - startedAt,
        warnings,
        errors,
        rawOutput,
      };
    }

    if (!fs.existsSync(outputPath)) {
      return {
        ok: false,
        hermescPath: hermesc.path,
        hermescVersion: hermesc.version,
        inputPath,
        targetRokuHbcVersion: TARGET_ROKU_OS_16_HBC_VERSION,
        durationMs: Date.now() - startedAt,
        warnings,
        errors: [`hermesc succeeded but did not emit bytecode file at ${outputPath}.`],
        rawOutput,
      };
    }

    const bytes = fs.readFileSync(outputPath);
    const header = parseHbcHeader(bytes);
    if (!header.valid) {
      return {
        ok: false,
        hermescPath: hermesc.path,
        hermescVersion: hermesc.version,
        inputPath,
        outputPath: options.outputPath ? outputPath : undefined,
        targetRokuHbcVersion: TARGET_ROKU_OS_16_HBC_VERSION,
        bytecodeSizeBytes: bytes.length,
        durationMs: Date.now() - startedAt,
        warnings,
        errors: ["Emitted file does not have a valid Hermes bytecode (.hbc) magic header."],
        rawOutput,
      };
    }

    if (
      typeof header.version === "number" &&
      header.version !== TARGET_ROKU_OS_16_HBC_VERSION
    ) {
      warnings.push(
        `Emitted HBC bytecode version ${header.version} differs from Roku OS 16.0.4 hardware target (${TARGET_ROKU_OS_16_HBC_VERSION}). Syntax/compile checks remain valid, but on-device execution requires matching firmware HBC version.`
      );
    }

    return {
      ok: true,
      hermescPath: hermesc.path,
      hermescVersion: hermesc.version,
      inputPath,
      outputPath: options.outputPath ? outputPath : undefined,
      hbcVersion: header.version,
      targetRokuHbcVersion: TARGET_ROKU_OS_16_HBC_VERSION,
      bytecodeSizeBytes: bytes.length,
      durationMs: Date.now() - startedAt,
      warnings,
      errors,
      rawOutput: rawOutput || undefined,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function resolveDefaultHermesPrelude(
  hostOptions: HeadlessHermesHostOptions | undefined
): Promise<string> {
  const coreHermes = await import("@rsg-web/core/hermes");
  return coreHermes.generateHeadlessHermesHostPrelude(hostOptions);
}

function parseReportFromStdout(stdout: string): HeadlessHermesReport | null {
  const lines = stdout.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line.startsWith(HERMES_REPORT_PREFIX)) {
      try {
        return JSON.parse(line.slice(HERMES_REPORT_PREFIX.length)) as HeadlessHermesReport;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Boots an RSG 2.0 application or smoke/integration script inside the native desktop `hermes`
 * CLI binary with clean-room `globalThis.roku`, minimal headless `TreeManipulationApi`, and
 * strict Roku OS 16.0.4 global boundaries.
 */
export async function runHermesSmoke(
  options: HermesRunnerOptions
): Promise<HermesRunnerResult> {
  const startedAt = Date.now();
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const hermes = findHermesBinary({
    binaryPath: options.hermesPath,
    cwd,
    skipValidation: options.skipBinaryValidation,
  });

  if (!hermes) {
    return {
      ok: false,
      missingBinary: true,
      engine: "hermes",
      report: null,
      stdout: "",
      stderr: "",
      errors: [
        "Could not locate a valid native `hermes` JavaScript engine CLI binary. " +
          "Install open-source Hermes via `esvu`/`jsvu` or build from https://github.com/facebook/hermes, " +
          "add `hermes` to PATH, or pass `--hermes <path>` / `RSG_WEB_HERMES=<path>`.",
      ],
      exitCode: 1,
      durationMs: Date.now() - startedAt,
    };
  }

  let appCode: string;
  if (typeof options.code === "string") {
    appCode = options.code;
  } else if (options.bundlePath) {
    const resolvedBundle = path.resolve(cwd, options.bundlePath);
    if (!fs.existsSync(resolvedBundle)) {
      return {
        ok: false,
        engine: "hermes",
        hermesPath: hermes.path,
        hermesVersion: hermes.version,
        report: null,
        stdout: "",
        stderr: "",
        errors: [`Bundle file not found: ${resolvedBundle}`],
        exitCode: 1,
        durationMs: Date.now() - startedAt,
      };
    }
    appCode = fs.readFileSync(resolvedBundle, "utf8");
  } else if (options.entry) {
    appCode = await bundleRsgForHermes({
      entry: options.entry,
      cwd,
      pkgRoot: options.pkgRoot,
      manifestPath: options.manifestPath,
      mode: options.mode,
    });
  } else {
    throw new Error("runHermesSmoke requires `entry`, `bundlePath`, or `code`.");
  }

  const discoveredManifest =
    options.manifestPath === false ? null : discoverRsgManifest(cwd, options.manifestPath);
  const hostOptions: HeadlessHermesHostOptions = {
    ...(discoveredManifest?.manifest.raw ? { manifest: discoveredManifest.manifest.raw } : {}),
    ...options.host,
  };
  const prelude = options.prelude ?? (await resolveDefaultHermesPrelude(hostOptions));

  const combinedSource = [
    prelude,
    "",
    "// --- Consumer RSG 2.0 Entry ---",
    "try {",
    appCode,
    "  if (globalThis.__rsgHermesHost && typeof globalThis.__rsgHermesHost.mountDeclaredComponents === 'function') {",
    "    globalThis.__rsgHermesHost.mountDeclaredComponents();",
    "  }",
    "} catch (__rsgTopErr) {",
    "  if (globalThis.__rsgHermesHost) { globalThis.__rsgHermesHost.recordError(__rsgTopErr); }",
    "  else { throw __rsgTopErr; }",
    "}",
    "",
    "// --- Drain microtasks, pending async tests & timers, then emit structured report ---",
    "Promise.resolve().then(function () {",
    "  if (globalThis.__rsgHermesHost && typeof globalThis.__rsgHermesHost.waitForPending === 'function') {",
    "    return globalThis.__rsgHermesHost.waitForPending();",
    "  }",
    "}).then(function () {",
    "  if (globalThis.__rsgHermesHost) {",
    "    globalThis.__rsgHermesHost.flushTimers();",
    "    if (typeof globalThis.__rsgHermesHost.waitForPending === 'function') {",
    "      return globalThis.__rsgHermesHost.waitForPending();",
    "    }",
    "  }",
    "}).then(function () {",
    "  if (globalThis.__rsgHermesHost) {",
    "    globalThis.__rsgHermesHost.finalizeAndPrintReport();",
    "  }",
    "});",
    "",
  ].join("\n");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsg-web-hermes-run-"));
  try {
    const scriptPath = path.join(tmpDir, "hermes-runner.js");
    fs.writeFileSync(scriptPath, combinedSource, "utf8");

    let targetToRun = scriptPath;
    let bytecodeCheck: HermesBytecodeCheckResult | undefined;

    if (options.compileBytecode) {
      const hbcOut = path.join(tmpDir, "hermes-runner.hbc");
      bytecodeCheck = await checkHermesBytecode({
        bundlePath: scriptPath,
        outputPath: hbcOut,
        hermescPath: options.hermescPath ?? hermes.path,
        cwd,
        timeoutMs: options.timeoutMs,
        skipBinaryValidation: options.skipBinaryValidation,
      });
      if (!bytecodeCheck.ok) {
        return {
          ok: false,
          engine: "hermes",
          hermesPath: hermes.path,
          hermesVersion: hermes.version,
          bytecodeCheck,
          report: null,
          stdout: "",
          stderr: bytecodeCheck.rawOutput ?? "",
          errors: bytecodeCheck.errors,
          exitCode: 1,
          durationMs: Date.now() - startedAt,
        };
      }
      targetToRun = hbcOut;
    }

    const args = [...(options.extraArgs ?? []), targetToRun];
    let stdout = "";
    let stderr = "";
    let exitCode = 0;
    try {
      const res = await execBinaryAsync(hermes.path, args, options.timeoutMs ?? 30_000);
      stdout = res.stdout ?? "";
      stderr = res.stderr ?? "";
    } catch (err) {
      exitCode =
        err && typeof err === "object" && "code" in err && typeof (err as { code: unknown }).code === "number"
          ? (err as { code: number }).code
          : 1;
      stdout =
        err && typeof err === "object" && "stdout" in err
          ? String((err as { stdout: unknown }).stdout ?? "")
          : "";
      stderr =
        err && typeof err === "object" && "stderr" in err
          ? String((err as { stderr: unknown }).stderr ?? "")
          : err instanceof Error
            ? err.message
            : String(err);
    }

    const report = parseReportFromStdout(stdout);
    const errors: string[] = [];
    if (report) {
      errors.push(...report.errors);
      if (!report.boundaryAudit.passed) {
        if (report.boundaryAudit.unexpectedGlobals.length > 0) {
          errors.push(
            `Unexpected non-firmware globals present: ${report.boundaryAudit.unexpectedGlobals.join(", ")}`
          );
        }
        if (report.boundaryAudit.missingRokuKeys.length > 0) {
          errors.push(
            `Missing globalThis.roku keys: ${report.boundaryAudit.missingRokuKeys.join(", ")}`
          );
        }
      }
      for (const tc of report.tests) {
        if (!tc.passed) {
          errors.push(`Hermes test "${tc.name}" failed: ${tc.error ?? "unknown error"}`);
        }
      }
    } else {
      errors.push(
        stderr.trim() || "Hermes runner exited without emitting a structured __RSG_HERMES_REPORT__."
      );
    }

    const ok = exitCode === 0 && report !== null && report.ok && errors.length === 0;
    return {
      ok,
      engine: "hermes",
      hermesPath: hermes.path,
      hermesVersion: hermes.version,
      ...(bytecodeCheck ? { bytecodeCheck } : {}),
      report,
      stdout,
      stderr,
      errors,
      exitCode,
      durationMs: Date.now() - startedAt,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// ─── CLI Parsing & Formatting ───────────────────────────────────────────────

export function formatHermesCliHelp(): string {
  return [
    "rsg-web hermes — headless native Hermes PC/CI bytecode & compatibility runner",
    "",
    "Usage:",
    "  rsg-web hermes check [entry-or-bundle] [options]",
    "  rsg-web hermes run [entry] [options]",
    "",
    "Subcommands:",
    "  check    Compile an RSG 2.0 entry or JS bundle to Hermes bytecode (.hbc) via hermesc",
    "  run      Boot an RSG 2.0 app or smoke script inside native desktop `hermes` with Roku OS 16.0.4 boundaries",
    "",
    "Options:",
    "  -e, --entry <path>         Entry component or script file (alternative to positional argument)",
    "      --hermesc <path>       Explicit path to `hermesc` binary (or set RSG_WEB_HERMESC)",
    "      --hermes <path>        Explicit path to native `hermes` CLI binary (or set RSG_WEB_HERMES)",
    "      --out <file.hbc>       Save emitted .hbc bytecode file (check only)",
    "  -O, --optimize             Enable Hermes compiler optimizations (-O)",
    "      --bytecode             Compile to .hbc via hermesc before executing in `hermes` (run only)",
    "      --mode <app|script>    Execution mode for `run` (default: app for .tsx/.jsx, script for .js/.ts)",
    "      --no-strict-globals    Disable strict Roku OS 16.0.4 global masking",
    "      --pkg-root <dir>       Base directory for pkg:/ assets",
    "      --timeout <ms>         Execution timeout in milliseconds (default: 30000)",
    "      --json                 Print structured JSON result for CI pipelines",
    "  -h, --help                 Show this help message",
    "",
  ].join("\n");
}

export function parseHermesCliArgs(argv: string[]): ParsedHermesCliArgs {
  const result: ParsedHermesCliArgs = {
    subcommand: "help",
    optimize: false,
    strictGlobals: true,
    compileBytecode: false,
    json: false,
    help: false,
  };

  let index = argv[0] === "hermes" ? 1 : 0;
  const sub = argv[index];
  if (!sub || sub === "-h" || sub === "--help" || sub === "help") {
    result.help = true;
    result.subcommand = "help";
    return result;
  }
  if (sub === "check" || sub === "run") {
    result.subcommand = sub;
    index++;
  } else {
    throw new Error(
      `Unknown hermes subcommand "${sub}". Expected "check" or "run". Run "rsg-web hermes --help" for usage.`
    );
  }

  for (; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") {
      result.help = true;
      continue;
    }
    if (arg === "-O" || arg === "--optimize") {
      result.optimize = true;
      continue;
    }
    if (arg === "--bytecode") {
      result.compileBytecode = true;
      continue;
    }
    if (arg === "--no-strict-globals") {
      result.strictGlobals = false;
      continue;
    }
    if (arg === "--strict-globals") {
      result.strictGlobals = true;
      continue;
    }
    if (arg === "--json") {
      result.json = true;
      continue;
    }
    if (arg === "-e" || arg === "--entry") {
      const next = argv[++index];
      if (!next) throw new Error(`Missing value for ${arg}.`);
      result.target = next;
      continue;
    }
    if (arg.startsWith("--entry=")) {
      result.target = arg.slice("--entry=".length);
      continue;
    }
    if (arg === "--hermesc") {
      const next = argv[++index];
      if (!next) throw new Error("Missing value for --hermesc.");
      result.hermescPath = next;
      continue;
    }
    if (arg.startsWith("--hermesc=")) {
      result.hermescPath = arg.slice("--hermesc=".length);
      continue;
    }
    if (arg === "--hermes") {
      const next = argv[++index];
      if (!next) throw new Error("Missing value for --hermes.");
      result.hermesPath = next;
      continue;
    }
    if (arg.startsWith("--hermes=")) {
      result.hermesPath = arg.slice("--hermes=".length);
      continue;
    }
    if (arg === "--out" || arg === "-o") {
      const next = argv[++index];
      if (!next) throw new Error(`Missing value for ${arg}.`);
      result.outputPath = next;
      continue;
    }
    if (arg.startsWith("--out=")) {
      result.outputPath = arg.slice("--out=".length);
      continue;
    }
    if (arg === "--pkg-root") {
      const next = argv[++index];
      if (!next) throw new Error("Missing value for --pkg-root.");
      result.pkgRoot = next;
      continue;
    }
    if (arg.startsWith("--pkg-root=")) {
      result.pkgRoot = arg.slice("--pkg-root=".length);
      continue;
    }
    if (arg === "--mode") {
      const next = argv[++index];
      if (next !== "app" && next !== "script") {
        throw new Error(`Invalid --mode value "${next ?? ""}". Expected "app" or "script".`);
      }
      result.mode = next;
      continue;
    }
    if (arg.startsWith("--mode=")) {
      const val = arg.slice("--mode=".length);
      if (val !== "app" && val !== "script") {
        throw new Error(`Invalid --mode value "${val}". Expected "app" or "script".`);
      }
      result.mode = val;
      continue;
    }
    if (arg === "--timeout") {
      const next = argv[++index];
      const num = Number(next);
      if (!next || !Number.isFinite(num) || num <= 0) {
        throw new Error(`Invalid --timeout value "${next ?? ""}". Expected positive milliseconds.`);
      }
      result.timeoutMs = Math.trunc(num);
      continue;
    }
    if (arg.startsWith("--timeout=")) {
      const raw = arg.slice("--timeout=".length);
      const num = Number(raw);
      if (!Number.isFinite(num) || num <= 0) {
        throw new Error(`Invalid --timeout value "${raw}". Expected positive milliseconds.`);
      }
      result.timeoutMs = Math.trunc(num);
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown option "${arg}". Run "rsg-web hermes --help" for usage.`);
    }
    if (!result.target) {
      result.target = arg;
    } else {
      throw new Error(`Unexpected extra positional argument "${arg}".`);
    }
  }

  return result;
}

export function resolveHermesTarget(cwd: string, explicitTarget?: string): {
  kind: "bundle" | "entry";
  filePath: string;
} {
  if (explicitTarget) {
    const resolved = path.resolve(cwd, explicitTarget);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`Target file not found: ${resolved}`);
    }
    if (/\.(m?js|cjs)$/i.test(resolved)) {
      return { kind: "bundle", filePath: resolved };
    }
    return { kind: "entry", filePath: resolved };
  }
  return { kind: "entry", filePath: discoverPreviewEntry(cwd) };
}

export function formatHermesCheckSummary(result: HermesBytecodeCheckResult): string {
  const lines: string[] = [];
  if (result.ok) {
    lines.push(
      `[rsg-web hermes] PASS — compiled to Hermes bytecode (.hbc v${result.hbcVersion ?? "?"}, ${result.bytecodeSizeBytes ?? 0} bytes) in ${result.durationMs}ms`
    );
    if (result.hermescPath) {
      lines.push(`[rsg-web hermes] Compiler: ${result.hermescPath} (${result.hermescVersion ?? "Hermes"})`);
    }
  } else {
    lines.push(`[rsg-web hermes] FAIL — bytecode compilation failed (${result.durationMs}ms)`);
    for (const err of result.errors) {
      lines.push(`  error: ${err}`);
    }
  }
  for (const warn of result.warnings) {
    lines.push(`  warning: ${warn}`);
  }
  return lines.join("\n");
}

export function formatHermesRunSummary(result: HermesRunnerResult): string {
  const lines: string[] = [];
  if (result.ok) {
    const stats = result.report?.renderStats;
    lines.push(
      `[rsg-web hermes] PASS — native Hermes run succeeded in ${result.durationMs}ms (nodes: ${stats?.nodeCount ?? 0}, commits: ${stats?.commitCount ?? 0}, tests: ${result.report?.tests.length ?? 0})`
    );
  } else {
    lines.push(`[rsg-web hermes] FAIL — native Hermes run failed (${result.durationMs}ms)`);
    for (const err of result.errors) {
      lines.push(`  error: ${err}`);
    }
  }
  if (result.hermesPath) {
    lines.push(`[rsg-web hermes] Engine:   ${result.hermesPath} (${result.hermesVersion ?? "Hermes"})`);
  }
  if (result.report?.hermesRuntimeProperties) {
    const props = result.report.hermesRuntimeProperties;
    lines.push(
      `[rsg-web hermes] Runtime:  Hermes ${props["OSS Release Version"] ?? "?"} / HBC v${props["Bytecode Version"] ?? "?"} / GC ${props["GC"] ?? "?"}`
    );
  }
  if (result.report?.tests && result.report.tests.length > 0) {
    for (const tc of result.report.tests) {
      lines.push(`  ${tc.passed ? "PASS" : "FAIL"} ${tc.name} (${tc.durationMs}ms)${tc.error ? `: ${tc.error}` : ""}`);
    }
  }
  return lines.join("\n");
}
