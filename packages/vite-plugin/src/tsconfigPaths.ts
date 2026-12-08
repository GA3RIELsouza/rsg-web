import fs from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";

export interface ViteAliasEntry {
  find: string | RegExp;
  replacement: string;
}

interface RawTsConfig {
  extends?: string | string[];
  compilerOptions?: {
    baseUrl?: string;
    paths?: Record<string, string[]>;
  };
}

interface ResolvedTsConfigPaths {
  baseUrlDir?: string;
  pathsBaseDir?: string;
  paths: Record<string, string[]>;
}

const MAX_EXTENDS_DEPTH = 8;
const IGNORED_BASE_URL_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  "out",
  "public",
  "local",
]);
const NODE_BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((mod) => (mod.startsWith("node:") ? mod.slice(5) : mod)),
]);

export function stripJsonCommentsAndTrailingCommas(input: string): string {
  const source = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  let out = "";
  let i = 0;
  let inString = false;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (inString) {
      out += ch;
      if (ch === "\\") {
        if (i + 1 < source.length) {
          out += source[i + 1];
          i += 2;
          continue;
        }
      } else if (ch === '"') {
        inString = false;
      }
      i++;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === "/" && next === "/") {
      i += 2;
      while (i < source.length && source[i] !== "\n" && source[i] !== "\r") {
        i++;
      }
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        i++;
      }
      i += 2;
      continue;
    }

    out += ch;
    i++;
  }

  // Remove trailing commas before closing `}` or `]` outside strings.
  let cleaned = "";
  inString = false;
  for (let j = 0; j < out.length; j++) {
    const ch = out[j];
    if (inString) {
      cleaned += ch;
      if (ch === "\\" && j + 1 < out.length) {
        cleaned += out[++j];
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ",") {
      let lookahead = j + 1;
      while (lookahead < out.length && /\s/.test(out[lookahead])) {
        lookahead++;
      }
      if (out[lookahead] === "}" || out[lookahead] === "]") {
        continue;
      }
    }
    cleaned += ch;
  }

  return cleaned;
}

function readTsConfigFile(filePath: string): RawTsConfig | null {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return null;
    }
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(stripJsonCommentsAndTrailingCommas(raw));
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    return parsed as RawTsConfig;
  } catch {
    return null;
  }
}

