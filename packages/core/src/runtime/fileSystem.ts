import type { FileSystem, StorageEvent } from "@roku-sdk/interfaces";

export interface VirtualFileStat {
  ctime: string;
  hidden: boolean;
  mtime: string;
  permissions: "r" | "rw";
  type: "file" | "directory";
  size?: number;
  sizeex?: number;
}

export interface VirtualVolumeInfo {
  blocks: number;
  blocksize: number;
  freeblocks: number;
  mounttime: number;
  usedblocks: number;
}

export interface VirtualFileSystemOptions {
  /** Initial files seeded into volumes (e.g. `{ "pkg:/manifest": "title=My App\n", "tmp:/seed.txt": "hi" }`). */
  files?: Record<string, string | Uint8Array>;
  /** Raw manifest key-value map automatically serialized into `pkg:/manifest` if not explicitly seeded. */
  manifest?: Record<string, string>;
}

interface FsEntry {
  type: "file" | "directory";
  content?: Uint8Array;
  ctime: string;
  mtime: string;
  hidden: boolean;
}

interface VolumeState {
  name: string;
  readOnly: boolean;
  totalBlocks: number;
  blockSize: number;
  mountTime: number;
  entries: Map<string, FsEntry>;
}

const DEFAULT_BLOCK_SIZE = 4096;

function formatRokuTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  );
}

function toBytes(value: string | Uint8Array): Uint8Array {
  if (value instanceof Uint8Array) {
    return new Uint8Array(value);
  }
  return new TextEncoder().encode(value);
}

function parseFsPath(rawPath: string): { volume: string; relPath: string } | null {
  if (typeof rawPath !== "string") {
    return null;
  }
  const trimmed = rawPath.trim();
  const match = trimmed.match(/^([a-zA-Z0-9_-]+:)(?:\/(.*))?$/);
  if (!match) {
    return null;
  }
  const volume = match[1].toLowerCase();
  const rawRel = match[2] ?? "";
  const segments: string[] = [];
  for (const part of rawRel.split("/")) {
    if (!part || part === ".") {
      continue;
    }
    if (part === "..") {
      if (segments.length === 0) {
        return null;
      }
      segments.pop();
    } else {
      segments.push(part);
    }
  }
  return { volume, relPath: segments.join("/") };
}

function parentRelPath(relPath: string): string {
  const idx = relPath.lastIndexOf("/");
  return idx === -1 ? "" : relPath.slice(0, idx);
}

