import { RuntimeInterfaces, type LoggerAPI, type SignalBeacon } from "@roku-sdk/interfaces";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearDevConsoleLogs,
  createFirmwareFetchEnvironment,
  formatDevConsoleLine,
  getDevConsoleLogs,
  installFirmwareFetch,
  isFirmwareFetchInstalled,
  LOG_LEVEL,
  restoreFirmwareFetch,
  subscribeDevConsoleLogs,
} from "../src/index";
import { cleanupRsg, renderRsg } from "../src/testing";

afterEach(() => {
  cleanupRsg();
  restoreFirmwareFetch();
});

describe("Phase 20 — strict firmware fetch compatibility mode (Roku OS 16.0.4 parity)", () => {
  it("enforces case-sensitive Headers returning undefined on miss, insert-if-absent append, and plain Array keys/values", () => {
    const env = createFirmwareFetchEnvironment();

    expect(() => env.HeadersHostFunc(undefined)).toThrow(
      "Headers constructor argument must be an object"
    );

    const empty = new env.Headers();
    expect(empty.get("X-Missing")).toBeUndefined();
    expect(empty.get("X-Missing")).not.toBeNull();
    expect(empty.keys()).toEqual([]);
    expect(Array.isArray(empty.keys())).toBe(true);
    expect(empty.values()).toEqual([]);
    expect(Array.isArray(empty.values())).toBe(true);
    expect((empty as unknown as Record<string, unknown>).entries).toBeUndefined();
    expect((empty as unknown as Record<string, unknown>).forEach).toBeUndefined();
    expect((empty as unknown as Record<symbol, unknown>)[Symbol.iterator]).toBeUndefined();

    // Constructor wrapper accepts explicit undefined (matching @roku-sdk/native).
    const emptyUndef = new env.Headers(undefined);
    expect(emptyUndef.keys()).toEqual([]);

    const h = new env.Headers({ "X-Test": "Val1", "content-type": "text/plain" });
    expect(h.get("X-Test")).toBe("Val1");
    expect(h.get("x-test")).toBeUndefined();
    expect(h.has("X-Test")).toBe(true);
    expect(h.has("x-test")).toBe(false);

    // Hardware-verified on Roku OS 16.0.4: append does not overwrite existing exact key.
    h.append("X-Test", "Val2");
    expect(h.get("X-Test")).toBe("Val1");
    h.append("x-test", "LowerVal");
    expect(h.get("x-test")).toBe("LowerVal");
    expect(h.keys()).toEqual(["X-Test", "content-type", "x-test"]);

    h.set("X-Test", "Replaced");
    expect(h.get("X-Test")).toBe("Replaced");
    h.delete("X-Test");
    expect(h.get("X-Test")).toBeUndefined();
    expect(h.keys()).toEqual(["content-type", "x-test"]);
  });

  it("matches firmware AbortController, AbortSignal, HttpsAgent, Request, and Response shapes", async () => {
    const env = createFirmwareFetchEnvironment();

    // HttpsAgent
    expect(() => env.HttpsAgentHostFunc()).toThrow("HttpsAgent constructor requires one argument");
    const agent = new env.HttpsAgent({ certificatesFile: "common:/certs/ca-bundle.crt" });
    expect(typeof agent).toBe("object");
    expect(() => new env.HttpsAgent({ certificatesFile: "pkg:/certs/missing.pem" })).not.toThrow();

    // AbortController & AbortSignal (no addEventListener, reason starts as "")
    const ac = new env.AbortController();
    expect(ac instanceof env.AbortController).toBe(false);
    expect(ac.signal.aborted).toBe(false);
    expect(ac.signal.reason).toBe("");
    expect((ac.signal as unknown as Record<string, unknown>).addEventListener).toBeUndefined();
    expect((ac.signal as unknown as Record<string, unknown>).removeEventListener).toBeUndefined();
    expect((ac.signal as unknown as Record<string, unknown>).throwIfAborted).toBeUndefined();
    expect((ac.signal as unknown as Record<string, unknown>).onabort).toBeUndefined();

    ac.abort();
    expect(ac.signal.aborted).toBe(true);
    expect(ac.signal.reason).toBe("AbortError");

    const acCustom = new env.AbortController();
    acCustom.abort("user-cancelled");
    expect(acCustom.signal.aborted).toBe(true);
    expect(acCustom.signal.reason).toBe("user-cancelled");

    const acBad = new env.AbortController();
    expect(() => acBad.abort(123 as unknown as string)).toThrow(
      "Value is number, expected a String"
    );

    const rawAc = env.AbortControllerHostFunc();
    expect(() => rawAc.abort(undefined)).toThrow("Value is undefined, expected a String");

    const standaloneSig = new env.AbortSignal();
    expect(standaloneSig.aborted).toBe(false);
    expect(standaloneSig.reason).toBe("");

    // Request: readable url/method/headers/body:{used:false}, no signal/agent, string-only body.
    const req = new env.Request("https://api.example.test/v1", {
      method: "POST",
      headers: { "X-Req": "Yes" },
      body: "hello",
      signal: acCustom.signal,
      agent,
    });
    expect(req.url).toBe("https://api.example.test/v1");
    expect(req.method).toBe("POST");
    expect(req.headers?.get("X-Req")).toBe("Yes");
    expect(req.headers?.get("x-req")).toBeUndefined();
    expect((req as unknown as { body: unknown }).body).toEqual({ used: false });
    expect((req as unknown as { signal: unknown }).signal).toBeUndefined();
    expect((req as unknown as { agent: unknown }).agent).toBeUndefined();

    expect(
      () =>
        new env.Request("https://api.example.test/v1", {
          method: "POST",
          body: 123 as unknown as string,
        })
    ).toThrow("Request body must be a string");

    // Empty Response constructor
    const emptyRes = new env.Response();
    expect(emptyRes.url).toBe("");
    expect(emptyRes.status).toBe(-1);
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.error).toBe("");
    await expect(emptyRes.text()).rejects.toThrow("Response body format callback is not set");
    expect(() => new env.Response("unexpected" as never)).toThrow(
      "Response constructor does not take any arguments"
    );
  });

  it("matches firmware fetch() transport semantics: blob() as ArrayBuffer, single read, 404/500, invalid JSON, abort & error objects", async () => {
    const capturedCalls: Array<{ url: string; init: globalThis.RequestInit | undefined }> = [];
    const mockTransport = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      capturedCalls.push({ url, init });

      if (url.endsWith("/json")) {
        return new globalThis.Response(JSON.stringify({ ok: true, count: 3 }), {
          status: 200,
          headers: { "Content-Type": "application/json", "X-Custom": "Alpha" },
        });
      }
      if (url.endsWith("/bytes")) {
        return new globalThis.Response(new Uint8Array([0x48, 0x69, 0x00, 0xff]), {
          status: 200,
          headers: { "Content-Type": "application/octet-stream" },
        });
      }
      if (url.endsWith("/bad-json")) {
        return new globalThis.Response("not-json{", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/status-404")) {
        return new globalThis.Response(JSON.stringify({ err: "missing" }), { status: 404 });
      }
      if (url.endsWith("/slow")) {
        return new Promise<globalThis.Response>((resolve, reject) => {
          const timer = setTimeout(() => {
            resolve(new globalThis.Response("slow-ok", { status: 200 }));
          }, 5000);
          init?.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new Error("aborted"));
          });
        });
      }
      if (url.endsWith("/echo")) {
        return new globalThis.Response(
          JSON.stringify({ method: init?.method, body: init?.body, headers: init?.headers }),
          { status: 200 }
        );
      }
      throw new TypeError("Could not connect to server");
    }) as unknown as typeof globalThis.fetch;

    const env = createFirmwareFetchEnvironment({ fetch: mockTransport });

    // 1. 200 JSON + single-read guard + lower-cased Web Response headers (case-sensitive!)
    const jsonRes = await env.fetch("https://api.test/json");
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.ok).toBe(true);
    expect(jsonRes.error).toBe("");
    expect(jsonRes.headers.get("content-type")).toBe("application/json");
    expect(jsonRes.headers.get("Content-Type")).toBeUndefined();
    expect(jsonRes.headers.get("missing")).toBeUndefined();
    expect(await jsonRes.json<{ ok: boolean; count: number }>()).toEqual({ ok: true, count: 3 });
    await expect(jsonRes.text()).rejects.toThrow("Response body format already set");

    // 2. blob() resolves ArrayBuffer (not Blob!)
    const bytesRes = await env.fetch("https://api.test/bytes");
    const blobBuf = await bytesRes.blob();
    expect(blobBuf instanceof ArrayBuffer).toBe(true);
    expect(Array.from(new Uint8Array(blobBuf))).toEqual([0x48, 0x69, 0x00, 0xff]);

    // 3. 404 resolves with ok=false, error=""
    const notFoundRes = await env.fetch("https://api.test/status-404");
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.ok).toBe(false);
    expect(notFoundRes.error).toBe("");
    expect(await notFoundRes.text()).toBe('{"err":"missing"}');

    // 4. Invalid JSON rejects with SyntaxError
    const badJsonRes = await env.fetch("https://api.test/bad-json");
    await expect(badJsonRes.json()).rejects.toBeInstanceOf(SyntaxError);

    // 5. Request object forwards hidden body/agent cleanly (stripping agent for transport)
    const agent = new env.HttpsAgent({ certificatesFile: "common:/certs/ca-bundle.crt" });
    const postReq = new env.Request("https://api.test/echo", {
      method: "POST",
      headers: { "X-Token": "abc" },
      body: "payload-1",
      agent,
    });
    const echoRes = await env.fetch(postReq);
    expect(await echoRes.json()).toEqual({
      method: "POST",
      body: "payload-1",
      headers: { "X-Token": "abc" },
    });
    const lastCall = capturedCalls[capturedCalls.length - 1];
    expect((lastCall.init as Record<string, unknown>)?.agent).toBeUndefined();

    // 6. Non-string body rejects with firmware TypeError object (not instanceof Error)
    await env
      .fetch("https://api.test/echo", { method: "POST", body: 123 as unknown as string })
      .then(
        () => {
          throw new Error("expected rejection");
        },
        (err: { name: string; message: string; toString: () => string }) => {
          expect(err instanceof Error).toBe(false);
          expect(err.name).toBe("TypeError");
          expect(err.message).toBe("Request body must be a string");
          expect(err.toString()).toBe("TypeError: Request body must be a string");
        }
      );

    // 7. Pre-aborted and mid-flight AbortController reject with firmware AbortError object
    const preAc = new env.AbortController();
    preAc.abort("pre-cancel");
    await env.fetch("https://api.test/json", { signal: preAc.signal }).then(
      () => {
        throw new Error("expected abort");
      },
      (err: { name: string; message: string }) => {
        expect(err instanceof Error).toBe(false);
        expect(err.name).toBe("AbortError");
        expect(err.message).toBe("pre-cancel");
      }
    );

    const midAc = new env.AbortController();
    const slowPromise = env.fetch("https://api.test/slow", { signal: midAc.signal });
    midAc.abort();
    await slowPromise.then(
      () => {
        throw new Error("expected mid-flight abort");
      },
      (err: { name: string; message: string }) => {
        expect(err instanceof Error).toBe(false);
        expect(err.name).toBe("AbortError");
        expect(err.message).toBe("AbortError");
      }
    );

    // 8. Network error rejects with firmware DataError object
    await env.fetch("https://api.test/unreachable").then(
      () => {
        throw new Error("expected network error");
      },
      (err: { name: string; message: string }) => {
        expect(err instanceof Error).toBe(false);
        expect(err.name).toBe("DataError");
        expect(err.message).toContain("Could not connect");
      }
    );
  });

  it("installs opt-in strict firmware fetch via installFirmwareFetch() and renderRsg() and restores cleanly on cleanupRsg()", async () => {
    const origFetch = globalThis.fetch;
    const origHeaders = globalThis.Headers;
    const origAbortController = globalThis.AbortController;

    expect(isFirmwareFetchInstalled()).toBe(false);

    const restore = installFirmwareFetch({
      fetch: vi.fn(async () => new globalThis.Response("hi", { status: 200 })) as unknown as typeof globalThis.fetch,
    });
    expect(isFirmwareFetchInstalled()).toBe(true);
    expect(new globalThis.Headers().get("missing")).toBeUndefined();
    expect(typeof (globalThis as unknown as Record<string, unknown>).HttpsAgent).toBe("function");
    expect((new globalThis.AbortController().signal as unknown as Record<string, unknown>).addEventListener).toBeUndefined();

    restore();
    expect(isFirmwareFetchInstalled()).toBe(false);
    expect(globalThis.fetch).toBe(origFetch);
    expect(globalThis.Headers).toBe(origHeaders);
    expect(globalThis.AbortController).toBe(origAbortController);

    // Via renderRsg({ runtime: { firmwareFetch: true } }) -> auto-restored by cleanupRsg().
    await renderRsg(() => null, { runtime: { firmwareFetch: true } });
    expect(isFirmwareFetchInstalled()).toBe(true);
    cleanupRsg();
    expect(isFirmwareFetchInstalled()).toBe(false);
    expect(globalThis.fetch).toBe(origFetch);
  });

  it("records LoggerAPI and SignalBeacon emissions into structured dev-console logs matching Roku OS 16.0.4 :8085 format", async () => {
    await renderRsg(() => null);
    clearDevConsoleLogs();

    const streamed: string[] = [];
    const unsub = subscribeDevConsoleLogs((entry) => {
      streamed.push(entry.formatted);
    });

    const loggerApi = globalThis.roku.getRuntimeSingletonSync(
      RuntimeInterfaces.LoggerAPI
    ) as LoggerAPI;
    const ref = loggerApi.getLoggerRef("ProbeSrc");
    loggerApi.logDevConsole(ref, LOG_LEVEL.INFO, "hello-world", "sub");

    const beaconApi = globalThis.roku.getRuntimeSingletonSync(
      RuntimeInterfaces.SignalBeacon
    ) as SignalBeacon;
    beaconApi.signal("AppLaunchComplete");

    unsub();

    const logs = getDevConsoleLogs();
    expect(logs.length).toBe(2);
    expect(logs[0].level).toBe("info");
    expect(logs[0].source).toBe("ProbeSrc.sub");
    expect(logs[0].formatted).toMatch(
      /^\d{2}-\d{2} \d{2}-\d{2}-\d{2}\.\d{3} \[INFO\] \[ProbeSrc\.sub\] \[1\] hello-world$/
    );
    expect(logs[1].level).toBe("beacon");
    expect(logs[1].formatted).toMatch(
      /^\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3} sdkl \[beacon\.signal\] \|AppLaunchComplete-+> TimeBase\(0 ms\)$/
    );
    expect(streamed).toHaveLength(2);
    expect(
      formatDevConsoleLine({
        timestamp: Date.UTC(2026, 11, 14, 13, 54, 18, 19),
        level: "console",
        source: "console",
        message: "ts log",
      })
    ).toBe("[TS]: ts log");
  });
});
