import fs from "node:fs";
import path from "node:path";

export type ManifestResolution = "720p" | "1080p";

export interface ParsedRsgManifest {
  raw: Record<string, string>;
  title?: string;
  subtitle?: string;
  majorVersion?: string;
  minorVersion?: string;
  buildVersion?: string;
  version?: string;
  uiResolutions?: string[];
  preferredResolution?: ManifestResolution;
  iconFocusHd?: string;
  iconFocusFhd?: string;
}

export interface DiscoveredRsgManifest {
  filePath: string;
  manifest: ParsedRsgManifest;
}

export interface LoadedManifestIcon {
  filePath: string;
  bytes: Buffer;
  contentType: string;
}

export function parseRsgManifest(content: string): ParsedRsgManifest {
  const raw: Record<string, string> = {};
  const normalized = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;

  for (const rawLine of normalized.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) {
      continue;
    }
    const key = line.slice(0, eqIdx).trim();
    if (!key) {
      continue;
    }
    const value = line.slice(eqIdx + 1).trim();
    raw[key] = value;
  }

  const title = raw.title ? raw.title : undefined;
  const subtitle = Object.prototype.hasOwnProperty.call(raw, "subtitle") ? raw.subtitle : undefined;
  const majorVersion = raw.major_version ? raw.major_version : undefined;
  const minorVersion = raw.minor_version ? raw.minor_version : undefined;
  const buildVersion = raw.build_version ? raw.build_version : undefined;
  const version =
    majorVersion !== undefined || minorVersion !== undefined || buildVersion !== undefined
      ? `${majorVersion ?? "0"}.${minorVersion ?? "0"}.${buildVersion ?? "0"}`
      : undefined;

  let uiResolutions: string[] | undefined;
  let preferredResolution: ManifestResolution | undefined;
  if (raw.ui_resolutions) {
    const parsedRes = raw.ui_resolutions
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean);
    if (parsedRes.length > 0) {
      uiResolutions = parsedRes;
      if (parsedRes.includes("fhd")) {
        preferredResolution = "1080p";
      } else if (parsedRes.includes("hd")) {
        preferredResolution = "720p";
      }
    }
  }

  const iconFocusHd = raw.mm_icon_focus_hd ? raw.mm_icon_focus_hd : undefined;
  const iconFocusFhd = raw.mm_icon_focus_fhd ? raw.mm_icon_focus_fhd : undefined;

  return {
    raw,
    ...(title !== undefined ? { title } : {}),
    ...(subtitle !== undefined ? { subtitle } : {}),
    ...(majorVersion !== undefined ? { majorVersion } : {}),
    ...(minorVersion !== undefined ? { minorVersion } : {}),
    ...(buildVersion !== undefined ? { buildVersion } : {}),
    ...(version !== undefined ? { version } : {}),
    ...(uiResolutions !== undefined ? { uiResolutions } : {}),
    ...(preferredResolution !== undefined ? { preferredResolution } : {}),
    ...(iconFocusHd !== undefined ? { iconFocusHd } : {}),
    ...(iconFocusFhd !== undefined ? { iconFocusFhd } : {}),
  };
}

export interface DiscoveredRokuConfig {
  filePath: string;
  entryPoint?: string;
  manifestEntries: Record<string, string>;
}

const ROKU_CONFIG_CANDIDATES = ["roku-config.ts", "roku-config.mts", "roku-config.js", "roku-config.mjs"] as const;

function extractBracedBlock(source: string, keyName: string): string | null {
  const keyMatch = new RegExp(`\\b${keyName}\\s*:\\s*\\{`).exec(source);
  if (!keyMatch) {
    return null;
  }
  const start = keyMatch.index + keyMatch[0].length - 1;
  let depth = 0;
  let inString: string | null = null;
  let escaped = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === inString) {
        inString = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      inString = ch;
      continue;
    }
    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return source.slice(start + 1, i);
      }
    }
  }
  return null;
}

/**
 * Lightweight static extractor for canonical RSG 2.0 `roku-config.ts` files (`app.entryPoint`
 * and static string/number/boolean entries inside `app.manifestEntries`).
 */
