import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";

import {
  attachEcpBridge,
  createEcpMiddleware,
  DEFAULT_ECP_RELAY_PATH,
  isLoopbackAddress,
  mapEcpKeyToRemoteKey,
  rsgWebPlugin,
  type EcpBridgeOptions,
  type EcpHostLike,
  type EcpRelayCommand,
  type EcpStageLike,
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
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    remoteAddress?: string;
  } = {}
): IncomingMessage {
  const emitter = new EventEmitter() as IncomingMessage & {
    [Symbol.asyncIterator]: () => AsyncGenerator<Buffer>;
  };
  emitter.url = url;
  emitter.method = options.method ?? "GET";
  emitter.headers = options.headers ?? {};
  emitter.socket = {
    remoteAddress: options.remoteAddress ?? "127.0.0.1",
  } as IncomingMessage["socket"];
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

  const rawEmitter = new EventEmitter();
  Object.defineProperties(rawEmitter, {
    statusCode: {
      get() {
        return state.statusCode;
      },
      set(code: number) {
        state.statusCode = code;
      },
      enumerable: true,
    },
    headersSent: {
      get() {
        return state.ended;
      },
      enumerable: true,
    },
  });
  Object.assign(rawEmitter, {
    setHeader(name: string, value: string | number | readonly string[]) {
      headers[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value);
      return state.raw;
    },
    write(chunk: string | Buffer) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
      return true;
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
  });
  state.raw = rawEmitter as unknown as ServerResponse;

  return state;
}

function connectMockBrowserTab(
  middleware: ReturnType<typeof createEcpMiddleware>,
  bridgeOptions: EcpBridgeOptions
) {
  const bridge = attachEcpBridge({
    ...bridgeOptions,
    EventSource: undefined,
  });

  const sseReq = createMockReq(`${DEFAULT_ECP_RELAY_PATH}/events`, {
    method: "GET",
    remoteAddress: "127.0.0.1",
  });
  const sseEmitter = new EventEmitter();
  const sseRes = Object.assign(sseEmitter, {
    statusCode: 200,
    setHeader: () => sseRes,
    write: (chunk: string | Buffer) => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      const match = text.match(/event:\s*command\s*\ndata:\s*(.+)\n/);
      if (match) {
        const command = JSON.parse(match[1]) as EcpRelayCommand;
        void bridge.handleCommand(command).then((reply) => {
          const replyRes = createMockRes();
          middleware(
            createMockReq(`${DEFAULT_ECP_RELAY_PATH}/reply`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(reply),
              remoteAddress: "127.0.0.1",
            }),
            replyRes.raw,
            vi.fn()
          );
        });
      }
      return true;
    },
    end: () => {
      sseEmitter.emit("close");
      return sseRes;
    },
  }) as unknown as ServerResponse;

  middleware(sseReq, sseRes, vi.fn());

  return {
    bridge,
    disconnect: () => {
      bridge.disconnect();
      sseReq.emit("close");
    },
  };
}

function createSampleHostAndStage(): { host: EcpHostLike; stage: EcpStageLike } {
  const stageEl = document.createElement("div");
  stageEl.style.backgroundColor = "#0f1117";
  const host: EcpHostLike = {
    rootNode: {
      tag: "anchor",
      props: {},
      focused: false,
      children: [
        {
          tag: "group",
          props: { id: "home-scene", translation: [0, 0] },
          focused: false,
          children: [
            {
              tag: "rectangle",
              props: {
                id: "hero-btn",
                translation: [100, 200],
                width: 300,
                height: 80,
                color: "0x2563EBFF",
              },
              focused: true,
              children: [],
            },
            {
              tag: "label",
              props: {
                id: "hero-label",
                translation: [120, 220],
                width: 260,
                height: 40,
                text: "Start Preview & Go",
                visible: true,
              },
              focused: false,
              children: [],
            },
            {
              tag: "group",
              props: { id: "hidden-panel", visible: false },
              focused: false,
              children: [],
            },
          ],
        },
      ],
    },
  };
  return {
    host,
    stage: { stage: stageEl, width: 1920, height: 1080 },
  };
}

