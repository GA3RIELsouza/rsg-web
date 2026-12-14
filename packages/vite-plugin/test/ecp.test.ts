import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import net from "node:net";
import { describe, expect, it, vi } from "vitest";

import {
  attachEcpBridge,
  createEcpMiddleware,
  DEFAULT_ECP_RELAY_PATH,
  formatFwBeaconsXml,
  formatRegistryXml,
  isLoopbackAddress,
  mapEcpKeyToRemoteKey,
  parsePreviewCliArgs,
  rsgWebPlugin,
  startDevConsoleTcpServer,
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

function createSampleHostAndStage(options: { withPlayingVideo?: boolean } = {}): {
  host: EcpHostLike;
  stage: EcpStageLike;
} {
  const stageEl = document.createElement("div");
  stageEl.style.backgroundColor = "#0f1117";
  const children: EcpHostLike["rootNode"]["children"] = [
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
      children: [
        {
          tag: "effect",
          isMetadata: true,
          props: { borderRadius: 12 },
          children: [],
        },
      ],
    },
    {
      tag: "label",
      props: {
        id: "hero-label",
        translation: [120, 220],
        width: 260,
        height: 40,
        text: "Start Preview & Go",
        color: "0xFFFFFFFF",
        visible: true,
      },
      focused: false,
      children: [
        {
          tag: "font",
          isMetadata: true,
          props: { size: 28 },
          children: [],
        },
      ],
    },
    {
      tag: "poster",
      props: {
        id: "hero-poster",
        translation: [420, 200],
        width: 120,
        height: 80,
        uri: "pkg:/images/logo.png",
      },
      runtimeFields: {
        loadStatus: "ready",
        bitmapWidth: 120,
        bitmapHeight: 80,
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
  ];

  if (options.withPlayingVideo) {
    children.push({
      tag: "video",
      props: {
        id: "main-player",
        width: 1920,
        height: 1080,
        control: "play",
      },
      runtimeFields: {
        state: "playing",
        position: 12.5,
        duration: 120,
      },
      focused: false,
      children: [],
    });
  }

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
          children,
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

  it("maps standard ECP key names and Lit_<char> keys case-insensitively", () => {
    expect(mapEcpKeyToRemoteKey("Up")).toBe("up");
    expect(mapEcpKeyToRemoteKey("down")).toBe("down");
    expect(mapEcpKeyToRemoteKey("Left")).toBe("left");
    expect(mapEcpKeyToRemoteKey("right")).toBe("right");
    expect(mapEcpKeyToRemoteKey("Select")).toBe("OK");
    expect(mapEcpKeyToRemoteKey("Back")).toBe("back");
    expect(mapEcpKeyToRemoteKey("Home")).toBe("home");
    expect(mapEcpKeyToRemoteKey("Info")).toBe("options");
    expect(mapEcpKeyToRemoteKey("Play")).toBe("play");
    expect(mapEcpKeyToRemoteKey("Rev")).toBe("rewind");
    expect(mapEcpKeyToRemoteKey("Fwd")).toBe("fastforward");
    expect(mapEcpKeyToRemoteKey("InstantReplay")).toBe("replay");
    expect(mapEcpKeyToRemoteKey("Backspace")).toBe("backspace");
    expect(mapEcpKeyToRemoteKey("Search")).toBe("search");
    expect(mapEcpKeyToRemoteKey("Enter")).toBe("enter");
    expect(mapEcpKeyToRemoteKey("Lit_a")).toBe("Lit_a");
    expect(mapEcpKeyToRemoteKey("Lit_%20")).toBe("Lit_ ");
    expect(mapEcpKeyToRemoteKey("Lit_-")).toBe("Lit_-");
    expect(mapEcpKeyToRemoteKey("Lit_")).toBeNull();
    expect(mapEcpKeyToRemoteKey("UnknownButton")).toBeNull();
  });

  it("matches strict ECP error semantics: 400 empty body on invalid keys, 404 empty body on unknown /query/* & wrong methods, 503 when disconnected", async () => {
    const middleware = createEcpMiddleware();

    for (const invalidKeyUrl of ["/keypress/NotARealKey", "/keypress/Lit_", "/keypress/"]) {
      const res = createMockRes();
      middleware(createMockReq(invalidKeyUrl, { method: "POST" }), res.raw, vi.fn());
      await res.done;
      expect(res.statusCode).toBe(400);
      expect(res.body.length).toBe(0);
      expect(res.headers["content-type"]).toBeUndefined();
    }

    // Unknown /query/* routes and strict-mode non-standard routes return 404 empty body without calling next().
    for (const [method, url] of [
      ["GET", "/query/nonexistent"],
      ["GET", "/query/scenegraph"],
      ["GET", "/query/screenshot"],
      ["GET", "/screenshot"],
      ["POST", "/screenshot"],
      ["POST", "/query/device-info"],
      ["GET", "/keypress/Right"],
      ["GET", "/keydown/Right"],
      ["GET", "/keyup/Right"],
      ["GET", "/launch/dev"],
      ["GET", "/input"],
    ] as const) {
      const res = createMockRes();
      const next = vi.fn();
      middleware(createMockReq(url, { method }), res.raw, next);
      await res.done;
      expect(res.statusCode).toBe(404);
      expect(res.body.length).toBe(0);
      expect(res.headers["content-type"]).toBeUndefined();
      expect(next).not.toHaveBeenCalled();
    }

    for (const [method, url] of [
      ["POST", "/keypress/Select"],
      ["POST", "/launch/dev?contentId=1"],
      ["POST", "/input?contentId=1"],
      ["GET", "/query/device-info"],
      ["GET", "/query/apps"],
      ["GET", "/query/active-app"],
      ["GET", "/query/app-ui"],
      ["GET", "/query/sgnodes/all"],
      ["GET", "/query/media-player"],
    ] as const) {
      const res = createMockRes();
      middleware(createMockReq(url, { method }), res.raw, vi.fn());
      await res.done;
      expect(res.statusCode).toBe(503);
    }

    middleware.close();
  });

  it("matches strict ECP wire format for queries, app-ui, sgnodes, media-player, input, launch, icons, and ignores Accept: application/json by default", async () => {
    const middleware = createEcpMiddleware();
    const { host, stage } = createSampleHostAndStage();
    const dispatchedKeys: Array<{ key: string; press: boolean }> = [];
    const launches: Array<{ appId: string; params: Record<string, string> }> = [];
    const inputs: Array<Record<string, string>> = [];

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
      onInput: (params) => {
        inputs.push(params);
      },
      getDeviceInfo: () => ({
        model: "RSG-WEB-FHD",
        modelType: "STB",
        videoMode: "1080p",
        graphicsPlatform: "opengl",
        currentLocale: "en_US",
        userCountryCode: "US",
        timezone: "UTC",
        channelClientId: "00000000-0000-4000-8000-000000000001",
        rida: "00000000-0000-4000-8000-000000000000",
        osVersion: { major: "16", minor: "0", revision: "0", build: "0000" },
      }),
      getAppInfo: () => ({
        id: "dev",
        title: "Sample Preview App",
        version: "1.2.3",
      }),
    });

    expect(middleware.getConnectedClientCount()).toBe(1);

    // Control actions return 200 empty body even when Accept: application/json is sent.
    const selectRes = createMockRes();
    middleware(
      createMockReq("/keypress/Select", {
        method: "POST",
        headers: { accept: "application/json" },
      }),
      selectRes.raw,
      vi.fn()
    );
    await selectRes.done;
    expect(selectRes.statusCode).toBe(200);
    expect(selectRes.body.length).toBe(0);
    expect(selectRes.headers["content-type"]).toBeUndefined();

    const downRes = createMockRes();
    middleware(createMockReq("/keydown/right", { method: "POST" }), downRes.raw, vi.fn());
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

    // POST /launch/dev relays params with 200 empty body; POST /launch/999999 returns 404 empty body.
    const launchRes = createMockRes();
    middleware(
      createMockReq("/launch/dev?contentId=ep-42&mediaType=episode", { method: "POST" }),
      launchRes.raw,
      vi.fn()
    );
    await launchRes.done;
    expect(launchRes.statusCode).toBe(200);
    expect(launchRes.body.length).toBe(0);
    expect(launches).toEqual([
      { appId: "dev", params: { contentId: "ep-42", mediaType: "episode" } },
    ]);

    const badLaunchRes = createMockRes();
    middleware(createMockReq("/launch/999999", { method: "POST" }), badLaunchRes.raw, vi.fn());
    await badLaunchRes.done;
    expect(badLaunchRes.statusCode).toBe(404);
    expect(badLaunchRes.body.length).toBe(0);

    // POST /input delivers params without relaunching.
    const inputRes = createMockRes();
    middleware(
      createMockReq("/input?contentId=ch-7&mediaType=live", { method: "POST" }),
      inputRes.raw,
      vi.fn()
    );
    await inputRes.done;
    expect(inputRes.statusCode).toBe(200);
    expect(inputRes.body.length).toBe(0);
    expect(inputs).toEqual([{ contentId: "ch-7", mediaType: "live" }]);

    // GET /query/device-info ignores Accept: application/json and returns full clean-room XML.
    const devXmlRes = createMockRes();
    middleware(
      createMockReq("/query/device-info", { headers: { accept: "application/json" } }),
      devXmlRes.raw,
      vi.fn()
    );
    await devXmlRes.done;
    expect(devXmlRes.statusCode).toBe(200);
    expect(devXmlRes.headers["content-type"]).toBe('text/xml; charset="utf-8"');
    expect(devXmlRes.headers["cache-control"]).toBe("no-cache");
    const devXml = devXmlRes.body.toString("utf8");
    expect(devXml.startsWith('<?xml version="1.0" encoding="UTF-8" ?>\n<device-info>\n')).toBe(true);
    expect(devXml).toContain("<vendor-name>rsg-web</vendor-name>");
    expect(devXml).toContain("<model-name>rsg-web-preview</model-name>");
    expect(devXml).toContain("<serial-number>RSGWEB000000</serial-number>");
    expect(devXml).toContain("<is-tv>false</is-tv>");
    expect(devXml).toContain("<is-stick>false</is-stick>");
    expect(devXml).toContain("<ui-resolution>1080p</ui-resolution>");
    expect(devXml).toContain("<power-mode>PowerOn</power-mode>");
    expect(devXml).toContain("<supports-ethernet>true</supports-ethernet>");
    expect(devXml).toContain("<developer-enabled>true</developer-enabled>");
    expect(devXml).toContain("<software-version>16.0.0</software-version>");
    expect(devXml).toContain("<software-build>0000</software-build>");
    expect(devXml).toContain("<language>en</language>");
    expect(devXml).toContain("<locale>en_US</locale>");
    expect(devXml).toContain("<country>US</country>");
    expect(devXml).toContain("<time-zone>UTC</time-zone>");
    expect(devXml).toContain("<keyed-developer-id />");

    // Explicit ?format=json still returns JSON for local dev tooling.
    const devJsonRes = createMockRes();
    middleware(createMockReq("/query/device-info?format=json"), devJsonRes.raw, vi.fn());
    await devJsonRes.done;
    expect(devJsonRes.statusCode).toBe(200);
    expect(devJsonRes.headers["content-type"]).toContain("application/json");
    const devJson = JSON.parse(devJsonRes.body.toString("utf8"));
    expect(devJson.modelName).toBe("rsg-web-preview");
    expect(devJson.uiResolution).toBe("1080p");

    // GET /query/apps and GET /query/active-app (with ui-location="dev").
    const appsRes = createMockRes();
    middleware(createMockReq("/query/apps"), appsRes.raw, vi.fn());
    await appsRes.done;
    expect(appsRes.statusCode).toBe(200);
    expect(appsRes.headers["content-type"]).toBe('text/xml; charset="utf-8"');
    expect(appsRes.body.toString("utf8")).toContain(
      '<app id="dev" type="appl" version="1.2.3">Sample Preview App</app>'
    );

    const activeAppRes = createMockRes();
    middleware(createMockReq("/query/active-app"), activeAppRes.raw, vi.fn());
    await activeAppRes.done;
    expect(activeAppRes.statusCode).toBe(200);
    expect(activeAppRes.headers["content-type"]).toBe('text/xml; charset="utf-8"');
    expect(activeAppRes.body.toString("utf8")).toContain(
      '<app id="dev" type="appl" version="1.2.3" ui-location="dev">Sample Preview App</app>'
    );

    // GET /query/icon/dev returns valid PNG bytes; unknown app returns 404 empty body.
    const iconRes = createMockRes();
    middleware(createMockReq("/query/icon/dev"), iconRes.raw, vi.fn());
    await iconRes.done;
    expect(iconRes.statusCode).toBe(200);
    expect(iconRes.headers["content-type"]).toBe("image/png");
    expect(Array.from(iconRes.body.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const badIconRes = createMockRes();
    middleware(createMockReq("/query/icon/999999"), badIconRes.raw, vi.fn());
    await badIconRes.done;
    expect(badIconRes.statusCode).toBe(404);
    expect(badIconRes.body.length).toBe(0);

    // GET /query/app-ui serializes PascalCase SceneGraph tags, brace bounds/translation, color, uri, loadStatus, and omits metadata nodes.
    const appUiRes = createMockRes();
    middleware(createMockReq("/query/app-ui"), appUiRes.raw, vi.fn());
    await appUiRes.done;
    expect(appUiRes.statusCode).toBe(200);
    expect(appUiRes.headers["content-type"]).toBe('text/xml; charset="utf-8"');
    const appUiXml = appUiRes.body.toString("utf8");
    expect(appUiXml).toContain("<app-ui>");
    expect(appUiXml).toContain("<status>OK</status>");
    expect(appUiXml).toContain('<plugin id="dev" name="Sample Preview App" />');
    expect(appUiXml).toContain('<screen type="SGScreen" focused="true">');
    expect(appUiXml).toContain(
      '<Scene children="1" extends="Scene" focused="true" focusable="true" rcid="0" bounds="{0, 0, 1920, 1080}">'
    );
    expect(appUiXml).toContain(
      '<Rectangle name="hero-btn" focused="true" focusable="true" rcid="0" translation="{100, 200}" bounds="{100, 200, 300, 80}" color="#2563ebff" index="0" />'
    );
    expect(appUiXml).toContain('text="Start Preview &amp; Go"');
    expect(appUiXml).toContain('uri="pkg:/images/logo.png" loadStatus="3"');
    expect(appUiXml).toContain('<RenderableNode name="hidden-panel" rcid="0" visible="false" index="0" />');
    expect(appUiXml).not.toContain("<Effect ");
    expect(appUiXml).not.toContain("<Font ");

    // GET /query/sgnodes/all includes metadata nodes and _sn/_psn attributes.
    const sgAllRes = createMockRes();
    middleware(createMockReq("/query/sgnodes/all"), sgAllRes.raw, vi.fn());
    await sgAllRes.done;
    expect(sgAllRes.statusCode).toBe(200);
    const sgAllXml = sgAllRes.body.toString("utf8");
    expect(sgAllXml).toContain("<All_Nodes node-count=");
    expect(sgAllXml).toContain("<Default focused=\"false\"");
    expect(sgAllXml).toContain("<Effect ");
    expect(sgAllXml).toContain("<Font ");
    expect(sgAllXml).toContain('_sn="1"');
    expect(sgAllXml).toContain('_psn="1"');

    // GET /query/sgnodes/roots
    const sgRootsRes = createMockRes();
    middleware(createMockReq("/query/sgnodes/roots"), sgRootsRes.raw, vi.fn());
    await sgRootsRes.done;
    expect(sgRootsRes.statusCode).toBe(200);
    expect(sgRootsRes.body.toString("utf8")).toContain('<Root_Nodes node-count="2">');

    // GET /query/sgnodes/nodes (missing node-id -> 202 FAILED; existing node-id -> 200 match)
    const sgNodesMissingRes = createMockRes();
    middleware(createMockReq("/query/sgnodes/nodes"), sgNodesMissingRes.raw, vi.fn());
    await sgNodesMissingRes.done;
    expect(sgNodesMissingRes.statusCode).toBe(202);
    expect(sgNodesMissingRes.body.toString("utf8")).toContain("<error>node-id required</error>");

    const sgNodesFoundRes = createMockRes();
    middleware(createMockReq("/query/sgnodes/nodes?node-id=hero-btn"), sgNodesFoundRes.raw, vi.fn());
    await sgNodesFoundRes.done;
    expect(sgNodesFoundRes.statusCode).toBe(200);
    const sgNodesFoundXml = sgNodesFoundRes.body.toString("utf8");
    expect(sgNodesFoundXml).toContain('<Nodes_Nodes node-id="hero-btn" node-count="2">');
    expect(sgNodesFoundXml).toContain('name="hero-btn"');

    // GET /query/media-player (idle)
    const mediaIdleRes = createMockRes();
    middleware(createMockReq("/query/media-player"), mediaIdleRes.raw, vi.fn());
    await mediaIdleRes.done;
    expect(mediaIdleRes.statusCode).toBe(200);
    expect(mediaIdleRes.body.toString("utf8")).toContain('<player state="close" error="false">');

    // Telemetry endpoints match exact XML schemas.
    const chanperfRes = createMockRes();
    middleware(createMockReq("/query/chanperf"), chanperfRes.raw, vi.fn());
    await chanperfRes.done;
    expect(chanperfRes.statusCode).toBe(200);
    expect(chanperfRes.body.toString("utf8")).toContain("<chanperf>");
    expect(chanperfRes.body.toString("utf8")).toContain("<id>dev</id>");

    const bitmapsRes = createMockRes();
    middleware(createMockReq("/query/r2d2-bitmaps"), bitmapsRes.raw, vi.fn());
    await bitmapsRes.done;
    expect(bitmapsRes.statusCode).toBe(200);
    const bitmapsXml = bitmapsRes.body.toString("utf8");
    expect(bitmapsXml).toContain("<r2d2-bitmaps>");
    expect(bitmapsXml).toContain("<name>pkg:/images/logo.png</name>");
    expect(bitmapsXml).toContain("<width>120</width>");

    const tvChRes = createMockRes();
    middleware(createMockReq("/query/tv-channels"), tvChRes.raw, vi.fn());
    await tvChRes.done;
    expect(tvChRes.statusCode).toBe(200);
    expect(tvChRes.body.toString("utf8")).toBe('<?xml version="1.0" encoding="UTF-8" ?>\n<tv-channels />\n');

    const tvActRes = createMockRes();
    middleware(createMockReq("/query/tv-active-channel"), tvActRes.raw, vi.fn());
    await tvActRes.done;
    expect(tvActRes.statusCode).toBe(200);
    expect(tvActRes.body.toString("utf8")).toBe(
      '<?xml version="1.0" encoding="UTF-8" ?>\n<tv-channel>\n\t<channel />\n</tv-channel>\n'
    );

    const beaconsRes = createMockRes();
    middleware(createMockReq("/query/fwbeacons"), beaconsRes.raw, vi.fn());
    await beaconsRes.done;
    expect(beaconsRes.statusCode).toBe(200);
    expect(beaconsRes.body.toString("utf8")).toContain("<tracking-enabled>false</tracking-enabled>");

    const fpsRes = createMockRes();
    middleware(createMockReq("/query/graphics-frame-rate"), fpsRes.raw, vi.fn());
    await fpsRes.done;
    expect(fpsRes.statusCode).toBe(200);
    expect(fpsRes.body.toString("utf8")).toContain("<fps>60.000000</fps>");

    const regRes = createMockRes();
    middleware(createMockReq("/query/registry/dev"), regRes.raw, vi.fn());
    await regRes.done;
    expect(regRes.statusCode).toBe(202);
    expect(regRes.body.toString("utf8")).toContain("<error>Device not keyed</error>");

    const badRegRes = createMockRes();
    middleware(createMockReq("/query/registry/999999"), badRegRes.raw, vi.fn());
    await badRegRes.done;
    expect(badRegRes.statusCode).toBe(404);
    expect(badRegRes.body.length).toBe(0);

    tab.disconnect();
    expect(middleware.getConnectedClientCount()).toBe(0);

    // Reconnect with active <video> node -> GET /query/media-player reports live playback state.
    const videoScene = createSampleHostAndStage({ withPlayingVideo: true });
    const videoTab = connectMockBrowserTab(middleware, {
      host: videoScene.host,
      stage: videoScene.stage,
    });
    const mediaPlayRes = createMockRes();
    middleware(createMockReq("/query/media-player"), mediaPlayRes.raw, vi.fn());
    await mediaPlayRes.done;
    const mediaPlayXml = mediaPlayRes.body.toString("utf8");
    expect(mediaPlayXml).toContain('<player state="play" error="false">');
    expect(mediaPlayXml).toContain("<position>12500 ms</position>");
    expect(mediaPlayXml).toContain("<duration>120000 ms</duration>");
    videoTab.disconnect();

    middleware.close();
  });

  it("supports hardware-compatible /plugin_inspect + /pkgs/dev.jpg screenshots, /__rsg_ecp/screenshot, and opt-in devExtensions", async () => {
    const { host, stage } = createSampleHostAndStage();
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

    // 1. Default strict mode still supports /plugin_inspect -> /pkgs/dev.jpg and /__rsg_ecp/screenshot.
    const strictMiddleware = createEcpMiddleware();
    const strictTab = connectMockBrowserTab(strictMiddleware, {
      host,
      stage,
      captureScreenshot: (format) =>
        format === "jpeg"
          ? { contentType: "image/jpeg", data: fakeJpeg }
          : { contentType: "image/png", data: fakePng },
    });

    const inspectRes = createMockRes();
    strictMiddleware(
      createMockReq("/plugin_inspect", { method: "POST", body: "mysubmit=Screenshot" }),
      inspectRes.raw,
      vi.fn()
    );
    await inspectRes.done;
    expect(inspectRes.statusCode).toBe(200);
    expect(inspectRes.body.toString("utf8")).toContain('src="pkgs/dev.jpg"');

    const jpgRes = createMockRes();
    strictMiddleware(createMockReq("/pkgs/dev.jpg"), jpgRes.raw, vi.fn());
    await jpgRes.done;
    expect(jpgRes.statusCode).toBe(200);
    expect(jpgRes.headers["content-type"]).toBe("image/jpeg");
    expect(Array.from(jpgRes.body)).toEqual([0xff, 0xd8, 0xff, 0xe0]);

    const relayShotRes = createMockRes();
    strictMiddleware(
      createMockReq(`${DEFAULT_ECP_RELAY_PATH}/screenshot?format=png`),
      relayShotRes.raw,
      vi.fn()
    );
    await relayShotRes.done;
    expect(relayShotRes.statusCode).toBe(200);
    expect(relayShotRes.headers["content-type"]).toBe("image/png");
    expect(Array.from(relayShotRes.body)).toEqual([0x89, 0x50, 0x4e, 0x47]);

    strictTab.disconnect();
    strictMiddleware.close();

    // 2. Opt-in devExtensions enables /query/scenegraph, /query/screenshot, POST /screenshot, and Accept: application/json.
    const devMiddleware = createEcpMiddleware({ devExtensions: true });
    const devTab = connectMockBrowserTab(devMiddleware, {
      host,
      stage,
      svgScreenshotFallback: true,
    });

    const sgXmlRes = createMockRes();
    devMiddleware(createMockReq("/query/scenegraph"), sgXmlRes.raw, vi.fn());
    await sgXmlRes.done;
    expect(sgXmlRes.statusCode).toBe(200);
    expect(sgXmlRes.headers["content-type"]).toBe('text/xml; charset="utf-8"');
    expect(sgXmlRes.body.toString("utf8")).toContain(
      '<rectangle id="hero-btn" focused="true" visible="true" translation="[100,200]" width="300" height="80">'
    );

    const sgJsonRes = createMockRes();
    devMiddleware(
      createMockReq("/query/scenegraph", { headers: { accept: "application/json" } }),
      sgJsonRes.raw,
      vi.fn()
    );
    await sgJsonRes.done;
    expect(sgJsonRes.headers["content-type"]).toContain("application/json");
    const sgJson = JSON.parse(sgJsonRes.body.toString("utf8"));
    expect(sgJson.tag).toBe("anchor");
    expect(sgJson.children[0].id).toBe("home-scene");

    const svgRes = createMockRes();
    devMiddleware(createMockReq("/query/screenshot"), svgRes.raw, vi.fn());
    await svgRes.done;
    expect(svgRes.statusCode).toBe(200);
    expect(svgRes.headers["content-type"]).toContain("image/svg+xml");
    expect(svgRes.body.toString("utf8")).toContain("Start Preview &amp; Go");

    devTab.disconnect();
    devMiddleware.close();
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

  it("supports POST /fwbeacons/track, /fwbeacons/untrack, and live GET /query/fwbeacons XML & JSON", async () => {
    const middleware = createEcpMiddleware({ devExtensions: true });
    const { host, stage } = createSampleHostAndStage();
    const recordedBeacons = [
      { name: "AppLaunchComplete", timestamp: 1700000001000 },
      { name: "AppDialogInitiate", timestamp: 1700000002000 },
    ];
    const tab = connectMockBrowserTab(middleware, {
      host,
      stage,
      getSignalBeacons: () => recordedBeacons,
    });

    // Untracked by default.
    const initialRes = createMockRes();
    middleware(createMockReq("/query/fwbeacons"), initialRes.raw, vi.fn());
    await initialRes.done;
    expect(initialRes.statusCode).toBe(200);
    expect(initialRes.body.toString("utf8")).toContain("<tracking-enabled>false</tracking-enabled>");

    // Enable tracking via POST /fwbeacons/track.
    const trackRes = createMockRes();
    middleware(createMockReq("/fwbeacons/track", { method: "POST" }), trackRes.raw, vi.fn());
    await trackRes.done;
    expect(trackRes.statusCode).toBe(200);
    expect(trackRes.body.toString("utf8")).toContain("<tracking-enabled>true</tracking-enabled>");
    expect(trackRes.body.toString("utf8")).toContain("<status>OK</status>");

    // GET /query/fwbeacons now returns live recorded beacons in hardware XML format.
    const trackedXmlRes = createMockRes();
    middleware(createMockReq("/query/fwbeacons"), trackedXmlRes.raw, vi.fn());
    await trackedXmlRes.done;
    const xml = trackedXmlRes.body.toString("utf8");
    expect(trackedXmlRes.statusCode).toBe(200);
    expect(xml).toContain("<tracking-enabled>true</tracking-enabled>");
    expect(xml).toContain("<plugin-id>dev</plugin-id>");
    expect(xml).toContain("<count>2</count>");
    expect(xml).toContain("\t<app-launch-complete>\n\t\t<timestamp>1700000001000</timestamp>\n\t</app-launch-complete>");
    expect(xml).toContain("\t<app-dialog-initiate>\n\t\t<timestamp>1700000002000</timestamp>\n\t</app-dialog-initiate>");

    // JSON query format exposes structured beacons array.
    const trackedJsonRes = createMockRes();
    middleware(createMockReq("/query/fwbeacons?format=json"), trackedJsonRes.raw, vi.fn());
    await trackedJsonRes.done;
    const json = JSON.parse(trackedJsonRes.body.toString("utf8"));
    expect(json.trackingEnabled).toBe(true);
    expect(json.count).toBe(2);
    expect(json.beacons.map((b: { name: string }) => b.name)).toEqual([
      "AppLaunchComplete",
      "AppDialogInitiate",
    ]);

    // Disable tracking via POST /fwbeacons/untrack.
    const untrackRes = createMockRes();
    middleware(createMockReq("/fwbeacons/untrack", { method: "POST" }), untrackRes.raw, vi.fn());
    await untrackRes.done;
    expect(untrackRes.statusCode).toBe(200);
    expect(untrackRes.body.toString("utf8")).toContain("<tracking-enabled>false</tracking-enabled>");

    const afterUntrackRes = createMockRes();
    middleware(createMockReq("/query/fwbeacons"), afterUntrackRes.raw, vi.fn());
    await afterUntrackRes.done;
    expect(afterUntrackRes.body.toString("utf8")).toContain(
      "<tracking-enabled>false</tracking-enabled>"
    );

    tab.disconnect();
    middleware.close();
  });

  it("supports opt-in live GET /query/registry/dev XML & JSON backed by shim registry", async () => {
    const middleware = createEcpMiddleware({ liveRegistry: true });
    const { host, stage } = createSampleHostAndStage();

    const tab = connectMockBrowserTab(middleware, {
      host,
      stage,
      getRegistrySnapshot: () => ({
        status: "OK",
        devId: "rsg-web-dev",
        plugins: ["dev"],
        spaceAvailable: 16384,
        sections: [
          {
            name: "Auth",
            items: [
              { key: "token", value: "tok-123" },
              { key: "user", value: "alice&bob" },
            ],
          },
          {
            name: "EmptySec",
            items: [],
          },
        ],
      }),
    });

    const xmlRes = createMockRes();
    middleware(createMockReq("/query/registry/dev"), xmlRes.raw, vi.fn());
    await xmlRes.done;
    expect(xmlRes.statusCode).toBe(200);
    expect(xmlRes.headers["content-type"]).toBe('text/xml; charset="utf-8"');
    expect(xmlRes.headers["cache-control"]).toBe("no-cache");
    const xml = xmlRes.body.toString("utf8");
    expect(xml).toContain("<plugin-registry>");
    expect(xml).toContain("\t<status>OK</status>");
    expect(xml).toContain("\t<dev-id>rsg-web-dev</dev-id>");
    expect(xml).toContain("\t<plugins>dev</plugins>");
    expect(xml).toContain("\t<space-available>16384</space-available>");
    expect(xml).toContain("\t\t\t<name>Auth</name>");
    expect(xml).toContain("\t\t\t\t\t<key>token</key>");
    expect(xml).toContain("\t\t\t\t\t<value>tok-123</value>");
    expect(xml).toContain("\t\t\t\t\t<value>alice&amp;bob</value>");
    expect(xml).toContain("\t\t\t<items />");

    const jsonRes = createMockRes();
    middleware(createMockReq("/query/registry/dev?format=json"), jsonRes.raw, vi.fn());
    await jsonRes.done;
    expect(jsonRes.statusCode).toBe(200);
    const json = JSON.parse(jsonRes.body.toString("utf8"));
    expect(json.status).toBe("OK");
    expect(json.sections).toHaveLength(2);

    // Direct helper check for empty sections & empty plugin-title on fwbeacons.
    expect(
      formatRegistryXml({
        status: "OK",
        devId: "dev-key",
        plugins: ["dev"],
        spaceAvailable: 1024,
        sections: [],
      })
    ).toContain("\t<sections />");
    expect(
      formatFwBeaconsXml(true, 1234, {
        app: { id: "dev", type: "appl", version: "1.0.0", title: "", uiLocation: "dev" },
        beacons: [],
        timestamp: 1234,
      })
    ).toContain("\t<plugin-title />");

    tab.disconnect();
    middleware.close();
  });

  it("streams structured dev-console logs over HTTP JSON, text, SSE, and localhost TCP (:8085)", async () => {
    const middleware = createEcpMiddleware();

    // Ingest via HTTP POST /__rsg_ecp/console
    const postRes = createMockRes();
    middleware(
      createMockReq(`${DEFAULT_ECP_RELAY_PATH}/console`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify([
          { level: "info", source: "App", message: "Booted", timestamp: 1700000001000 },
          { level: "warn", source: "Net", message: "Slow API", timestamp: 1700000002000 },
        ]),
      }),
      postRes.raw,
      vi.fn()
    );
    await postRes.done;
    expect(postRes.statusCode).toBe(204);

    // JSON query with level filter
    const jsonRes = createMockRes();
    middleware(createMockReq(`${DEFAULT_ECP_RELAY_PATH}/console?level=warn`), jsonRes.raw, vi.fn());
    await jsonRes.done;
    expect(jsonRes.statusCode).toBe(200);
    const json = JSON.parse(jsonRes.body.toString("utf8"));
    expect(json.total).toBe(1);
    expect(json.logs[0].message).toBe("Slow API");

    // Text format matches :8085 line conventions
    const txtRes = createMockRes();
    middleware(createMockReq(`${DEFAULT_ECP_RELAY_PATH}/console?format=text`), txtRes.raw, vi.fn());
    await txtRes.done;
    expect(txtRes.statusCode).toBe(200);
    expect(txtRes.headers["content-type"]).toContain("text/plain");
    expect(txtRes.body.toString("utf8")).toContain("[INFO] [App] [1] Booted");
    expect(txtRes.body.toString("utf8")).toContain("[WARN] [Net] [1] Slow API");

    // Live SSE streaming receives replay + live pushed entry
    const sseChunks: string[] = [];
    const sseReq = createMockReq(`${DEFAULT_ECP_RELAY_PATH}/console?stream=1&since=1`);
    const sseEmitter = new EventEmitter();
    const sseRes = Object.assign(sseEmitter, {
      statusCode: 200,
      setHeader: () => sseRes,
      write: (chunk: string | Buffer) => {
        sseChunks.push(typeof chunk === "string" ? chunk : chunk.toString("utf8"));
        return true;
      },
      end: () => sseRes,
    }) as unknown as ServerResponse;
    middleware(sseReq, sseRes, vi.fn());
    middleware.emitConsoleLog({ level: "error", source: "Player", message: "Stream stalled" });
    const sseJoined = sseChunks.join("");
    expect(sseJoined).toContain("event: ready");
    expect(sseJoined).toContain('"message":"Slow API"');
    expect(sseJoined).toContain('"message":"Stream stalled"');
    expect(sseJoined).not.toContain('"message":"Booted"');
    sseReq.emit("close");

    // Localhost TCP dev-console server (ephemeral port) replays + streams live lines
    const tcpServer = await startDevConsoleTcpServer(middleware, 0);
    try {
      const received = await new Promise<string>((resolve, reject) => {
        let buf = "";
        const socket = net.createConnection({ host: "127.0.0.1", port: tcpServer.port }, () => {
          middleware.emitConsoleLog({ level: "console", source: "console", message: "tcp-live" });
        });
        socket.on("data", (chunk) => {
          buf += chunk.toString("utf8");
          if (buf.includes("[TS]: tcp-live")) {
            socket.destroy();
            resolve(buf);
          }
        });
        socket.on("error", reject);
      });
      expect(received).toContain("[INFO] [App] [1] Booted");
      expect(received).toContain("[TS]: tcp-live");
    } finally {
      await tcpServer.close();
    }

    // DELETE clears console buffer
    const delRes = createMockRes();
    middleware(createMockReq(`${DEFAULT_ECP_RELAY_PATH}/console`, { method: "DELETE" }), delRes.raw, vi.fn());
    await delRes.done;
    expect(delRes.statusCode).toBe(204);
    expect(middleware.getConsoleLogs()).toHaveLength(0);

    middleware.close();
  });

  it("supports opt-in local mock package-reload hooks (/plugin_install & /__rsg_ecp/reload) and Phase 20 CLI flags", async () => {
    const reloadEvents: Array<{ bytesReceived: number; clearRegistry: boolean; action: string }> = [];
    const browserReloads: Array<{ reason?: string; clearRegistry?: boolean }> = [];

    const middleware = createEcpMiddleware({
      pluginInstall: true,
      onPackageReload: (info) => {
        reloadEvents.push(info);
      },
    });
    const { host, stage } = createSampleHostAndStage();
    const tab = connectMockBrowserTab(middleware, {
      host,
      stage,
      onReload: (info) => {
        browserReloads.push(info);
      },
    });

    const installPost = createMockRes();
    middleware(
      createMockReq("/plugin_install", {
        method: "POST",
        body: "mysubmit=Install&archive=fakezipbytes",
      }),
      installPost.raw,
      vi.fn()
    );
    await installPost.done;
    expect(installPost.statusCode).toBe(200);
    expect(installPost.body.toString("utf8")).toContain("Application Received: 37 bytes stored.");
    expect(installPost.body.toString("utf8")).toContain("Install Success.");
    expect(reloadEvents).toEqual([
      { bytesReceived: 37, clearRegistry: false, action: "Install" },
    ]);
    expect(browserReloads).toEqual([
      { reason: "plugin_install:Install", clearRegistry: false },
    ]);

    const relayReload = createMockRes();
    middleware(
      createMockReq(`${DEFAULT_ECP_RELAY_PATH}/reload`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clearRegistry: true, reason: "e2e-reset" }),
      }),
      relayReload.raw,
      vi.fn()
    );
    await relayReload.done;
    expect(relayReload.statusCode).toBe(200);
    const parsedReload = JSON.parse(relayReload.body.toString("utf8"));
    expect(parsedReload.reloaded).toBe(true);
    expect(parsedReload.clearRegistry).toBe(true);
    expect(browserReloads[1]).toEqual({ reason: "e2e-reset", clearRegistry: true });

    // CLI flag parsing for Phase 20 flags
    const cli = parsePreviewCliArgs([
      "preview",
      "--strict-fetch",
      "--ecp-live-registry",
      "--ecp-plugin-install",
      "--ecp-console-port",
      "8085",
    ]);
    expect(cli.strictFetch).toBe(true);
    expect(cli.ecp).toBe(true);
    expect(cli.ecpLiveRegistry).toBe(true);
    expect(cli.ecpPluginInstall).toBe(true);
    expect(cli.ecpConsolePort).toBe(8085);

    tab.disconnect();
    middleware.close();
  });
});