function resolveExtendsTarget(currentDir: string, spec: string): string | null {
  const trimmed = spec.trim();
  if (!trimmed) {
    return null;
  }
  const candidates: string[] = [];
  if (trimmed.startsWith(".") || path.isAbsolute(trimmed)) {
    const abs = path.resolve(currentDir, trimmed);
    candidates.push(abs);
    if (!abs.endsWith(".json")) {
      candidates.push(`${abs}.json`);
    }
    candidates.push(path.join(abs, "tsconfig.json"));
  } else {
    // Also check local node_modules for package-based extends (best-effort).
    let dir = currentDir;
    for (let up = 0; up < 5; up++) {
      const nmBase = path.join(dir, "node_modules", trimmed);
      candidates.push(nmBase);
      if (!nmBase.endsWith(".json")) {
        candidates.push(`${nmBase}.json`);
      }
      candidates.push(path.join(nmBase, "tsconfig.json"));
      const parent = path.dirname(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function collectResolvedTsConfig(
  configPath: string,
  depth: number,
  visited: Set<string>
): ResolvedTsConfigPaths {
  const absPath = path.resolve(configPath);
  if (depth > MAX_EXTENDS_DEPTH || visited.has(absPath)) {
    return { paths: {} };
  }
  visited.add(absPath);

  const parsed = readTsConfigFile(absPath);
  if (!parsed) {
    return { paths: {} };
  }

  const configDir = path.dirname(absPath);
  let mergedBaseUrlDir: string | undefined;
  let mergedPathsBaseDir: string | undefined;
  const mergedPaths: Record<string, string[]> = {};

  if (parsed.extends) {
    const extList = Array.isArray(parsed.extends) ? parsed.extends : [parsed.extends];
    for (const extSpec of extList) {
      if (typeof extSpec !== "string") {
        continue;
      }
      const target = resolveExtendsTarget(configDir, extSpec);
      if (!target) {
        continue;
      }
      const parentResolved = collectResolvedTsConfig(target, depth + 1, visited);
      if (parentResolved.baseUrlDir) {
        mergedBaseUrlDir = parentResolved.baseUrlDir;
      }
      if (parentResolved.pathsBaseDir) {
        mergedPathsBaseDir = parentResolved.pathsBaseDir;
      }
      Object.assign(mergedPaths, parentResolved.paths);
    }
  }

  const compilerOptions = parsed.compilerOptions;
  if (compilerOptions && typeof compilerOptions === "object") {
    if (typeof compilerOptions.baseUrl === "string" && compilerOptions.baseUrl.trim()) {
      mergedBaseUrlDir = path.resolve(configDir, compilerOptions.baseUrl.trim());
    }
    if (compilerOptions.paths && typeof compilerOptions.paths === "object") {
      // TypeScript resolves `paths` relative to `baseUrl` when set, otherwise relative to the
      // tsconfig file declaring `paths`.
      mergedPathsBaseDir = mergedBaseUrlDir ?? configDir;
      for (const [pattern, targets] of Object.entries(compilerOptions.paths)) {
        if (Array.isArray(targets)) {
          mergedPaths[pattern] = targets.filter((t): t is string => typeof t === "string");
        }
      }
    }
  }

  return {
    baseUrlDir: mergedBaseUrlDir,
    pathsBaseDir: mergedPathsBaseDir,
    paths: mergedPaths,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toPosixPath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

export function loadTsconfigAliases(
  cwd: string,
  tsconfigFileName = "tsconfig.json"
): ViteAliasEntry[] {
  const baseDir = path.resolve(cwd);
  const configPath = path.resolve(baseDir, tsconfigFileName);
  if (!fs.existsSync(configPath) || !fs.statSync(configPath).isFile()) {
    return [];
  }

  const resolved = collectResolvedTsConfig(configPath, 0, new Set());
  const aliases: ViteAliasEntry[] = [];
  const pathRoot = resolved.baseUrlDir ?? resolved.pathsBaseDir ?? path.dirname(configPath);

  const sortedEntries = Object.entries(resolved.paths).sort(([a], [b]) => {
    const aWild = a.includes("*");
    const bWild = b.includes("*");
    if (aWild !== bWild) {
      return aWild ? 1 : -1;
    }
    return b.length - a.length;
  });

  const coveredTopLevel = new Set<string>();

  for (const [pattern, targets] of sortedEntries) {
    if (!pattern || targets.length === 0) {
      continue;
    }
    const target = targets[0].trim();
    if (!target) {
      continue;
    }

    const starIndex = pattern.indexOf("*");
    if (starIndex === -1) {
      const replacement = toPosixPath(path.resolve(pathRoot, target));
      aliases.push({
        find: new RegExp(`^${escapeRegExp(pattern)}$`),
        replacement,
      });
      coveredTopLevel.add(pattern.split("/")[0]);
      continue;
    }

    const prefix = pattern.slice(0, starIndex);
    const suffix = pattern.slice(starIndex + 1);
    const targetStarIndex = target.indexOf("*");
    let replacement: string;
    if (targetStarIndex === -1) {
      replacement = toPosixPath(path.resolve(pathRoot, target));
    } else {
      const targetPrefixRaw = target.slice(0, targetStarIndex);
      const targetSuffix = target.slice(targetStarIndex + 1);
      const resolvedPrefix = toPosixPath(path.resolve(pathRoot, targetPrefixRaw));
      const needsSlash =
        targetPrefixRaw.endsWith("/") ||
        targetPrefixRaw.endsWith("\\") ||
        targetPrefixRaw === "" ||
        targetPrefixRaw === ".";
      const normalizedPrefix = needsSlash
        ? `${resolvedPrefix.replace(/\/+$/, "")}/`
        : resolvedPrefix;
      replacement = `${normalizedPrefix}$1${targetSuffix}`;
    }

    aliases.push({
      find: new RegExp(`^${escapeRegExp(prefix)}(.*)${escapeRegExp(suffix)}$`),
      replacement,
    });
    const firstSegment = prefix.split("/")[0];
    if (firstSegment) {
      coveredTopLevel.add(firstSegment);
    }
  }

  // When `compilerOptions.baseUrl` is configured, map non-conflicting top-level subdirectories
  // so bare imports like `src/utils/format` or `components/Card` resolve without shadowing packages.
  if (resolved.baseUrlDir && fs.existsSync(resolved.baseUrlDir)) {
    try {
      const entries = fs.readdirSync(resolved.baseUrlDir, { withFileTypes: true });
      const nodeModulesDir = path.join(baseDir, "node_modules");
      for (const entry of entries) {
        if (!entry.isDirectory()) {
          continue;
        }
        const name = entry.name;
        if (
          name.startsWith(".") ||
          IGNORED_BASE_URL_DIRS.has(name) ||
          coveredTopLevel.has(name) ||
          NODE_BUILTINS.has(name)
        ) {
          continue;
        }
        if (fs.existsSync(path.join(nodeModulesDir, name))) {
          continue;
        }
        const targetDir = toPosixPath(path.join(resolved.baseUrlDir, name));
        aliases.push({
          find: new RegExp(`^${escapeRegExp(name)}/(.*)$`),
          replacement: `${targetDir}/$1`,
        });
      }
    } catch {
      // Ignore unreadable baseUrl directories.
    }
  }

  return aliases;
}
