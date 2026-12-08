import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";

import {
  buildCorsProxyUrl,
  createCorsProxyFetch,
  createCorsProxyMiddleware,
  DEFAULT_CORS_PROXY_PATH,
  installCorsProxyFetch,
  isHostAllowed,
  rsgWebPlugin,
} from "../src/index";

interface MockResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: Buffer;
  ended: boolean;
  done: Promise<void>;
  raw: ServerResponse;
}

function createMockReq(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {}
): IncomingMessage {
  const emitter = new EventEmitter() as IncomingMessage & {
    [Symbol.asyncIterator]: () => AsyncGenerator<Buffer>;
  };
  emitter.url = url;
  emitter.method = options.method ?? "GET";
  emitter.headers = options.headers ?? {};
  emitter[Symbol.asyncIterator] = async function* () {
    if (options.body) {
      yield Buffer.from(options.body);
    }
  };
  return emitter;
}

function createMockRes(): MockResponse {
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const headers: Record<string, string> = {};
  const chunks: Buffer[] = [];
  const state: MockResponse = {
    statusCode: 200,
    headers,
    body: Buffer.alloc(0),
    ended: false,
    done,
    raw: null as unknown as ServerResponse,
  };

  state.raw = {
    get statusCode() {
      return state.statusCode;
    },
    set statusCode(code: number) {
      state.statusCode = code;
    },
    get headersSent() {
      return state.ended;
    },
    setHeader(name: string, value: string | number | readonly string[]) {
      headers[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value);
      return state.raw;
    },
    end(chunk?: string | Buffer) {
      if (chunk) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
      }
      state.body = Buffer.concat(chunks);
      state.ended = true;
      resolveDone();
      return state.raw;
    },
  } as unknown as ServerResponse;

  return state;
}

