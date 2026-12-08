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
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
    return null;
  }
  const content = fs.readFileSync(candidate, "utf8");
  return {
    filePath: candidate,
    manifest: parseRsgManifest(content),
  };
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
