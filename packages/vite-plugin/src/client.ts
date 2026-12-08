export const DEFAULT_CORS_PROXY_PATH = "/__rsg_proxy";
export const DEFAULT_ECP_RELAY_PATH = "/__rsg_ecp";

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

// ─── Localhost ECP Browser Relay ────────────────────────────────────────────

export interface EcpHostNodeLike {
  tag: string;
  isMetadata?: boolean;
  props: Record<string, unknown>;
  children: EcpHostNodeLike[];
  focused?: boolean;
  layoutTranslation?: [number, number] | null;
  layoutBounds?: { x: number; y: number; width: number; height: number };
  measuredTextBounds?: { width: number; height: number };
}

export interface EcpHostLike {
  rootNode: EcpHostNodeLike;
}

export interface EcpStageElementLike {
  style?: { backgroundColor?: string };
}

export interface EcpStageLike {
  stage: EcpStageElementLike;
  width: number;
  height: number;
}

export interface EcpEventSourceLike {
  addEventListener: (type: string, listener: (event: unknown) => void) => void;
  close: () => void;
}

export type EcpEventSourceConstructor = new (url: string) => EcpEventSourceLike;

export interface EcpFocusBridgeLike {
  dispatchKey: (key: string, press: boolean) => boolean;
}

export interface EcpSerializedNode {
  tag: string;
  id?: string;
  focused: boolean;
  visible: boolean;
  translation?: [number, number];
  width?: number;
  height?: number;
  text?: string;
  children: EcpSerializedNode[];
}

export interface EcpDeviceInfoSnapshot {
  udn: string;
  serialNumber: string;
  deviceId: string;
  vendorName: string;
  modelName: string;
  modelNumber: string;
  modelRegion: string;
  friendlyDeviceName: string;
  friendlyModelName: string;
  userDeviceName: string;
  softwareVersion: string;
  softwareBuild: string;
  uiResolution: string;
  videoMode: string;
  displayWidth: number;
  displayHeight: number;
  graphicsPlatform: string;
  locale: string;
  country: string;
  timezone: string;
  developerEnabled: boolean;
}

export interface EcpActiveAppSnapshot {
  id: string;
  type: string;
  version: string;
  title: string;
}

export interface EcpScreenshotResult {
  contentType: string;
  data: Uint8Array | string;
}

export type EcpRelayCommand =
  | { requestId: string; type: "keypress" | "keydown" | "keyup"; ecpKey: string; key: string }
  | { requestId: string; type: "launch"; appId: string; params: Record<string, string> }
  | { requestId: string; type: "query-device-info" }
  | { requestId: string; type: "query-active-app" }
  | { requestId: string; type: "query-scenegraph" }
  | { requestId: string; type: "screenshot" };

export interface EcpRelayReply {
  requestId: string;
  ok: boolean;
  status: number;
  contentType?: string;
  body?: unknown;
  bodyBase64?: string;
  error?: string;
}

export interface EcpBridgeOptions {
  host: EcpHostLike;
  stage: EcpStageLike;
  focusBridge?: EcpFocusBridgeLike;
  onLaunch?: (params: Record<string, string>, appId: string) => void | Promise<void>;
  captureScreenshot?: () =>
    | Promise<EcpScreenshotResult | null | undefined>
    | EcpScreenshotResult
    | null
    | undefined;
  /** Enable clean-room SVG stage serialization when `captureScreenshot` is not provided. */
  svgScreenshotFallback?: boolean;
  /** Dev-server relay path prefix (default: "/__rsg_ecp"). */
  relayPath?: string;
  getDeviceInfo?: () => Record<string, unknown> | null;
  getAppInfo?: () => Record<string, unknown> | null;
  EventSource?: EcpEventSourceConstructor;
  fetch?: typeof globalThis.fetch;
}

export interface EcpBridgeHandle {
  isConnected: () => boolean;
  handleCommand: (command: EcpRelayCommand) => Promise<EcpRelayReply>;
  disconnect: () => void;
}

const ECP_KEY_MAP: Record<string, string> = {
  up: "up",
  down: "down",
  left: "left",
  right: "right",
  select: "OK",
  back: "back",
  home: "home",
  info: "options",
  play: "play",
  rev: "rewind",
  fwd: "fastforward",
  instantreplay: "replay",
  backspace: "backspace",
  search: "search",
  enter: "enter",
  pause: "pause",
  stop: "stop",
  channelup: "channelup",
  channeldown: "channeldown",
  exit: "exit",
};