describe("@rsg-web/vite-plugin localhost ECP bridge", () => {
  it("enforces loopback-only access and rejects non-loopback requests with 403", async () => {
    expect(isLoopbackAddress("127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("::1")).toBe(true);
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("192.168.1.42")).toBe(false);
    expect(isLoopbackAddress("10.0.0.1")).toBe(false);
    expect(isLoopbackAddress(undefined)).toBe(false);

    const middleware = createEcpMiddleware();

    // Unrelated Vite route passes through via next().
    const next = vi.fn();
    middleware(
      createMockReq("/src/App.tsx", { remoteAddress: "192.168.1.42" }),
      createMockRes().raw,
      next
    );
    expect(next).toHaveBeenCalledTimes(1);

    // Non-loopback IP on ECP route -> 403.
    const lanRes = createMockRes();
    middleware(
      createMockReq("/query/device-info", { remoteAddress: "192.168.1.42" }),
      lanRes.raw,
      vi.fn()
    );
    await lanRes.done;
    expect(lanRes.statusCode).toBe(403);

    // Non-loopback X-Forwarded-For hop -> 403.
    const fwdRes = createMockRes();
    middleware(
      createMockReq("/keypress/Select", {
        method: "POST",
        remoteAddress: "127.0.0.1",
        headers: { "x-forwarded-for": "203.0.113.5, 127.0.0.1" },
      }),
      fwdRes.raw,
      vi.fn()
    );
    await fwdRes.done;
    expect(fwdRes.statusCode).toBe(403);

    // Non-loopback on SSE relay endpoint -> 403.
    const relayRes = createMockRes();
    middleware(
      createMockReq(`${DEFAULT_ECP_RELAY_PATH}/events`, { remoteAddress: "10.1.2.3" }),
      relayRes.raw,
      vi.fn()
    );
    await relayRes.done;
    expect(relayRes.statusCode).toBe(403);

    middleware.close();
  });

  it("maps standard ECP key names and Lit_<char> keys to @roku-sdk/interfaces RemoteKeyName", () => {
    expect(mapEcpKeyToRemoteKey("Up")).toBe("up");
    expect(mapEcpKeyToRemoteKey("Down")).toBe("down");
    expect(mapEcpKeyToRemoteKey("Left")).toBe("left");
    expect(mapEcpKeyToRemoteKey("Right")).toBe("right");
    expect(mapEcpKeyToRemoteKey("Select")).toBe("OK");
    expect(mapEcpKeyToRemoteKey("Back")).toBe("back");
    expect(mapEcpKeyToRemoteKey("Home")).toBe("home");
    expect(mapEcpKeyToRemoteKey("Info")).toBe("options");
    expect(mapEcpKeyToRemoteKey("Play")).toBe("play");
    expect(mapEcpKeyToRemoteKey("Rev")).toBe("rewind");
    expect(mapEcpKeyToRemoteKey("Fwd")).toBe("fastforward");
    expect(mapEcpKeyToRemoteKey("InstantReplay")).toBe("replay");
    expect(mapEcpKeyToRemoteKey("Backspace")).toBe("backspace");
    expect(mapEcpKeyToRemoteKey("Lit_a")).toBe("Lit_a");
    expect(mapEcpKeyToRemoteKey("Lit_%20")).toBe("Lit_ ");
    expect(mapEcpKeyToRemoteKey("Lit_-")).toBe("Lit_-");
    expect(mapEcpKeyToRemoteKey("Lit_")).toBeNull();
    expect(mapEcpKeyToRemoteKey("UnknownButton")).toBeNull();
  });

  it("returns 503 when no preview browser tab is connected and 400 on unknown keys", async () => {
    const middleware = createEcpMiddleware();

    const badKeyRes = createMockRes();
    middleware(createMockReq("/keypress/NotARealKey", { method: "POST" }), badKeyRes.raw, vi.fn());
    await badKeyRes.done;
    expect(badKeyRes.statusCode).toBe(400);

    for (const [method, url] of [
      ["POST", "/keypress/Select"],
      ["POST", "/launch/dev?contentId=1"],
      ["GET", "/query/device-info"],
      ["GET", "/query/active-app"],
      ["GET", "/query/scenegraph"],
      ["GET", "/query/screenshot"],
      ["POST", "/screenshot"],
    ] as const) {
      const res = createMockRes();
      middleware(createMockReq(url, { method }), res.raw, vi.fn());
      await res.done;
      expect(res.statusCode).toBe(503);
    }

    middleware.close();
  });

  it("relays keypress/keydown/keyup, launch params, XML/JSON queries, and screenshots through a connected browser tab", async () => {
    const middleware = createEcpMiddleware();
    const { host, stage } = createSampleHostAndStage();
    const dispatchedKeys: Array<{ key: string; press: boolean }> = [];
    const launches: Array<{ appId: string; params: Record<string, string> }> = [];

    const tab = connectMockBrowserTab(middleware, {
      host,
      stage,
      focusBridge: {
        dispatchKey: (key, press) => {
          dispatchedKeys.push({ key, press });
          return true;
        },
      },
      onLaunch: (params, appId) => {
        launches.push({ appId, params });
      },
      getDeviceInfo: () => ({
        model: "RSG-WEB-FHD",
        videoMode: "1080p",
        graphicsPlatform: "opengl",
        currentLocale: "en_US",
        userCountryCode: "US",
        timezone: "UTC",
        channelClientId: "00000000-0000-4000-8000-000000000001",
        osVersion: { major: "16", minor: "0", revision: "0", build: "0000" },
      }),
      getAppInfo: () => ({
        id: "dev",
        title: "Sample Preview App",
        version: "1.2.3",
      }),
    });

    expect(middleware.getConnectedClientCount()).toBe(1);

    // keypress/Select dispatches press=true then press=false with "OK".
    const selectRes = createMockRes();
    middleware(createMockReq("/keypress/Select", { method: "POST" }), selectRes.raw, vi.fn());
    await selectRes.done;
    expect(selectRes.statusCode).toBe(200);

    // keydown/Right + keyup/Right + keypress/Lit_%20.
    const downRes = createMockRes();
    middleware(createMockReq("/keydown/Right", { method: "POST" }), downRes.raw, vi.fn());
    await downRes.done;
    expect(downRes.statusCode).toBe(200);

    const upRes = createMockRes();
    middleware(createMockReq("/keyup/Right", { method: "POST" }), upRes.raw, vi.fn());
    await upRes.done;
    expect(upRes.statusCode).toBe(200);

    const litRes = createMockRes();
    middleware(createMockReq("/keypress/Lit_%20", { method: "POST" }), litRes.raw, vi.fn());
    await litRes.done;
    expect(litRes.statusCode).toBe(200);

    expect(dispatchedKeys).toEqual([
      { key: "OK", press: true },
      { key: "OK", press: false },
      { key: "right", press: true },
      { key: "right", press: false },
      { key: "Lit_ ", press: true },
      { key: "Lit_ ", press: false },
    ]);

    // POST /launch/dev relays query params.
    const launchRes = createMockRes();
    middleware(
      createMockReq("/launch/dev?contentId=ep-42&mediaType=episode", { method: "POST" }),
      launchRes.raw,
      vi.fn()
    );
    await launchRes.done;
    expect(launchRes.statusCode).toBe(200);
    expect(launches).toEqual([
      { appId: "dev", params: { contentId: "ep-42", mediaType: "episode" } },
    ]);

    // GET /query/device-info returns clean-room XML by default and JSON with Accept header.
    const devXmlRes = createMockRes();
    middleware(createMockReq("/query/device-info"), devXmlRes.raw, vi.fn());
    await devXmlRes.done;
    expect(devXmlRes.statusCode).toBe(200);
    expect(devXmlRes.headers["content-type"]).toContain("application/xml");
    const devXml = devXmlRes.body.toString("utf8");
    expect(devXml).toContain("<model-name>rsg-web-preview</model-name>");
    expect(devXml).toContain("<friendly-device-name>rsg-web Preview</friendly-device-name>");
    expect(devXml).toContain("<software-version>16.0</software-version>");
    expect(devXml).toContain("<display-width>1920</display-width>");

    const devJsonRes = createMockRes();
    middleware(
      createMockReq("/query/device-info", { headers: { accept: "application/json" } }),
      devJsonRes.raw,
      vi.fn()
    );
    await devJsonRes.done;
    expect(devJsonRes.statusCode).toBe(200);
    expect(devJsonRes.headers["content-type"]).toContain("application/json");
    const devJson = JSON.parse(devJsonRes.body.toString("utf8"));
    expect(devJson.modelName).toBe("rsg-web-preview");
    expect(devJson.videoMode).toBe("1080p");

    // GET /query/active-app returns XML with id="dev".
    const appXmlRes = createMockRes();
    middleware(createMockReq("/query/active-app"), appXmlRes.raw, vi.fn());
    await appXmlRes.done;
    expect(appXmlRes.statusCode).toBe(200);
    const appXml = appXmlRes.body.toString("utf8");
    expect(appXml).toContain('<app id="dev" type="appl" version="1.2.3">Sample Preview App</app>');

    // GET /query/scenegraph returns XML and JSON tree representations.
    const sgXmlRes = createMockRes();
    middleware(createMockReq("/query/scenegraph"), sgXmlRes.raw, vi.fn());
    await sgXmlRes.done;
    expect(sgXmlRes.statusCode).toBe(200);
    const sgXml = sgXmlRes.body.toString("utf8");
    expect(sgXml).toContain('<rectangle id="hero-btn" focused="true" visible="true" translation="[100,200]" width="300" height="80" />');
    expect(sgXml).toContain('text="Start Preview &amp; Go"');

    const sgJsonRes = createMockRes();
    middleware(
      createMockReq("/query/scenegraph", { headers: { accept: "application/json" } }),
      sgJsonRes.raw,
      vi.fn()
    );
    await sgJsonRes.done;
    const sgJson = JSON.parse(sgJsonRes.body.toString("utf8"));
    expect(sgJson.tag).toBe("anchor");
    expect(sgJson.children[0].id).toBe("home-scene");
    expect(sgJson.children[0].children[0].focused).toBe(true);
    expect(sgJson.children[0].children[2].visible).toBe(false);

    // Screenshot without capture handler returns 501.
    const noShotRes = createMockRes();
    middleware(createMockReq("/query/screenshot"), noShotRes.raw, vi.fn());
    await noShotRes.done;
    expect(noShotRes.statusCode).toBe(501);

    tab.disconnect();
    expect(middleware.getConnectedClientCount()).toBe(0);

    // Reconnect with SVG fallback enabled -> GET /query/screenshot returns image/svg+xml.
    const svgTab = connectMockBrowserTab(middleware, {
      host,
      stage,
      svgScreenshotFallback: true,
    });
    const svgRes = createMockRes();
    middleware(createMockReq("/query/screenshot"), svgRes.raw, vi.fn());
    await svgRes.done;
    expect(svgRes.statusCode).toBe(200);
    expect(svgRes.headers["content-type"]).toContain("image/svg+xml");
    expect(svgRes.body.toString("utf8")).toContain("<svg ");
    expect(svgRes.body.toString("utf8")).toContain("Start Preview &amp; Go");
    svgTab.disconnect();

    // Reconnect with custom captureScreenshot handler -> POST /screenshot returns custom PNG bytes.
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const customTab = connectMockBrowserTab(middleware, {
      host,
      stage,
      captureScreenshot: () => ({ contentType: "image/png", data: fakePng }),
    });
    const pngRes = createMockRes();
    middleware(createMockReq("/screenshot", { method: "POST" }), pngRes.raw, vi.fn());
    await pngRes.done;
    expect(pngRes.statusCode).toBe(200);
    expect(pngRes.headers["content-type"]).toBe("image/png");
    expect(Array.from(pngRes.body)).toEqual([0x89, 0x50, 0x4e, 0x47]);
    customTab.disconnect();

    middleware.close();
  });

  it("registers ECP middleware via configureServer only when ecp option is enabled", () => {
    const useDisabled = vi.fn();
    const disabledPlugin = rsgWebPlugin();
    (
      disabledPlugin.configureServer as (s: {
        middlewares: { use: typeof useDisabled };
        httpServer?: EventEmitter;
      }) => void
    )({
      middlewares: { use: useDisabled },
    });
    expect(useDisabled).not.toHaveBeenCalled();

    const useEnabled = vi.fn();
    const httpServer = new EventEmitter();
    const enabledPlugin = rsgWebPlugin({ ecp: true });
    (
      enabledPlugin.configureServer as (s: {
        middlewares: { use: typeof useEnabled };
        httpServer?: EventEmitter;
      }) => void
    )({
      middlewares: { use: useEnabled },
      httpServer,
    });
    expect(useEnabled).toHaveBeenCalledTimes(1);
    httpServer.emit("close");
  });
});