describe("@rsg-web/vite-plugin CORS dev proxy", () => {
  it("evaluates allowedHosts with exact matches and wildcard subdomains", () => {
    expect(isHostAllowed(new URL("https://api.example.com/v1"), undefined)).toBe(true);
    expect(isHostAllowed(new URL("https://api.example.com/v1"), ["api.example.com"])).toBe(true);
    expect(isHostAllowed(new URL("https://cdn.example.com/a.png"), ["*.example.com"])).toBe(true);
    expect(isHostAllowed(new URL("https://a.b.example.com/a.png"), ["*.example.com"])).toBe(true);
    expect(isHostAllowed(new URL("https://example.com/"), ["*.example.com"])).toBe(false);
    expect(isHostAllowed(new URL("https://evil-example.com/"), ["*.example.com"])).toBe(false);
    expect(isHostAllowed(new URL("https://other.test:8443/"), ["other.test:8443"])).toBe(true);
  });

  it("handles preflight, validation, host allowlisting, and upstream forwarding", async () => {
    const upstreamFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("fail.example.com")) {
        throw new Error("connection refused");
      }
      const reqHeaders = new Headers(init?.headers);
      return new Response(
        JSON.stringify({
          echoUrl: url,
          method: init?.method,
          auth: reqHeaders.get("authorization"),
          forwardedHost: reqHeaders.get("host"),
          body: init?.body ? Buffer.from(init.body as Uint8Array).toString("utf8") : null,
        }),
        {
          status: 201,
          headers: {
            "content-type": "application/json",
            "x-upstream-id": "ok-42",
          },
        }
      );
    }) as unknown as typeof globalThis.fetch;

    const middleware = createCorsProxyMiddleware({
      allowedHosts: ["api.example.com", "fail.example.com"],
      fetch: upstreamFetch,
    });

    // Unrelated route calls next().
    const next = vi.fn();
    middleware(createMockReq("/src/main.tsx"), createMockRes().raw, next);
    expect(next).toHaveBeenCalledTimes(1);

    // OPTIONS preflight returns 204 with CORS headers.
    const preflightRes = createMockRes();
    middleware(
      createMockReq(`${DEFAULT_CORS_PROXY_PATH}?url=${encodeURIComponent("https://api.example.com/items")}`, {
        method: "OPTIONS",
      }),
      preflightRes.raw,
      vi.fn()
    );
    await preflightRes.done;
    expect(preflightRes.statusCode).toBe(204);
    expect(preflightRes.headers["access-control-allow-origin"]).toBe("*");

    // Missing or non-http URL returns 400.
    const missingRes = createMockRes();
    middleware(createMockReq(DEFAULT_CORS_PROXY_PATH), missingRes.raw, vi.fn());
    await missingRes.done;
    expect(missingRes.statusCode).toBe(400);

    const fileProtoRes = createMockRes();
    middleware(
      createMockReq(`${DEFAULT_CORS_PROXY_PATH}?url=${encodeURIComponent("file:///etc/passwd")}`),
      fileProtoRes.raw,
      vi.fn()
    );
    await fileProtoRes.done;
    expect(fileProtoRes.statusCode).toBe(400);

    // Disallowed host returns 403.
    const blockedRes = createMockRes();
    middleware(
      createMockReq(`${DEFAULT_CORS_PROXY_PATH}?url=${encodeURIComponent("https://blocked.test/data")}`),
      blockedRes.raw,
      vi.fn()
    );
    await blockedRes.done;
    expect(blockedRes.statusCode).toBe(403);

    // Allowed POST request forwards body/headers and strips hop-by-hop host header.
    const okRes = createMockRes();
    middleware(
      createMockReq(`${DEFAULT_CORS_PROXY_PATH}?url=${encodeURIComponent("https://api.example.com/items")}`, {
        method: "POST",
        headers: {
          host: "localhost:5173",
          authorization: "Bearer test-token",
          "content-type": "application/json",
        },
        body: '{"hello":"world"}',
      }),
      okRes.raw,
      vi.fn()
    );
    await okRes.done;
    expect(okRes.statusCode).toBe(201);
    expect(okRes.headers["access-control-allow-origin"]).toBe("*");
    expect(okRes.headers["x-upstream-id"]).toBe("ok-42");
    expect(JSON.parse(okRes.body.toString("utf8"))).toEqual({
      echoUrl: "https://api.example.com/items",
      method: "POST",
      auth: "Bearer test-token",
      forwardedHost: null,
      body: '{"hello":"world"}',
    });

    // Upstream failure returns 502.
    const failRes = createMockRes();
    middleware(
      createMockReq(`${DEFAULT_CORS_PROXY_PATH}?url=${encodeURIComponent("https://fail.example.com/ping")}`),
      failRes.raw,
      vi.fn()
    );
    await failRes.done;
    expect(failRes.statusCode).toBe(502);
  });

  it("registers dev middleware via configureServer only when corsProxy is enabled", () => {
    const useDisabled = vi.fn();
    const disabledPlugin = rsgWebPlugin();
    (disabledPlugin.configureServer as (s: { middlewares: { use: typeof useDisabled } }) => void)({
      middlewares: { use: useDisabled },
    });
    expect(useDisabled).not.toHaveBeenCalled();

    const useEnabled = vi.fn();
    const enabledPlugin = rsgWebPlugin({ corsProxy: { path: "/_proxy", allowedHosts: ["api.example.com"] } });
    (enabledPlugin.configureServer as (s: { middlewares: { use: typeof useEnabled } }) => void)({
      middlewares: { use: useEnabled },
    });
    expect(useEnabled).toHaveBeenCalledTimes(1);
  });

  it("rewrites cross-origin browser fetch requests and restores globalThis.fetch on uninstall", async () => {
    expect(buildCorsProxyUrl("https://api.example.com/feed?a=1")).toBe(
      "/__rsg_proxy?url=https%3A%2F%2Fapi.example.com%2Ffeed%3Fa%3D1"
    );

    const seenUrls: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      seenUrls.push(typeof input === "string" ? input : input instanceof Request ? input.url : input.toString());
      return new Response("ok");
    }) as unknown as typeof globalThis.fetch;

    const proxiedFetch = createCorsProxyFetch({
      origin: "http://localhost:5173",
      fetch: mockFetch,
    });

    await proxiedFetch("https://api.example.com/catalog.json");
    await proxiedFetch("/local/data.json");
    await proxiedFetch("http://localhost:5173/same-origin.json");
    await proxiedFetch("data:text/plain,hello");

    expect(seenUrls).toEqual([
      "/__rsg_proxy?url=https%3A%2F%2Fapi.example.com%2Fcatalog.json",
      "/local/data.json",
      "http://localhost:5173/same-origin.json",
      "data:text/plain,hello",
    ]);

    const prevFetch = globalThis.fetch;
    const uninstall = installCorsProxyFetch({
      origin: "http://localhost:5173",
      fetch: mockFetch,
    });
    try {
      await globalThis.fetch("https://cdn.example.com/poster.png");
      expect(seenUrls[seenUrls.length - 1]).toBe(
        "/__rsg_proxy?url=https%3A%2F%2Fcdn.example.com%2Fposter.png"
      );
    } finally {
      uninstall();
    }
    expect(globalThis.fetch).toBe(prevFetch);
  });
});