export function mapEcpKeyToRemoteKey(rawKey: string): string | null {
  if (!rawKey) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawKey);
  } catch {
    return null;
  }
  if (!decoded) {
    return null;
  }
  if (decoded.startsWith("Lit_") && decoded.length > 4) {
    return decoded;
  }
  const mapped = ECP_KEY_MAP[decoded.toLowerCase()];
  return mapped ?? null;
}

export function normalizeRelayPath(relayPath = DEFAULT_ECP_RELAY_PATH): string {
  const trimmed = relayPath.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return DEFAULT_ECP_RELAY_PATH;
  }
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function asTuple2(value: unknown): [number, number] | undefined {
  if (
    Array.isArray(value) &&
    value.length >= 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  ) {
    return [value[0], value[1]];
  }
  return undefined;
}

export function serializeHostTree(node: EcpHostNodeLike): EcpSerializedNode {
  const translation = node.layoutTranslation ?? asTuple2(node.props.translation);
  const explicitW = typeof node.props.width === "number" ? node.props.width : undefined;
  const explicitH = typeof node.props.height === "number" ? node.props.height : undefined;
  const width =
    explicitW && explicitW > 0
      ? explicitW
      : node.layoutBounds?.width ?? node.measuredTextBounds?.width ?? explicitW;
  const height =
    explicitH && explicitH > 0
      ? explicitH
      : node.layoutBounds?.height ?? node.measuredTextBounds?.height ?? explicitH;

  const out: EcpSerializedNode = {
    tag: node.tag,
    focused: Boolean(node.focused),
    visible: node.props.visible !== false,
    children: node.children.map(serializeHostTree),
  };

  if (typeof node.props.id === "string" && node.props.id.length > 0) {
    out.id = node.props.id;
  }
  if (translation) {
    out.translation = [translation[0], translation[1]];
  }
  if (typeof width === "number") {
    out.width = Math.round(width * 100) / 100;
  }
  if (typeof height === "number") {
    out.height = Math.round(height * 100) / 100;
  }
  if (typeof node.props.text === "string" && node.props.text.length > 0) {
    out.text = node.props.text;
  }

  return out;
}

function escapeSvgAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function parseHexColorForSvg(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const match = value.trim().match(/^(?:0x|#)?([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/);
  if (!match) {
    return null;
  }
  const rgb = match[1];
  const alphaHex = match[2];
  if (!alphaHex || alphaHex.toLowerCase() === "ff") {
    return `#${rgb}`;
  }
  const alpha = parseInt(alphaHex, 16) / 255;
  const r = parseInt(rgb.slice(0, 2), 16);
  const g = parseInt(rgb.slice(2, 4), 16);
  const b = parseInt(rgb.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 1000) / 1000})`;
}

export function createSvgStageScreenshot(
  host: EcpHostLike,
  stage: EcpStageLike
): EcpScreenshotResult {
  const width = stage.width || 1920;
  const height = stage.height || 1080;
  const bg = stage.stage.style?.backgroundColor || "#000000";
  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${escapeSvgAttr(bg)}" />`,
  ];

  const renderNode = (node: EcpHostNodeLike, offsetX: number, offsetY: number) => {
    if (node.isMetadata || node.props.visible === false) {
      return;
    }
    const t = node.layoutTranslation ?? asTuple2(node.props.translation) ?? [0, 0];
    const x = node.tag === "anchor" ? offsetX : offsetX + t[0];
    const y = node.tag === "anchor" ? offsetY : offsetY + t[1];
    const w =
      typeof node.props.width === "number" && node.props.width > 0
        ? node.props.width
        : node.measuredTextBounds?.width ?? 0;
    const h =
      typeof node.props.height === "number" && node.props.height > 0
        ? node.props.height
        : node.measuredTextBounds?.height ?? 0;
    const opacity = typeof node.props.opacity === "number" ? node.props.opacity : 1;
    const opacityAttr = opacity < 1 ? ` opacity="${opacity}"` : "";

    if (node.tag === "rectangle" && w > 0 && h > 0) {
      const fill = parseHexColorForSvg(node.props.color) ?? "#ffffff";
      parts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeSvgAttr(fill)}"${opacityAttr} />`
      );
    } else if (
      (node.tag === "label" ||
        node.tag === "simpleLabel" ||
        node.tag === "multiStyleLabel" ||
        node.tag === "scrollingLabel") &&
      typeof node.props.text === "string" &&
      node.props.text.length > 0
    ) {
      const fill = parseHexColorForSvg(node.props.color) ?? "#ffffff";
      const fontSize =
        typeof node.props.fontSize === "number" && node.props.fontSize > 0
          ? node.props.fontSize
          : 28;
      parts.push(
        `<text x="${x}" y="${y + fontSize}" fill="${escapeSvgAttr(fill)}" font-size="${fontSize}" font-family="sans-serif"${opacityAttr}>${escapeSvgAttr(node.props.text)}</text>`
      );
    }

    for (const child of node.children) {
      renderNode(child, x, y);
    }
  };

  renderNode(host.rootNode, 0, 0);
  parts.push("</svg>");

  return {
    contentType: "image/svg+xml; charset=utf-8",
    data: parts.join("\n"),
  };
}