function baseName(relPath: string): string {
  const idx = relPath.lastIndexOf("/");
  return idx === -1 ? relPath : relPath.slice(idx + 1);
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  const pattern = escaped.replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${pattern}$`);
}

export interface VirtualFileSystemHandle {
  api: FileSystem;
  writeFile: (path: string, content: string | Uint8Array) => boolean;
  readFile: (path: string) => string | null;
  readFileBytes: (path: string) => Uint8Array | null;
  seedFiles: (files: Record<string, string | Uint8Array>) => void;
  dispatchStorageDeviceChange: (event: StorageEvent) => boolean;
}

export function createFileSystemShim(
  options: VirtualFileSystemOptions = {}
): VirtualFileSystemHandle {
  const mountTime = Math.floor(Date.now() / 1000);
  const nowStr = formatRokuTimestamp();

  const makeVolume = (name: string, readOnly: boolean, totalBlocks: number): VolumeState => {
    const entries = new Map<string, FsEntry>();
    entries.set("", {
      type: "directory",
      ctime: nowStr,
      mtime: nowStr,
      hidden: false,
    });
    return {
      name,
      readOnly,
      totalBlocks,
      blockSize: DEFAULT_BLOCK_SIZE,
      mountTime,
      entries,
    };
  };

  const volumes = new Map<string, VolumeState>([
    ["cachefs:", makeVolume("cachefs:", false, 4096)],
    ["common:", makeVolume("common:", true, 1024)],
    ["pkg:", makeVolume("pkg:", true, 2048)],
    ["tmp:", makeVolume("tmp:", false, 4096)],
  ]);

  let storageDeviceChangeHandler: ((params: StorageEvent) => void) | null = null;

  const ensureParentDirsInternal = (vol: VolumeState, relPath: string): boolean => {
    const parent = parentRelPath(relPath);
    if (!parent) {
      return true;
    }
    const parts = parent.split("/");
    let current = "";
    const ts = formatRokuTimestamp();
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      const existing = vol.entries.get(current);
      if (existing) {
        if (existing.type !== "directory") {
          return false;
        }
      } else {
        vol.entries.set(current, {
          type: "directory",
          ctime: ts,
          mtime: ts,
          hidden: part.startsWith("."),
        });
      }
    }
    return true;
  };

  const writeFileInternal = (
    path: string,
    content: string | Uint8Array,
    allowReadOnly: boolean
  ): boolean => {
    const parsed = parseFsPath(path);
    if (!parsed || !parsed.relPath) {
      return false;
    }
    const vol = volumes.get(parsed.volume);
    if (!vol || (!allowReadOnly && vol.readOnly)) {
      return false;
    }
    if (!ensureParentDirsInternal(vol, parsed.relPath)) {
      return false;
    }
    const existing = vol.entries.get(parsed.relPath);
    if (existing && existing.type === "directory") {
      return false;
    }
    const ts = formatRokuTimestamp();
    const bytes = toBytes(content);
    vol.entries.set(parsed.relPath, {
      type: "file",
      content: bytes,
      ctime: existing?.ctime ?? ts,
      mtime: ts,
      hidden: baseName(parsed.relPath).startsWith("."),
    });
    return true;
  };

  if (options.manifest && Object.keys(options.manifest).length > 0) {
    const manifestBody = Object.entries(options.manifest)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n")
      .concat("\n");
    writeFileInternal("pkg:/manifest", manifestBody, true);
  } else {
    writeFileInternal("pkg:/manifest", "title=RSG Web Preview\nmajor_version=0\nminor_version=1\nbuild_version=0\n", true);
  }

  if (options.files) {
    for (const [path, content] of Object.entries(options.files)) {
      writeFileInternal(path, content, true);
    }
  }

  const listDirectChildren = (vol: VolumeState, dirRelPath: string): string[] => {
    const entry = vol.entries.get(dirRelPath);
    if (!entry || entry.type !== "directory") {
      return [];
    }
    const prefix = dirRelPath ? `${dirRelPath}/` : "";
    const children: string[] = [];
    for (const key of vol.entries.keys()) {
      if (!key) {
        continue;
      }
      if (prefix) {
        if (!key.startsWith(prefix)) {
          continue;
        }
        const rest = key.slice(prefix.length);
        if (!rest.includes("/")) {
          children.push(rest);
        }
      } else if (!key.includes("/")) {
        children.push(key);
      }
    }
    return children.sort();
  };

  const listDescendants = (vol: VolumeState, dirRelPath: string): string[] => {
    const entry = vol.entries.get(dirRelPath);
    if (!entry || entry.type !== "directory") {
      return [];
    }
    const prefix = dirRelPath ? `${dirRelPath}/` : "";
    const descendants: string[] = [];
    for (const key of vol.entries.keys()) {
      if (!key) {
        continue;
      }
      if (prefix) {
        if (key.startsWith(prefix)) {
          descendants.push(key.slice(prefix.length));
        }
      } else {
        descendants.push(key);
      }
    }
    return descendants.sort();
  };

  const api: FileSystem = {
    apiVersion: 0,

    getVolumeList: async () => Array.from(volumes.keys()).sort(),

    getDirectoryListing: async (path: string) => {
      const parsed = parseFsPath(path);
      if (!parsed) {
        return [];
      }
      const vol = volumes.get(parsed.volume);
      if (!vol) {
        return [];
      }
      return listDirectChildren(vol, parsed.relPath);
    },

    find: async (path: string, pattern: string) => {
      const parsed = parseFsPath(path);
      if (!parsed) {
        return [];
      }
      const vol = volumes.get(parsed.volume);
      if (!vol) {
        return [];
      }
      let regex: RegExp;
      try {
        regex = new RegExp(pattern);
      } catch {
        return [];
      }
      return listDirectChildren(vol, parsed.relPath).filter((name) => regex.test(name));
    },

    findRecurse: async (path: string, pattern: string) => {
      const parsed = parseFsPath(path);
      if (!parsed) {
        return [];
      }
      const vol = volumes.get(parsed.volume);
      if (!vol) {
        return [];
      }
      let regex: RegExp;
      try {
        regex = new RegExp(pattern);
      } catch {
        return [];
      }
      return listDescendants(vol, parsed.relPath).filter((rel) => regex.test(rel));
    },

    match: async (path: string, pattern: string) => {
      const parsed = parseFsPath(path);
      if (!parsed) {
        return [];
      }
      const vol = volumes.get(parsed.volume);
      if (!vol) {
        return [];
      }
      const regex = globToRegExp(pattern);
      return listDirectChildren(vol, parsed.relPath).filter((name) => regex.test(name));
    },

    exists: async (path: string) => {
      const parsed = parseFsPath(path);
      if (!parsed) {
        return false;
      }
      const vol = volumes.get(parsed.volume);
      if (!vol) {
        return false;
      }
      return vol.entries.has(parsed.relPath);
    },

    stat: async (path: string): Promise<object> => {
      const parsed = parseFsPath(path);
      if (!parsed) {
        return {};
      }
      const vol = volumes.get(parsed.volume);
      if (!vol) {
        return {};
      }
      const entry = vol.entries.get(parsed.relPath);
      if (!entry) {
        // Verified on Roku OS 16.0.4: stat() resolves to `{}` for missing paths.
        return {};
      }
      const baseStat: VirtualFileStat = {
        ctime: entry.ctime,
        hidden: entry.hidden,
        mtime: entry.mtime,
        permissions: vol.readOnly ? "r" : "rw",
        type: entry.type,
      };
      if (entry.type === "file") {
        const size = entry.content?.byteLength ?? 0;
        baseStat.size = size;
        baseStat.sizeex = size;
      }
      return baseStat;
    },

    getVolumeInfo: async (path: string): Promise<object> => {
      const parsed = parseFsPath(path);
      if (!parsed) {
        return {};
      }
      const vol = volumes.get(parsed.volume);
      if (!vol) {
        return {};
      }
      let usedBytes = 0;
      for (const entry of vol.entries.values()) {
        if (entry.type === "file" && entry.content) {
          usedBytes += entry.content.byteLength;
        }
      }
      const usedBlocks = Math.min(vol.totalBlocks, Math.ceil(usedBytes / vol.blockSize));
      const info: VirtualVolumeInfo = {
        blocks: vol.totalBlocks,
        blocksize: vol.blockSize,
        freeblocks: Math.max(0, vol.totalBlocks - usedBlocks),
        mounttime: vol.mountTime,
        usedblocks: usedBlocks,
      };
      return info;
    },

    createDirectory: async (path: string) => {
      const parsed = parseFsPath(path);
      if (!parsed || !parsed.relPath) {
        return false;
      }
      const vol = volumes.get(parsed.volume);
      if (!vol || vol.readOnly) {
        return false;
      }
      const existing = vol.entries.get(parsed.relPath);
      if (existing) {
        return existing.type === "directory";
      }
      if (!ensureParentDirsInternal(vol, parsed.relPath)) {
        return false;
      }
      const ts = formatRokuTimestamp();
      vol.entries.set(parsed.relPath, {
        type: "directory",
        ctime: ts,
        mtime: ts,
        hidden: baseName(parsed.relPath).startsWith("."),
      });
      return true;
    },

    delete: async (path: string) => {
      const parsed = parseFsPath(path);
      if (!parsed || !parsed.relPath) {
        return false;
      }
      const vol = volumes.get(parsed.volume);
      if (!vol || vol.readOnly) {
        return false;
      }
      const entry = vol.entries.get(parsed.relPath);
      if (!entry) {
        // Verified on Roku OS 16.0.4: delete() on missing writable path returns true.
        return true;
      }
      vol.entries.delete(parsed.relPath);
      if (entry.type === "directory") {
        const prefix = `${parsed.relPath}/`;
        for (const key of Array.from(vol.entries.keys())) {
          if (key.startsWith(prefix)) {
            vol.entries.delete(key);
          }
        }
      }
      return true;
    },

    copyFile: async (src: string, dest: string) => {
      const parsedSrc = parseFsPath(src);
      const parsedDest = parseFsPath(dest);
      if (!parsedSrc || !parsedDest || !parsedSrc.relPath || !parsedDest.relPath) {
        return false;
      }
      const srcVol = volumes.get(parsedSrc.volume);
      const destVol = volumes.get(parsedDest.volume);
      if (!srcVol || !destVol || destVol.readOnly) {
        return false;
      }
      const srcEntry = srcVol.entries.get(parsedSrc.relPath);
      if (!srcEntry || srcEntry.type !== "file") {
        return false;
      }
      const destParent = parentRelPath(parsedDest.relPath);
      const destParentEntry = destVol.entries.get(destParent);
      if (!destParentEntry || destParentEntry.type !== "directory") {
        return false;
      }
      const existingDest = destVol.entries.get(parsedDest.relPath);
      if (existingDest && existingDest.type === "directory") {
        return false;
      }
      const ts = formatRokuTimestamp();
      destVol.entries.set(parsedDest.relPath, {
        type: "file",
        content: srcEntry.content ? new Uint8Array(srcEntry.content) : new Uint8Array(),
        ctime: existingDest?.ctime ?? ts,
        mtime: ts,
        hidden: baseName(parsedDest.relPath).startsWith("."),
      });
      return true;
    },

    rename: async (src: string, dest: string) => {
      const parsedSrc = parseFsPath(src);
      const parsedDest = parseFsPath(dest);
      if (
        !parsedSrc ||
        !parsedDest ||
        !parsedSrc.relPath ||
        !parsedDest.relPath ||
        parsedSrc.volume !== parsedDest.volume
      ) {
        return false;
      }
      const vol = volumes.get(parsedSrc.volume);
      if (!vol || vol.readOnly) {
        return false;
      }
      const srcEntry = vol.entries.get(parsedSrc.relPath);
      if (!srcEntry) {
        return false;
      }
      const destParent = parentRelPath(parsedDest.relPath);
      const destParentEntry = vol.entries.get(destParent);
      if (!destParentEntry || destParentEntry.type !== "directory") {
        return false;
      }
      if (parsedSrc.relPath === parsedDest.relPath) {
        return true;
      }

      const ts = formatRokuTimestamp();
      if (srcEntry.type === "file") {
        vol.entries.delete(parsedSrc.relPath);
        vol.entries.set(parsedDest.relPath, {
          ...srcEntry,
          mtime: ts,
          hidden: baseName(parsedDest.relPath).startsWith("."),
        });
        return true;
      }

      const oldPrefix = `${parsedSrc.relPath}/`;
      if (parsedDest.relPath.startsWith(oldPrefix)) {
        return false;
      }
      const moved: Array<[string, FsEntry]> = [];
      for (const [key, value] of vol.entries.entries()) {
        if (key === parsedSrc.relPath) {
          moved.push([
            parsedDest.relPath,
            { ...value, mtime: ts, hidden: baseName(parsedDest.relPath).startsWith(".") },
          ]);
        } else if (key.startsWith(oldPrefix)) {
          moved.push([`${parsedDest.relPath}/${key.slice(oldPrefix.length)}`, value]);
        }
      }
      for (const key of Array.from(vol.entries.keys())) {
        if (key === parsedSrc.relPath || key.startsWith(oldPrefix)) {
          vol.entries.delete(key);
        }
      }
      for (const [newKey, val] of moved) {
        vol.entries.set(newKey, val);
      }
      return true;
    },

    setStorageDeviceChangeHandler: (handler) => {
      storageDeviceChangeHandler = handler;
    },
  };

  return {
    api,
    writeFile: (path, content) => writeFileInternal(path, content, true),
    readFile: (path) => {
      const parsed = parseFsPath(path);
      if (!parsed || !parsed.relPath) {
        return null;
      }
      const entry = volumes.get(parsed.volume)?.entries.get(parsed.relPath);
      if (!entry || entry.type !== "file") {
        return null;
      }
      return new TextDecoder().decode(entry.content ?? new Uint8Array());
    },
    readFileBytes: (path) => {
      const parsed = parseFsPath(path);
      if (!parsed || !parsed.relPath) {
        return null;
      }
      const entry = volumes.get(parsed.volume)?.entries.get(parsed.relPath);
      if (!entry || entry.type !== "file") {
        return null;
      }
      return new Uint8Array(entry.content ?? new Uint8Array());
    },
    seedFiles: (files) => {
      for (const [path, content] of Object.entries(files)) {
        writeFileInternal(path, content, true);
      }
    },
    dispatchStorageDeviceChange: (event) => {
      const volName = event.value.trim().toLowerCase().endsWith(":")
        ? event.value.trim().toLowerCase()
        : `${event.value.trim().toLowerCase()}:`;
      if (event.type === "storageDeviceAdded") {
        if (!volumes.has(volName)) {
          volumes.set(volName, makeVolume(volName, false, 8192));
        }
      } else if (event.type === "storageDeviceRemoved") {
        if (volName !== "cachefs:" && volName !== "common:" && volName !== "pkg:" && volName !== "tmp:") {
          volumes.delete(volName);
        }
      }
      if (!storageDeviceChangeHandler) {
        return false;
      }
      storageDeviceChangeHandler({ ...event });
      return true;
    },
  };
}
