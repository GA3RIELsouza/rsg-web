import { resolveAssetUrl } from "../assets.js";
import type { VirtualFileSystemHandle } from "./fileSystem.js";

const PKG_FETCH_WRAPPED_SYMBOL = Symbol.for("rsg-web:pkg-fetch-wrapped");

interface PkgFetchState {
  originalFetch: typeof globalThis.fetch;
  getFileSystem: () => VirtualFileSystemHandle | null;
  getPkgBaseUrl: () => string;
}

let activePkgFetchState: PkgFetchState | null = null;

function inferContentTypeFromPath(uri: string): string {
  const clean = uri.split("?")[0]?.toLowerCase() ?? "";
  if (clean.endsWith(".json")) return "application/json; charset=utf-8";
  if (clean.endsWith(".xml")) return "application/xml; charset=utf-8";
  if (clean.endsWith(".html") || clean.endsWith(".htm")) return "text/html; charset=utf-8";
  if (clean.endsWith(".css")) return "text/css; charset=utf-8";
  if (clean.endsWith(".js") || clean.endsWith(".mjs")) return "application/javascript; charset=utf-8";
  if (clean.endsWith(".png")) return "image/png";
  if (clean.endsWith(".jpg") || clean.endsWith(".jpeg")) return "image/jpeg";
  if (clean.endsWith(".webp")) return "image/webp";
  if (clean.endsWith(".svg")) return "image/svg+xml";
  return "text/plain; charset=utf-8";
}

function extractUrlString(input: Parameters<typeof globalThis.fetch>[0]): string | null {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  if (input && typeof input === "object" && "url" in input && typeof input.url === "string") {
    return input.url;
  }
  return null;
}

export function isPkgUri(url: string): boolean {
  return /^pkg:\//i.test(url.trim());
}

export function installPkgFetchInterceptor(options: {
  getFileSystem: () => VirtualFileSystemHandle | null;
  getPkgBaseUrl: () => string;
}): void {
  const currentFetch = globalThis.fetch;
  if (typeof currentFetch !== "function") {
    return;
  }

  if (
    (currentFetch as unknown as Record<symbol, unknown>)[PKG_FETCH_WRAPPED_SYMBOL] &&
    activePkgFetchState
  ) {
    activePkgFetchState.getFileSystem = options.getFileSystem;
    activePkgFetchState.getPkgBaseUrl = options.getPkgBaseUrl;
    return;
  }

  const state: PkgFetchState = {
    originalFetch: currentFetch,
    getFileSystem: options.getFileSystem,
    getPkgBaseUrl: options.getPkgBaseUrl,
  };
  activePkgFetchState = state;

  const wrappedFetch: typeof globalThis.fetch = (input, init) => {
    const rawUrl = extractUrlString(input);
    if (rawUrl && isPkgUri(rawUrl)) {
      const fsHandle = state.getFileSystem();
      const virtualBytes = fsHandle?.readFileBytes(rawUrl);
      if (virtualBytes) {
        const bodyCopy = new Uint8Array(virtualBytes.byteLength);
        bodyCopy.set(virtualBytes);
        return Promise.resolve(
          new Response(bodyCopy.buffer, {
            status: 200,
            statusText: "OK",
            headers: {
              "content-type": inferContentTypeFromPath(rawUrl),
            },
          })
        );
      }

      const resolvedUrl = resolveAssetUrl(rawUrl, state.getPkgBaseUrl());
      if (typeof input === "string" || input instanceof URL) {
        return state.originalFetch.call(globalThis, resolvedUrl, init);
      }
      const nextRequest = new Request(resolvedUrl, input);
      return state.originalFetch.call(globalThis, nextRequest, init);
    }

    return state.originalFetch.call(globalThis, input, init);
  };

  (wrappedFetch as unknown as Record<symbol, unknown>)[PKG_FETCH_WRAPPED_SYMBOL] = true;
  globalThis.fetch = wrappedFetch;
}
