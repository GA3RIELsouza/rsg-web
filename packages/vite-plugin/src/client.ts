export const DEFAULT_CORS_PROXY_PATH = "/__rsg_proxy";

export interface CorsProxyFetchOptions {
  /** Dev-server proxy route prefix (default: "/__rsg_proxy"). */
  proxyPath?: string;
  /** Underlying fetch implementation (defaults to globalThis.fetch). */
  fetch?: typeof globalThis.fetch;
  /** Override current origin used to detect cross-origin requests. */
  origin?: string;
  /** Optional predicate to customize which http/https URLs are routed through the proxy. */
  shouldProxy?: (url: URL) => boolean;
}

export function normalizeProxyPath(proxyPath = DEFAULT_CORS_PROXY_PATH): string {
  const trimmed = proxyPath.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return DEFAULT_CORS_PROXY_PATH;
  }
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

export function buildCorsProxyUrl(
  targetUrl: string,
  proxyPath = DEFAULT_CORS_PROXY_PATH
): string {
  return `${normalizeProxyPath(proxyPath)}?url=${encodeURIComponent(targetUrl)}`;
}

function getRuntimeOrigin(override?: string): string {
  if (override !== undefined) {
    return override;
  }
  const loc = (globalThis as unknown as { location?: { origin?: string } }).location;
  return typeof loc?.origin === "string" && loc.origin !== "null" ? loc.origin : "";
}

function tryParseHttpUrl(raw: string, origin: string): URL | null {
  try {
    const parsed = origin ? new URL(raw, origin) : new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed;
    }
  } catch {
    // Relative or malformed URLs are passed through untouched.
  }
  return null;
}

export function createCorsProxyFetch(
  options: CorsProxyFetchOptions = {}
): typeof globalThis.fetch {
  const proxyPath = normalizeProxyPath(options.proxyPath);
  const baseFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

  const shouldProxyUrl = (url: URL, currentOrigin: string): boolean => {
    if (options.shouldProxy) {
      return options.shouldProxy(url);
    }
    return currentOrigin ? url.origin !== currentOrigin : true;
  };

  return (input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit): Promise<Response> => {
    const currentOrigin = getRuntimeOrigin(options.origin);

    if (typeof Request !== "undefined" && input instanceof Request) {
      const parsed = tryParseHttpUrl(input.url, currentOrigin);
      if (parsed && shouldProxyUrl(parsed, currentOrigin)) {
        const proxiedUrl = buildCorsProxyUrl(parsed.toString(), proxyPath);
        return baseFetch(new Request(proxiedUrl, input), init);
      }
      return baseFetch(input, init);
    }

    const rawUrl = typeof input === "string" ? input : input.toString();
    const parsed = tryParseHttpUrl(rawUrl, currentOrigin);
    if (parsed && shouldProxyUrl(parsed, currentOrigin)) {
      return baseFetch(buildCorsProxyUrl(parsed.toString(), proxyPath), init);
    }
    return baseFetch(input, init);
  };
}

export function installCorsProxyFetch(options: CorsProxyFetchOptions = {}): () => void {
  const previousFetch = globalThis.fetch;
  const baseFetch = (options.fetch ?? previousFetch).bind(globalThis);
  const wrapped = createCorsProxyFetch({ ...options, fetch: baseFetch });
  globalThis.fetch = wrapped;
  return () => {
    if (globalThis.fetch === wrapped) {
      globalThis.fetch = previousFetch;
    }
  };
}
