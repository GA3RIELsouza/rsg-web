import type { IncomingMessage, ServerResponse } from "node:http";

import { DEFAULT_CORS_PROXY_PATH, normalizeProxyPath } from "./client.js";

export interface RsgCorsProxyOptions {
  /** Dev-server route prefix for proxied requests (default: "/__rsg_proxy"). */
  path?: string;
  /**
   * Optional allowlist of hostnames or host:port strings (supports "*.example.com").
   * When omitted or empty, all http/https hosts are permitted in dev mode.
   */
  allowedHosts?: string[];
  /** Upstream request timeout in milliseconds (default: 30000). */
  timeoutMs?: number;
  /** Optional fetch implementation override (primarily for testing). */
  fetch?: typeof globalThis.fetch;
}

export type CorsProxyMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: (err?: unknown) => void
) => void;

const STRIP_REQUEST_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "proxy-connection",
  "origin",
  "referer",
  "content-length",
  "accept-encoding",
]);

const STRIP_RESPONSE_HEADERS = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-encoding",
  "content-length",
  "access-control-allow-origin",
  "access-control-expose-headers",
]);

export function isHostAllowed(targetUrl: URL, allowedHosts?: string[]): boolean {
  if (!allowedHosts || allowedHosts.length === 0) {
    return true;
  }
  const hostname = targetUrl.hostname.toLowerCase();
  const host = targetUrl.host.toLowerCase();

  for (const rawRule of allowedHosts) {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) {
      continue;
    }
    if (rule.startsWith("*.")) {
      const suffix = rule.slice(1);
      if (hostname.endsWith(suffix) && hostname.length > suffix.length) {
        return true;
      }
    } else if (hostname === rule || host === rule) {
      return true;
    }
  }
  return false;
}

function sendJsonError(res: ServerResponse, statusCode: number, message: string): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ error: message }));
}

function applyCorsHeaders(res: ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Expose-Headers", "*");
}

async function readRequestBody(req: IncomingMessage): Promise<Buffer | undefined> {
  const method = (req.method ?? "GET").toUpperCase();
  if (method === "GET" || method === "HEAD") {
    return undefined;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

export function createCorsProxyMiddleware(options: RsgCorsProxyOptions = {}): CorsProxyMiddleware {
  const proxyPath = normalizeProxyPath(options.path ?? DEFAULT_CORS_PROXY_PATH);
  const timeoutMs = options.timeoutMs ?? 30_000;
  const fetchImpl = options.fetch ?? globalThis.fetch;

  return (req, res, next) => {
    const rawUrl = req.url ?? "/";
    let parsedReq: URL;
    try {
      parsedReq = new URL(rawUrl, "http://localhost");
    } catch {
      next();
      return;
    }

    if (parsedReq.pathname !== proxyPath) {
      next();
      return;
    }

    applyCorsHeaders(res);

    if ((req.method ?? "GET").toUpperCase() === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    const rawTarget = parsedReq.searchParams.get("url");
    if (!rawTarget) {
      sendJsonError(res, 400, 'Missing required "url" query parameter.');
      return;
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(rawTarget);
    } catch {
      sendJsonError(res, 400, "Invalid target URL.");
      return;
    }

    if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
      sendJsonError(res, 400, "Only http:// and https:// targets are supported.");
      return;
    }

    if (!isHostAllowed(targetUrl, options.allowedHosts)) {
      sendJsonError(res, 403, `Host "${targetUrl.host}" is not in allowedHosts.`);
      return;
    }

    void (async () => {
      try {
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) {
          if (!value || STRIP_REQUEST_HEADERS.has(key.toLowerCase())) {
            continue;
          }
          if (Array.isArray(value)) {
            headers.set(key, value.join(", "));
          } else {
            headers.set(key, value);
          }
        }

        const body = await readRequestBody(req);
        const signal =
          typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
            ? AbortSignal.timeout(timeoutMs)
            : undefined;

        const upstream = await fetchImpl(targetUrl.toString(), {
          method: req.method ?? "GET",
          headers,
          body: body ? new Uint8Array(body) : undefined,
          signal,
        });

        res.statusCode = upstream.status;
        upstream.headers.forEach((val, key) => {
          if (!STRIP_RESPONSE_HEADERS.has(key.toLowerCase())) {
            res.setHeader(key, val);
          }
        });
        applyCorsHeaders(res);

        const payload = Buffer.from(await upstream.arrayBuffer());
        res.end(payload);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (!res.headersSent) {
          sendJsonError(res, 502, `Upstream request failed: ${message}`);
        } else {
          res.end();
        }
      }
    })();
  };
}