function encodeBase64(input: Uint8Array | string): string {
  const bytes =
    typeof input === "string" ? new TextEncoder().encode(input) : input;
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function readRuntimeSingleton(name: string): Record<string, unknown> | null {
  try {
    const rokuGlobal = (
      globalThis as unknown as {
        roku?: { getRuntimeSingletonSync?: (key: string) => unknown };
      }
    ).roku;
    const value = rokuGlobal?.getRuntimeSingletonSync?.(name);
    if (value && typeof value === "object") {
      return value as Record<string, unknown>;
    }
  } catch {
    // Ignore when runtime shims are not installed.
  }
  return null;
}

function buildDeviceInfoSnapshot(
  stage: EcpStageLike,
  raw: Record<string, unknown> | null
): EcpDeviceInfoSnapshot {
  const osVersion = (raw?.osVersion as Record<string, unknown> | undefined) ?? {};
  const major = typeof osVersion.major === "string" ? osVersion.major : "16";
  const minor = typeof osVersion.minor === "string" ? osVersion.minor : "0";
  const build = typeof osVersion.build === "string" ? osVersion.build : "0000";
  const displayWidth = stage.width || 1920;
  const displayHeight = stage.height || 1080;
  const videoMode =
    typeof raw?.videoMode === "string" && raw.videoMode
      ? raw.videoMode
      : displayHeight <= 720
        ? "720p"
        : "1080p";
  const modelNumber =
    typeof raw?.model === "string" && raw.model ? raw.model : "RSG-WEB-FHD";
  const udn =
    typeof raw?.channelClientId === "string" && raw.channelClientId
      ? raw.channelClientId
      : "00000000-0000-4000-8000-000000000001";

  return {
    udn,
    serialNumber: "RSGWEB000000",
    deviceId: "RSGWEB000000",
    vendorName: "rsg-web",
    modelName: "rsg-web-preview",
    modelNumber,
    modelRegion: typeof raw?.userCountryCode === "string" ? raw.userCountryCode : "US",
    friendlyDeviceName: "rsg-web Preview",
    friendlyModelName: "rsg-web Preview",
    userDeviceName: "rsg-web Preview",
    softwareVersion: `${major}.${minor}`,
    softwareBuild: build,
    uiResolution: displayHeight <= 720 ? "720p" : "1080p",
    videoMode,
    displayWidth,
    displayHeight,
    graphicsPlatform:
      typeof raw?.graphicsPlatform === "string" ? raw.graphicsPlatform : "opengl",
    locale: typeof raw?.currentLocale === "string" ? raw.currentLocale : "en_US",
    country: typeof raw?.userCountryCode === "string" ? raw.userCountryCode : "US",
    timezone: typeof raw?.timezone === "string" ? raw.timezone : "UTC",
    developerEnabled: true,
  };
}

function buildActiveAppSnapshot(raw: Record<string, unknown> | null): EcpActiveAppSnapshot {
  return {
    id: typeof raw?.id === "string" && raw.id ? raw.id : "dev",
    type: "appl",
    version: typeof raw?.version === "string" && raw.version ? raw.version : "0.1.0",
    title: typeof raw?.title === "string" && raw.title ? raw.title : "rsg-web Preview",
  };
}

export function attachEcpBridge(options: EcpBridgeOptions): EcpBridgeHandle {
  const relayPath = normalizeRelayPath(options.relayPath);
  const fetchImpl = options.fetch ?? (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : undefined);
  const globalWithBrowser = globalThis as unknown as {
    EventSource?: EcpEventSourceConstructor;
    window?: {
      location?: { href?: string };
      history?: { replaceState?: (data: unknown, unused: string, url?: string) => void };
      dispatchEvent?: (event: unknown) => boolean;
    };
    CustomEvent?: new (type: string, init?: { detail?: unknown }) => unknown;
  };
  const EventSourceCtor =
    "EventSource" in options ? options.EventSource : globalWithBrowser.EventSource;
  let connected = false;
  let eventSource: EcpEventSourceLike | null = null;

  const handleCommand = async (command: EcpRelayCommand): Promise<EcpRelayReply> => {
    try {
      switch (command.type) {
        case "keypress": {
          if (!options.focusBridge) {
            return {
              requestId: command.requestId,
              ok: false,
              status: 501,
              error: "No keyboard focus bridge registered in preview tab.",
            };
          }
          const down = options.focusBridge.dispatchKey(command.key, true);
          const up = options.focusBridge.dispatchKey(command.key, false);
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: { key: command.key, dispatched: down || up },
          };
        }
        case "keydown":
        case "keyup": {
          if (!options.focusBridge) {
            return {
              requestId: command.requestId,
              ok: false,
              status: 501,
              error: "No keyboard focus bridge registered in preview tab.",
            };
          }
          const dispatched = options.focusBridge.dispatchKey(
            command.key,
            command.type === "keydown"
          );
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: { key: command.key, press: command.type === "keydown", dispatched },
          };
        }
        case "launch": {
          if (options.onLaunch) {
            await options.onLaunch(command.params, command.appId);
          } else if (
            globalWithBrowser.window?.location?.href &&
            globalWithBrowser.window.history?.replaceState
          ) {
            const url = new URL(globalWithBrowser.window.location.href);
            for (const [k, v] of Object.entries(command.params)) {
              url.searchParams.set(k, v);
            }
            globalWithBrowser.window.history.replaceState(null, "", url.toString());
            if (typeof globalWithBrowser.CustomEvent === "function") {
              globalWithBrowser.window.dispatchEvent?.(
                new globalWithBrowser.CustomEvent("rsg:ecp-launch", {
                  detail: { appId: command.appId, params: command.params },
                })
              );
            }
          }
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: { appId: command.appId, params: command.params },
          };
        }
        case "query-device-info": {
          const raw = options.getDeviceInfo
            ? options.getDeviceInfo()
            : readRuntimeSingleton("DeviceInfo");
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: buildDeviceInfoSnapshot(options.stage, raw),
          };
        }
        case "query-active-app": {
          const raw = options.getAppInfo
            ? options.getAppInfo()
            : readRuntimeSingleton("AppInfo");
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: buildActiveAppSnapshot(raw),
          };
        }
        case "query-scenegraph": {
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: serializeHostTree(options.host.rootNode),
          };
        }
        case "screenshot": {
          let result: EcpScreenshotResult | null | undefined;
          if (options.captureScreenshot) {
            result = await options.captureScreenshot();
          } else if (options.svgScreenshotFallback) {
            result = createSvgStageScreenshot(options.host, options.stage);
          }
          if (!result) {
            return {
              requestId: command.requestId,
              ok: false,
              status: 501,
              error:
                "No screenshot capture handler is registered. Provide captureScreenshot or enable svgScreenshotFallback in attachEcpBridge().",
            };
          }
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            contentType: result.contentType,
            bodyBase64: encodeBase64(result.data),
          };
        }
        default:
          return {
            requestId: (command as { requestId: string }).requestId,
            ok: false,
            status: 400,
            error: "Unsupported ECP relay command.",
          };
      }
    } catch (err) {
      return {
        requestId: command.requestId,
        ok: false,
        status: 500,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  if (typeof EventSourceCtor === "function") {
    const es = new EventSourceCtor(`${relayPath}/events`);
    eventSource = es;
    es.addEventListener("open", () => {
      connected = true;
    });
    es.addEventListener("error", () => {
      connected = false;
    });
    es.addEventListener("command", (rawEvent) => {
      const data =
        rawEvent && typeof rawEvent === "object" && "data" in rawEvent
          ? String((rawEvent as { data: unknown }).data)
          : "";
      if (!data) {
        return;
      }
      let command: EcpRelayCommand;
      try {
        command = JSON.parse(data) as EcpRelayCommand;
      } catch {
        return;
      }
      void handleCommand(command).then((reply) => {
        if (!fetchImpl) {
          return;
        }
        return fetchImpl(`${relayPath}/reply`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(reply),
        }).catch(() => {
          // Ignore transient disconnect errors when dev server restarts.
        });
      });
    });
  }

  return {
    isConnected: () => connected,
    handleCommand,
    disconnect: () => {
      connected = false;
      eventSource?.close();
      eventSource = null;
    },
  };
}