export function discoverRokuConfig(cwd: string): DiscoveredRokuConfig | null {
  const baseDir = path.resolve(cwd);
  let configPath: string | null = null;
  for (const name of ROKU_CONFIG_CANDIDATES) {
    const candidate = path.join(baseDir, name);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      configPath = candidate;
      break;
    }
  }
  if (!configPath) {
    return null;
  }

  let content: string;
  try {
    content = fs.readFileSync(configPath, "utf8");
  } catch {
    return null;
  }

  // Strip line and block comments before lightweight key extraction (preserving URLs like `pkg:/` or `https://`).
  const withoutComments = content
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

  const entryMatch = withoutComments.match(/\bentryPoint\s*:\s*["']([^"']+)["']/);
  const entryPoint = entryMatch?.[1]?.trim() || undefined;

  const manifestEntries: Record<string, string> = {};
  const manifestBlock = extractBracedBlock(withoutComments, "manifestEntries");
  if (manifestBlock) {
    const pairRe =
      /(?:^|[,;\r\n])\s*(?:["']([^"']+)["']|([A-Za-z0-9_]+))\s*:\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|(\d+(?:\.\d+)?)|(true|false))(?=\s*(?:[,;\r\n}]|$))/gm;
    let match: RegExpExecArray | null;
    while ((match = pairRe.exec(manifestBlock)) !== null) {
      const key = (match[1] ?? match[2] ?? "").trim();
      const value = match[3] ?? match[4] ?? match[5] ?? match[6];
      if (key && value !== undefined) {
        manifestEntries[key] = value;
      }
    }
  }

  return {
    filePath: configPath,
    ...(entryPoint ? { entryPoint } : {}),
    manifestEntries,
  };
}

export function discoverRsgManifest(
  cwd: string,
  explicitManifestPath?: string | false
): DiscoveredRsgManifest | null {
  if (explicitManifestPath === false) {
    return null;
  }
  const baseDir = path.resolve(cwd);
  if (typeof explicitManifestPath === "string" && explicitManifestPath.trim().length > 0) {
    const resolved = path.resolve(baseDir, explicitManifestPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`RSG manifest file not found: ${resolved}`);
    }
    const content = fs.readFileSync(resolved, "utf8");
    return {
      filePath: resolved,
      manifest: parseRsgManifest(content),
    };
  }

  const candidate = path.join(baseDir, "manifest");
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    const content = fs.readFileSync(candidate, "utf8");
    return {
      filePath: candidate,
      manifest: parseRsgManifest(content),
    };
  }

  const rokuConfig = discoverRokuConfig(baseDir);
  if (rokuConfig && Object.keys(rokuConfig.manifestEntries).length > 0) {
    const serialized = Object.entries(rokuConfig.manifestEntries)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n");
    return {
      filePath: rokuConfig.filePath,
      manifest: parseRsgManifest(serialized),
    };
  }

  return null;
}

function stripPkgPrefix(rawPath: string): string {
  if (rawPath.startsWith("pkg:/")) {
    return rawPath.slice("pkg:/".length).replace(/^\/+/, "");
  }
  return rawPath.replace(/^\/+/, "");
}

export function resolveManifestIconPath(
  manifest: ParsedRsgManifest | null | undefined,
  pkgRoot: string,
  cwd?: string
): string | null {
  if (!manifest) {
    return null;
  }
  const candidates = [manifest.iconFocusFhd, manifest.iconFocusHd].filter(
    (entry): entry is string => typeof entry === "string" && entry.trim().length > 0
  );
  if (candidates.length === 0) {
    return null;
  }

  const searchRoots = Array.from(
    new Set([path.resolve(pkgRoot), ...(cwd ? [path.resolve(cwd)] : [])])
  );

  for (const rawCandidate of candidates) {
    const rel = stripPkgPrefix(rawCandidate.trim());
    if (!rel) {
      continue;
    }
    for (const rootDir of searchRoots) {
      const fullPath = path.resolve(rootDir, rel);
      // Prevent escaping outside the workspace/pkg root via `..` segments.
      const relativeCheck = path.relative(rootDir, fullPath);
      if (relativeCheck.startsWith("..") || path.isAbsolute(relativeCheck)) {
        continue;
      }
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        return fullPath;
      }
    }
  }

  return null;
}

export function inferIconContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") {
    return "image/jpeg";
  }
  if (ext === ".webp") {
    return "image/webp";
  }
  if (ext === ".gif") {
    return "image/gif";
  }
  return "image/png";
}

export function readManifestIcon(filePath: string): LoadedManifestIcon | null {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return null;
    }
    return {
      filePath,
      bytes: fs.readFileSync(filePath),
      contentType: inferIconContentType(filePath),
    };
  } catch {
    return null;
  }
}
