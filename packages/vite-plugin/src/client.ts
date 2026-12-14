export const DEFAULT_CORS_PROXY_PATH = "/__rsg_proxy";
export const DEFAULT_ECP_RELAY_PATH = "/__rsg_ecp";

// Valid clean-room 1x1 dark-indigo (#1e293b) PNG used as default `/query/icon/dev`.
const DEFAULT_APP_ICON_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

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
  runtimeFields?: Record<string, unknown>;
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
  sgClass: string;
  isMetadata?: boolean;
  id?: string;
  focused: boolean;
  focusable?: boolean;
  visible: boolean;
  opacity?: number;
  translation?: [number, number];
  bounds?: [number, number, number, number];
  clippingRect?: [number, number, number, number];
  width?: number;
  height?: number;
  color?: string;
  text?: string;
  uri?: string;
  loadStatus?: number;
  bitmapWidth?: number;
  bitmapHeight?: number;
  extends?: string;
  children: EcpSerializedNode[];
}

export interface EcpDeviceInfoSnapshot {
  udn: string;
  serialNumber: string;
  deviceId: string;
  advertisingId: string;
  userProfileType: string;
  vendorName: string;
  modelName: string;
  modelNumber: string;
  modelRegion: string;
  isTv: boolean;
  isStick: boolean;
  screenSize: number;
  uiResolution: string;
  supportsEthernet: boolean;
  wifiMac: string;
  wifiDriver: string;
  hasWifi5GSupport: boolean;
  ethernetMac: string;
  networkType: string;
  networkName: string;
  friendlyDeviceName: string;
  friendlyModelName: string;
  defaultDeviceName: string;
  userDeviceName: string;
  userDeviceLocation: string;
  buildNumber: string;
  softwareVersion: string;
  softwareBuild: string;
  lightningBaseBuildNumber: string;
  uiBuildNumber: string;
  uiSoftwareVersion: string;
  uiSoftwareBuild: string;
  secureDevice: boolean;
  ecpSettingMode: string;
  ecpTlsEnabled: boolean;
  language: string;
  country: string;
  locale: string;
  closedCaptionMode: string;
  timeZoneAuto: boolean;
  timezone: string;
  timeZoneName: string;
  timeZoneTz: string;
  timeZoneOffset: number;
  clockFormat: string;
  uptime: number;
  powerMode: string;
  supportsSuspend: boolean;
  supportsFindRemote: boolean;
  supportsAudioGuide: boolean;
  supportsRva: boolean;
  hasHandsFreeVoiceRemote: boolean;
  developerEnabled: boolean;
  keyedDeveloperId: string;
  deviceAutomationBridgeEnabled: boolean;
  searchEnabled: boolean;
  searchChannelsEnabled: boolean;
  voiceSearchEnabled: boolean;
  supportsPrivateListening: boolean;
  privateListeningBlocked: boolean;
  supportsWarmStandby: boolean;
  headphonesConnected: boolean;
  supportsAudioSettings: boolean;
  supportsEcsTextedit: boolean;
  supportsEcsMicrophone: boolean;
  supportsWakeOnWlan: boolean;
  supportsAirplay: boolean;
  hasMobileScreensaver: boolean;
  supportUrl: string;
  supportsTrc: boolean;
  videoMode: string;
  displayWidth: number;
  displayHeight: number;
  graphicsPlatform: string;
}

export interface EcpActiveAppSnapshot {
  id: string;
  type: string;
  version: string;
  title: string;
  uiLocation: string;
}

export interface EcpAppUiSnapshot {
  app: EcpActiveAppSnapshot;
  stageWidth: number;
  stageHeight: number;
  focused: boolean;
  root: EcpSerializedNode;
}

export interface EcpSgNodesSnapshot {
  timestamp: number;
  mode: "all" | "roots" | "nodes";
  nodeId?: string;
  app: EcpActiveAppSnapshot;
  root: EcpSerializedNode;
}

export interface EcpMediaPlayerSnapshot {
  state: "close" | "play" | "pause" | "buffer" | "stop" | "error";
  error: boolean;
  plugin: {
    id: string;
    name: string;
    bandwidth: string;
  };
  format: {
    audio: string;
    video: string;
    captions: string;
    drm: string;
  };
  positionMs?: number;
  durationMs?: number;
  isLive?: boolean;
}

export interface EcpBitmapEntry {
  width: number;
  height: number;
  bpp: number;
  size: number;
  name: string;
}

export interface EcpBitmapsSnapshot {
  timestamp: number;
  channelId: string;
  bitmaps: EcpBitmapEntry[];
}

export interface EcpBeaconEntry {
  name: string;
  timestamp: number;
  isoTime?: string;
}

export interface EcpFwBeaconsSnapshot {
  app: EcpActiveAppSnapshot;
  beacons: EcpBeaconEntry[];
  timestamp: number;
}

export interface EcpRegistryItem {
  key: string;
  value: string;
}

export interface EcpRegistrySection {
  name: string;
  items: EcpRegistryItem[];
}

export interface EcpRegistrySnapshot {
  status: "OK";
  devId: string;
  plugins: string[];
  spaceAvailable: number;
  sections: EcpRegistrySection[];
}

export interface EcpDevConsoleLogEntry {
  seq: number;
  timestamp: number;
  isoTime: string;
  level: string;
  source: string;
  message: string;
  formatted: string;
}

export type EcpScreenshotFormat = "svg" | "png" | "jpeg";

export interface EcpScreenshotResult {
  contentType: string;
  data: Uint8Array | string;
}

export type EcpRelayCommand =
  | { requestId: string; type: "keypress" | "keydown" | "keyup"; ecpKey: string; key: string }
  | { requestId: string; type: "launch"; appId: string; params: Record<string, string> }
  | { requestId: string; type: "input"; params: Record<string, string> }
  | { requestId: string; type: "query-device-info" }
  | { requestId: string; type: "query-apps" }
  | { requestId: string; type: "query-active-app" }
  | { requestId: string; type: "query-app-ui" }
  | { requestId: string; type: "query-sgnodes"; mode: "all" | "roots" | "nodes"; nodeId?: string }
  | { requestId: string; type: "query-scenegraph" }
  | { requestId: string; type: "query-media-player" }
  | { requestId: string; type: "query-bitmaps" }
  | { requestId: string; type: "query-fwbeacons" }
  | { requestId: string; type: "query-icon"; appId: string }
  | { requestId: string; type: "query-registry"; appId: string; live?: boolean }
  | { requestId: string; type: "reload"; reason?: string; clearRegistry?: boolean }
  | { requestId: string; type: "screenshot"; format?: EcpScreenshotFormat };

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
  onInput?: (params: Record<string, string>) => void | Promise<void>;
  captureScreenshot?: (
    format?: EcpScreenshotFormat
  ) =>
    | Promise<EcpScreenshotResult | null | undefined>
    | EcpScreenshotResult
    | null
    | undefined;
  getAppIcon?: () =>
    | Promise<EcpScreenshotResult | null | undefined>
    | EcpScreenshotResult
    | null
    | undefined;
  /** Enable clean-room SVG/Canvas stage serialization when `captureScreenshot` is not provided. */
  svgScreenshotFallback?: boolean;
  /** Dev-server relay path prefix (default: "/__rsg_ecp"). */
  relayPath?: string;
  getDeviceInfo?: () => Record<string, unknown> | null;
  getAppInfo?: () => Record<string, unknown> | null;
  /** Optional provider for recorded `SignalBeacon` emissions (defaults to reading `@rsg-web/core`'s runtime bridge). */
  getSignalBeacons?: () => EcpBeaconEntry[];
  /** Optional provider for live Registry sections when `GET /query/registry/dev` runs in live mode. */
  getRegistrySnapshot?: () => EcpRegistrySnapshot | null | undefined;
  /** Optional callback invoked when the local mock package-reload hook (`POST /plugin_install` or `POST /__rsg_ecp/reload`) triggers. */
  onReload?: (info: { reason?: string; clearRegistry?: boolean }) => void | Promise<void>;
  /** Forward structured dev-console logs from `@rsg-web/core` to the ECP server console stream (default: `true`). */
  streamConsoleLogs?: boolean;
  EventSource?: EcpEventSourceConstructor;
  fetch?: typeof globalThis.fetch;
}

export interface EcpBridgeHandle {
  isConnected: () => boolean;
  handleCommand: (command: EcpRelayCommand) => Promise<EcpRelayReply>;
  emitConsoleLog: (entry: Partial<EcpDevConsoleLogEntry> & { message: string }) => void;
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
  volumeup: "volumeup",
  volumedown: "volumedown",
  volumemute: "volumemute",
  inputtuner: "inputtuner",
  inputhdmi1: "inputhdmi1",
  inputhdmi2: "inputhdmi2",
  inputhdmi3: "inputhdmi3",
  inputhdmi4: "inputhdmi4",
  inputav1: "inputav1",
  exit: "exit",
};

const SG_CLASS_MAP: Record<string, string> = {
  anchor: "Scene",
  group: "RenderableNode",
  rectangle: "Rectangle",
  label: "Label",
  simpleLabel: "SimpleLabel",
  multiStyleLabel: "MultiStyleLabel",
  scrollingLabel: "ScrollingLabel",
  scrollableText: "ScrollableText",
  poster: "Poster",
  layoutGroup: "LayoutGroup",
  maskGroup: "MaskGroup",
  video: "Video",
  audio: "Audio",
  soundEffect: "SoundEffect",
  busySpinner: "BusySpinner",
  blendedBusySpinner: "BlendedBusySpinner",
  boundingTracker: "BoundingTracker",
  "bounding-tracker": "BoundingTracker",
  font: "Font",
  effect: "Effect",
  contentNode: "ContentNode",
  animation: "Animation",
  sequentialAnimation: "SequentialAnimation",
  parallelAnimation: "ParallelAnimation",
  floatFieldInterpolator: "FloatFieldInterpolator",
  vector2dFieldInterpolator: "Vector2DFieldInterpolator",
  colorFieldInterpolator: "ColorFieldInterpolator",
  rsgPalette: "RSGPalette",
  dialog: "Dialog",
  standardDialog: "StandardDialog",
  standardDialogExt: "StandardDialogExt",
  standardMessageDialog: "StandardMessageDialog",
  standardMessageDialogExt: "StandardMessageDialogExt",
  standardKeyboardDialog: "StandardKeyboardDialog",
  standardKeyboardDialogExt: "StandardKeyboardDialogExt",
  standardPinPadDialog: "StandardPinPadDialog",
  standardPinPadDialogExt: "StandardPinPadDialogExt",
  standardProgressDialog: "StandardProgressDialog",
  standardProgressDialogExt: "StandardProgressDialogExt",
  stdDlgTitleArea: "StdDlgTitleArea",
  stdDlgContentArea: "StdDlgContentArea",
  stdDlgButtonArea: "StdDlgButtonArea",
  stdDlgSideCardArea: "StdDlgSideCardArea",
  stdDlgButton: "StdDlgButton",
  stdDlgItemGroup: "StdDlgItemGroup",
  stdDlgActionCardItem: "StdDlgActionCardItem",
  stdDlgBulletTextItem: "StdDlgBulletTextItem",
  stdDlgDeterminateProgressItem: "StdDlgDeterminateProgressItem",
  stdDlgGraphicItem: "StdDlgGraphicItem",
  stdDlgMultiStyleTextItem: "StdDlgMultiStyleTextItem",
  stdDlgKeyboardItem: "StdDlgKeyboardItem",
  stdDlgProgressItem: "StdDlgProgressItem",
  stdDlgTextItem: "StdDlgTextItem",
  stdDlgCustomItem: "StdDlgCustomItem",
  "modal-dialog": "ModalDialog",
  modal: "ModalDialog",
  dynamicKeyboard: "DynamicKeyboard",
  keyboardExt: "KeyboardExt",
  dynamicMiniKeyboard: "DynamicMiniKeyboard",
  miniKeyboardExt: "MiniKeyboardExt",
  dynamicPinPad: "DynamicPinPad",
  pinPadExt: "PinPadExt",
  dynamicKeyGrid: "DynamicKeyGrid",
  keyGridExt: "KeyGridExt",
  customKeyboard: "CustomKeyboard",
  voiceTextEditBox: "VoiceTextEditBox",
  "key-handler": "key-handler",
  keyHandler: "key-handler",
  focusable: "focusable",
  "focusable-group": "focusable-group",
  focusableGroup: "focusable-group",
  channelStoreExt: "channelStoreExt",
  channelStore: "ChannelStore",
  rowList: "RowList",
  zoomRowList: "ZoomRowList",
  markupList: "MarkupList",
  markupGrid: "MarkupGrid",
  posterGrid: "PosterGrid",
  labelList: "LabelList",
  checkList: "CheckList",
  radioButtonList: "RadioButtonList",
  timeGrid: "TimeGrid",
  targetGroup: "TargetGroup",
  targetList: "TargetList",
  targetSet: "TargetSet",
  button: "Button",
  buttonGroup: "ButtonGroup",
  overhang: "Overhang",
  panelSet: "PanelSet",
  panel: "Panel",
  listPanel: "ListPanel",
  managedListPanel: "managedListPanel",
  animatedImage: "AnimatedImage",
  bifDisplay: "BifDisplay",
  trickPlayBar: "TrickPlayBar",
  progressBar: "ProgressBar",
};

export function mapTagToSgClassName(tag: string): string {
  const known = SG_CLASS_MAP[tag];
  if (known) {
    return known;
  }
  const parts = tag.split(/[-_\s]+/).filter(Boolean);
  if (parts.length === 0) {
    return "Node";
  }
  return parts.map((part) => part[0].toUpperCase() + part.slice(1)).join("");
}

export function normalizeRsgColorHex(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    const unsigned = value >>> 0;
    return `#${unsigned.toString(16).padStart(8, "0").toLowerCase()}`;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  const match = trimmed.match(/^(?:0x|#)?([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/);
  if (!match) {
    return undefined;
  }
  const rgb = match[1].toLowerCase();
  const alpha = (match[2] ?? "ff").toLowerCase();
  return `#${rgb}${alpha}`;
}

export function mapLoadStatusToCode(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 3) {
    return value;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  switch (value.toLowerCase()) {
    case "none":
      return 0;
    case "loading":
      return 1;
    case "failed":
      return 2;
    case "ready":
      return 3;
    default:
      return undefined;
  }
}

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

function asTuple4(value: unknown): [number, number, number, number] | undefined {
  if (
    Array.isArray(value) &&
    value.length >= 4 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number" &&
    typeof value[2] === "number" &&
    typeof value[3] === "number"
  ) {
    return [value[0], value[1], value[2], value[3]];
  }
  return undefined;
}

function roundNum(value: number): number {
  return Math.round(value * 100) / 100;
}

export function serializeHostTree(
  node: EcpHostNodeLike,
  stageSize?: { width?: number; height?: number }
): EcpSerializedNode {
  const translation = node.layoutTranslation ?? asTuple2(node.props.translation);
  const explicitW = typeof node.props.width === "number" ? node.props.width : undefined;
  const explicitH = typeof node.props.height === "number" ? node.props.height : undefined;
  const bitmapW =
    typeof node.runtimeFields?.bitmapWidth === "number"
      ? node.runtimeFields.bitmapWidth
      : undefined;
  const bitmapH =
    typeof node.runtimeFields?.bitmapHeight === "number"
      ? node.runtimeFields.bitmapHeight
      : undefined;
  const width =
    explicitW && explicitW > 0
      ? explicitW
      : node.layoutBounds?.width ?? node.measuredTextBounds?.width ?? bitmapW ?? explicitW;
  const height =
    explicitH && explicitH > 0
      ? explicitH
      : node.layoutBounds?.height ?? node.measuredTextBounds?.height ?? bitmapH ?? explicitH;

  const children = node.children.map((child) => serializeHostTree(child, stageSize));
  const sgClass = mapTagToSgClassName(node.tag);
  const visible = node.props.visible !== false;

  const out: EcpSerializedNode = {
    tag: node.tag,
    sgClass,
    focused: Boolean(node.focused),
    visible,
    children,
  };

  if (node.isMetadata) {
    out.isMetadata = true;
  }

  if (typeof node.props.id === "string" && node.props.id.length > 0) {
    out.id = node.props.id;
  }
  if (node.focused || node.props.focusable === true) {
    out.focusable = true;
  }
  if (typeof node.props.opacity === "number" && Number.isFinite(node.props.opacity)) {
    const pct = Math.round(Math.max(0, Math.min(1, node.props.opacity)) * 100);
    if (pct < 100) {
      out.opacity = pct;
    }
  }
  if (translation) {
    out.translation = [roundNum(translation[0]), roundNum(translation[1])];
  }
  if (typeof width === "number") {
    out.width = roundNum(width);
  }
  if (typeof height === "number") {
    out.height = roundNum(height);
  }

  const clippingRect = asTuple4(node.props.clippingRect);
  if (clippingRect) {
    out.clippingRect = [
      roundNum(clippingRect[0]),
      roundNum(clippingRect[1]),
      roundNum(clippingRect[2]),
      roundNum(clippingRect[3]),
    ];
  }

  const normalizedColor = normalizeRsgColorHex(node.props.color);
  if (normalizedColor) {
    out.color = normalizedColor;
  }

  if (typeof node.props.text === "string" && node.props.text.length > 0) {
    out.text = node.props.text;
  }

  if (typeof node.props.uri === "string" && node.props.uri.length > 0) {
    out.uri = node.props.uri;
  }

  if (node.tag === "poster") {
    const status =
      mapLoadStatusToCode(node.runtimeFields?.loadStatus ?? node.props.loadStatus) ??
      (out.uri ? 3 : 0);
    out.loadStatus = status;
    if (bitmapW !== undefined) {
      out.bitmapWidth = bitmapW;
    }
    if (bitmapH !== undefined) {
      out.bitmapHeight = bitmapH;
    }
  }

  if (node.tag === "anchor") {
    out.extends = "Scene";
    const sw = stageSize?.width ?? 1920;
    const sh = stageSize?.height ?? 1080;
    out.bounds = [0, 0, sw, sh];
    out.focused = true;
    out.focusable = true;
  } else if (!node.isMetadata && visible) {
    const tx = translation?.[0] ?? 0;
    const ty = translation?.[1] ?? 0;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    if (typeof width === "number" && typeof height === "number" && (width > 0 || height > 0)) {
      minX = 0;
      minY = 0;
      maxX = width;
      maxY = height;
    }

    for (const child of children) {
      if (child.isMetadata || !child.visible || !child.bounds) {
        continue;
      }
      const [cx, cy, cw, ch] = child.bounds;
      if (cw <= 0 && ch <= 0) {
        continue;
      }
      if (cx < minX) minX = cx;
      if (cy < minY) minY = cy;
      if (cx + cw > maxX) maxX = cx + cw;
      if (cy + ch > maxY) maxY = cy + ch;
    }

    if (Number.isFinite(minX) && Number.isFinite(minY)) {
      out.bounds = [
        Math.round(tx + minX),
        Math.round(ty + minY),
        Math.round(maxX - minX),
        Math.round(maxY - minY),
      ];
    }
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

function decodeBase64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(base64, "base64"));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function tryCreateRasterStageScreenshot(
  host: EcpHostLike,
  stage: EcpStageLike,
  format: "png" | "jpeg"
): EcpScreenshotResult | null {
  const doc = (
    globalThis as unknown as {
      document?: {
        createElement?: (tag: string) => {
          width: number;
          height: number;
          getContext?: (type: string) => {
            fillStyle: string;
            globalAlpha: number;
            font: string;
            fillRect: (x: number, y: number, w: number, h: number) => void;
            fillText: (text: string, x: number, y: number) => void;
          } | null;
          toDataURL?: (type: string, quality?: number) => string;
        };
      };
    }
  ).document;
  if (!doc || typeof doc.createElement !== "function") {
    return null;
  }
  try {
    const canvas = doc.createElement("canvas");
    const width = stage.width || 1920;
    const height = stage.height || 1080;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext?.("2d");
    if (!ctx || typeof canvas.toDataURL !== "function") {
      return null;
    }

    ctx.fillStyle = stage.stage.style?.backgroundColor || "#000000";
    ctx.fillRect(0, 0, width, height);

    const drawNode = (node: EcpHostNodeLike, offsetX: number, offsetY: number, parentAlpha: number) => {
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
      const alpha = parentAlpha * Math.max(0, Math.min(1, opacity));

      ctx.globalAlpha = alpha;
      if (node.tag === "rectangle" && w > 0 && h > 0) {
        ctx.fillStyle = parseHexColorForSvg(node.props.color) ?? "#ffffff";
        ctx.fillRect(x, y, w, h);
      } else if (
        (node.tag === "label" ||
          node.tag === "simpleLabel" ||
          node.tag === "multiStyleLabel" ||
          node.tag === "scrollingLabel") &&
        typeof node.props.text === "string" &&
        node.props.text.length > 0
      ) {
        const fontSize =
          typeof node.props.fontSize === "number" && node.props.fontSize > 0
            ? node.props.fontSize
            : 28;
        ctx.fillStyle = parseHexColorForSvg(node.props.color) ?? "#ffffff";
        ctx.font = `${fontSize}px sans-serif`;
        ctx.fillText(node.props.text, x, y + fontSize);
      }

      for (const child of node.children) {
        drawNode(child, x, y, alpha);
      }
    };

    drawNode(host.rootNode, 0, 0, 1);
    const mime = format === "jpeg" ? "image/jpeg" : "image/png";
    const dataUrl = canvas.toDataURL(mime, 0.9);
    const prefix = `data:${mime};base64,`;
    if (!dataUrl.startsWith(prefix)) {
      return null;
    }
    return {
      contentType: mime,
      data: decodeBase64ToBytes(dataUrl.slice(prefix.length)),
    };
  } catch {
    return null;
  }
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
  raw: Record<string, unknown> | null,
  startedAtMs: number
): EcpDeviceInfoSnapshot {
  const osVersion = (raw?.osVersion as Record<string, unknown> | undefined) ?? {};
  const major = typeof osVersion.major === "string" ? osVersion.major : "16";
  const minor = typeof osVersion.minor === "string" ? osVersion.minor : "0";
  const revision = typeof osVersion.revision === "string" ? osVersion.revision : "0";
  const build = typeof osVersion.build === "string" ? osVersion.build : "0000";
  const softwareVersion = `${major}.${minor}.${revision}`;
  const displayWidth = stage.width || 1920;
  const displayHeight = stage.height || 1080;
  const uiResolution = displayHeight <= 720 ? "720p" : "1080p";
  const videoMode =
    typeof raw?.videoMode === "string" && raw.videoMode ? raw.videoMode : uiResolution;
  const modelNumber =
    typeof raw?.model === "string" && raw.model ? raw.model : "RSG-WEB-FHD";
  const modelType = typeof raw?.modelType === "string" ? raw.modelType.toUpperCase() : "STB";
  const udn =
    typeof raw?.channelClientId === "string" && raw.channelClientId
      ? raw.channelClientId
      : "00000000-0000-4000-8000-000000000001";
  const advertisingId =
    typeof raw?.rida === "string" && raw.rida
      ? raw.rida
      : "00000000-0000-4000-8000-000000000000";
  const locale = typeof raw?.currentLocale === "string" && raw.currentLocale ? raw.currentLocale : "en_US";
  const language = locale.split(/[_-]/)[0] || "en";
  const country = typeof raw?.userCountryCode === "string" && raw.userCountryCode ? raw.userCountryCode : "US";
  const timezone = typeof raw?.timezone === "string" && raw.timezone ? raw.timezone : "UTC";
  const timeZoneOffset = timezone === "UTC" ? 0 : -new Date().getTimezoneOffset();
  const uptime = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
  const buildNumber = `RSG.${major.padStart(2, "0")}E${build.padStart(5, "0")}A`;

  return {
    udn,
    serialNumber: "RSGWEB000000",
    deviceId: "RSGWEB000000",
    advertisingId,
    userProfileType: "adult",
    vendorName: "rsg-web",
    modelName: "rsg-web-preview",
    modelNumber,
    modelRegion: country,
    isTv: modelType === "TV",
    isStick: false,
    screenSize: 55,
    uiResolution,
    supportsEthernet: true,
    wifiMac: "00:00:00:00:00:00",
    wifiDriver: "virtual",
    hasWifi5GSupport: true,
    ethernetMac: "00:00:00:00:00:00",
    networkType: "ethernet",
    networkName: "",
    friendlyDeviceName: "rsg-web Preview",
    friendlyModelName: "rsg-web Preview",
    defaultDeviceName: "rsg-web Preview",
    userDeviceName: "rsg-web Preview",
    userDeviceLocation: "Localhost",
    buildNumber,
    softwareVersion,
    softwareBuild: build,
    lightningBaseBuildNumber: "",
    uiBuildNumber: buildNumber,
    uiSoftwareVersion: softwareVersion,
    uiSoftwareBuild: build,
    secureDevice: false,
    ecpSettingMode: "enabled",
    ecpTlsEnabled: false,
    language,
    country,
    locale,
    closedCaptionMode: "Off",
    timeZoneAuto: true,
    timezone,
    timeZoneName: timezone,
    timeZoneTz: timezone,
    timeZoneOffset,
    clockFormat: "24-hour",
    uptime,
    powerMode: "PowerOn",
    supportsSuspend: false,
    supportsFindRemote: false,
    supportsAudioGuide: false,
    supportsRva: false,
    hasHandsFreeVoiceRemote: false,
    developerEnabled: true,
    keyedDeveloperId: "",
    deviceAutomationBridgeEnabled: false,
    searchEnabled: false,
    searchChannelsEnabled: false,
    voiceSearchEnabled: false,
    supportsPrivateListening: false,
    privateListeningBlocked: false,
    supportsWarmStandby: false,
    headphonesConnected: false,
    supportsAudioSettings: false,
    supportsEcsTextedit: true,
    supportsEcsMicrophone: false,
    supportsWakeOnWlan: false,
    supportsAirplay: false,
    hasMobileScreensaver: false,
    supportUrl: "https://github.com/rsg-web/rsg-web",
    supportsTrc: false,
    videoMode,
    displayWidth,
    displayHeight,
    graphicsPlatform:
      typeof raw?.graphicsPlatform === "string" ? raw.graphicsPlatform : "opengl",
  };
}

function buildActiveAppSnapshot(raw: Record<string, unknown> | null): EcpActiveAppSnapshot {
  const id = typeof raw?.id === "string" && raw.id ? raw.id : "dev";
  return {
    id,
    type: "appl",
    version: typeof raw?.version === "string" && raw.version ? raw.version : "0.1.0",
    title: typeof raw?.title === "string" && raw.title ? raw.title : "rsg-web Preview",
    uiLocation: id,
  };
}

function mapPlaybackStateToPlayerState(rawState: unknown): {
  state: EcpMediaPlayerSnapshot["state"];
  error: boolean;
} {
  if (typeof rawState !== "string") {
    return { state: "close", error: false };
  }
  switch (rawState.toLowerCase()) {
    case "playing":
    case "play":
      return { state: "play", error: false };
    case "paused":
    case "pause":
      return { state: "pause", error: false };
    case "buffering":
    case "buffer":
      return { state: "buffer", error: false };
    case "error":
      return { state: "close", error: true };
    case "stopped":
    case "stopping":
    case "finished":
    case "none":
    default:
      return { state: "close", error: false };
  }
}

function findActiveMediaNode(root: EcpHostNodeLike): EcpHostNodeLike | null {
  let fallback: EcpHostNodeLike | null = null;
  const walk = (node: EcpHostNodeLike): EcpHostNodeLike | null => {
    if (node.tag === "video" || node.tag === "audio") {
      const stateVal = node.runtimeFields?.state ?? node.props.state;
      const mapped = mapPlaybackStateToPlayerState(stateVal);
      if (mapped.state === "play" || mapped.state === "pause" || mapped.state === "buffer") {
        return node;
      }
      if (!fallback) {
        fallback = node;
      }
    }
    for (const child of node.children) {
      const found = walk(child);
      if (found) {
        return found;
      }
    }
    return null;
  };
  return walk(root) ?? fallback;
}

function buildMediaPlayerSnapshot(
  host: EcpHostLike,
  app: EcpActiveAppSnapshot
): EcpMediaPlayerSnapshot {
  const mediaNode = findActiveMediaNode(host.rootNode);
  if (!mediaNode) {
    return {
      state: "close",
      error: false,
      plugin: { id: app.id, name: app.title, bandwidth: "0 bps" },
      format: { audio: "none", video: "none", captions: "none", drm: "none" },
    };
  }

  const rawState = mediaNode.runtimeFields?.state ?? mediaNode.props.state;
  const { state, error } = mapPlaybackStateToPlayerState(rawState);
  const isVideo = mediaNode.tag === "video";
  const active = state === "play" || state === "pause" || state === "buffer";
  const posSec =
    typeof mediaNode.runtimeFields?.position === "number"
      ? mediaNode.runtimeFields.position
      : typeof mediaNode.props.position === "number"
        ? mediaNode.props.position
        : 0;
  const durSec =
    typeof mediaNode.runtimeFields?.duration === "number"
      ? mediaNode.runtimeFields.duration
      : typeof mediaNode.props.duration === "number"
        ? mediaNode.props.duration
        : 0;

  const streamInfo = mediaNode.runtimeFields?.streamInfo as
    | { measuredBitrate?: number; streamBitrate?: number }
    | undefined;
  const bandwidthBps =
    typeof streamInfo?.measuredBitrate === "number" && streamInfo.measuredBitrate > 0
      ? Math.round(streamInfo.measuredBitrate)
      : typeof streamInfo?.streamBitrate === "number" && streamInfo.streamBitrate > 0
        ? Math.round(streamInfo.streamBitrate)
        : 0;
  const currentSubtitleTrack =
    typeof mediaNode.runtimeFields?.currentSubtitleTrack === "string"
      ? mediaNode.runtimeFields.currentSubtitleTrack
      : "";
  const audioFmt =
    typeof mediaNode.runtimeFields?.audioFormat === "string" &&
    mediaNode.runtimeFields.audioFormat
      ? mediaNode.runtimeFields.audioFormat
      : active
        ? "aac"
        : "none";
  const contentProp = mediaNode.props.content as { props?: Record<string, unknown> } | undefined;
  const isLive = contentProp?.props?.live === true;

  const snapshot: EcpMediaPlayerSnapshot = {
    state,
    error,
    plugin: { id: app.id, name: app.title, bandwidth: `${bandwidthBps} bps` },
    format: {
      audio: audioFmt,
      video: active && isVideo ? "h264" : "none",
      captions:
        active && currentSubtitleTrack
          ? currentSubtitleTrack.startsWith("eia608")
            ? "608_708"
            : "webvtt"
          : "none",
      drm: "none",
    },
  };

  if (active) {
    snapshot.positionMs = Math.max(0, Math.round(posSec * 1000));
    snapshot.durationMs = Math.max(0, Math.round(durSec * 1000));
    snapshot.isLive = isLive;
  }

  return snapshot;
}

function collectBitmapsSnapshot(host: EcpHostLike, channelId: string): EcpBitmapsSnapshot {
  const seen = new Set<string>();
  const bitmaps: EcpBitmapEntry[] = [];
  const walk = (node: EcpHostNodeLike) => {
    if (node.tag === "poster" && typeof node.props.uri === "string" && node.props.uri.length > 0) {
      const uri = node.props.uri;
      const width = Math.round(
        (typeof node.runtimeFields?.bitmapWidth === "number" && node.runtimeFields.bitmapWidth > 0
          ? node.runtimeFields.bitmapWidth
          : typeof node.props.width === "number" && node.props.width > 0
            ? node.props.width
            : 0)
      );
      const height = Math.round(
        (typeof node.runtimeFields?.bitmapHeight === "number" && node.runtimeFields.bitmapHeight > 0
          ? node.runtimeFields.bitmapHeight
          : typeof node.props.height === "number" && node.props.height > 0
            ? node.props.height
            : 0)
      );
      const key = `${uri}:${width}x${height}`;
      if (!seen.has(key)) {
        seen.add(key);
        const bpp = 4;
        bitmaps.push({
          width,
          height,
          bpp,
          size: width * height * bpp,
          name: uri,
        });
      }
    }
    for (const child of node.children) {
      walk(child);
    }
  };
  walk(host.rootNode);
  return {
    timestamp: Date.now(),
    channelId,
    bitmaps,
  };
}

function readLiveRegistrySnapshot(app: EcpActiveAppSnapshot): EcpRegistrySnapshot {
  const runtimeBridge = (
    globalThis as unknown as {
      __rsgWebRuntimeBridge?: {
        getRegistrySnapshot?: () => {
          devId?: string;
          plugins?: string[];
          spaceAvailable?: number;
          sections?: EcpRegistrySection[];
        };
      };
    }
  ).__rsgWebRuntimeBridge;

  if (typeof runtimeBridge?.getRegistrySnapshot === "function") {
    const raw = runtimeBridge.getRegistrySnapshot();
    return {
      status: "OK",
      devId: raw.devId || "rsg-web-dev",
      plugins: Array.isArray(raw.plugins) && raw.plugins.length > 0 ? raw.plugins : [app.id],
      spaceAvailable: typeof raw.spaceAvailable === "number" ? raw.spaceAvailable : 16384,
      sections: Array.isArray(raw.sections) ? raw.sections : [],
    };
  }

  const registry = readRuntimeSingleton("Registry") as {
    getSectionList?: () => Array<{
      name: string;
      getKeyList: () => string[];
      read: (key: string) => string | null;
    }>;
  } | null;

  const sections: EcpRegistrySection[] = [];
  if (registry && typeof registry.getSectionList === "function") {
    const rawSections = [...registry.getSectionList()].sort((a, b) => a.name.localeCompare(b.name));
    for (const sec of rawSections) {
      const keys = [...sec.getKeyList()].sort();
      const items: EcpRegistryItem[] = [];
      for (const key of keys) {
        const value = sec.read(key);
        if (value !== null && value !== undefined) {
          items.push({ key, value });
        }
      }
      sections.push({ name: sec.name, items });
    }
  }

  return {
    status: "OK",
    devId: "rsg-web-dev",
    plugins: [app.id],
    spaceAvailable: 16384,
    sections,
  };
}

export function attachEcpBridge(options: EcpBridgeOptions): EcpBridgeHandle {
  const relayPath = normalizeRelayPath(options.relayPath);
  const startedAtMs = Date.now();
  const fetchImpl =
    options.fetch ??
    (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : undefined);
  const globalWithBrowser = globalThis as unknown as {
    EventSource?: EcpEventSourceConstructor;
    window?: {
      location?: { href?: string; reload?: () => void };
      history?: { replaceState?: (data: unknown, unused: string, url?: string) => void };
      dispatchEvent?: (event: unknown) => boolean;
    };
    CustomEvent?: new (type: string, init?: { detail?: unknown }) => unknown;
  };
  const EventSourceCtor =
    "EventSource" in options ? options.EventSource : globalWithBrowser.EventSource;
  let connected = false;
  let eventSource: EcpEventSourceLike | null = null;
  let unsubscribeConsoleLogs: (() => void) | null = null;
  let localConsoleSeq = 1;

  const pushConsoleLogEntry = (entry: EcpDevConsoleLogEntry) => {
    if (!fetchImpl) {
      return;
    }
    void fetchImpl(`${relayPath}/console`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry),
    }).catch(() => {
      // Ignore transient disconnect errors when dev server restarts.
    });
  };

  const emitConsoleLog = (input: Partial<EcpDevConsoleLogEntry> & { message: string }) => {
    const timestamp = typeof input.timestamp === "number" ? input.timestamp : Date.now();
    const level = input.level ?? "console";
    const source = input.source ?? "rsg";
    const formatted =
      input.formatted ??
      (level === "console" ? `[TS]: ${input.message}` : `[${level.toUpperCase()}] [${source}] ${input.message}`);
    pushConsoleLogEntry({
      seq: typeof input.seq === "number" ? input.seq : localConsoleSeq++,
      timestamp,
      isoTime: input.isoTime ?? new Date(timestamp).toISOString(),
      level,
      source,
      message: input.message,
      formatted,
    });
  };

  const getAppSnapshot = (): EcpActiveAppSnapshot => {
    const raw = options.getAppInfo ? options.getAppInfo() : readRuntimeSingleton("AppInfo");
    return buildActiveAppSnapshot(raw);
  };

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
          const activeApp = getAppSnapshot();
          if (command.appId !== activeApp.id) {
            return {
              requestId: command.requestId,
              ok: false,
              status: 404,
            };
          }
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
        case "input": {
          if (options.onInput) {
            await options.onInput(command.params);
          }
          if (typeof globalWithBrowser.CustomEvent === "function") {
            globalWithBrowser.window?.dispatchEvent?.(
              new globalWithBrowser.CustomEvent("rsg:ecp-input", {
                detail: { params: command.params },
              })
            );
          }
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: { params: command.params },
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
            body: buildDeviceInfoSnapshot(options.stage, raw, startedAtMs),
          };
        }
        case "query-apps": {
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: [getAppSnapshot()],
          };
        }
        case "query-active-app": {
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: getAppSnapshot(),
          };
        }
        case "query-app-ui": {
          const app = getAppSnapshot();
          const stageWidth = options.stage.width || 1920;
          const stageHeight = options.stage.height || 1080;
          const root = serializeHostTree(options.host.rootNode, {
            width: stageWidth,
            height: stageHeight,
          });
          const snapshot: EcpAppUiSnapshot = {
            app,
            stageWidth,
            stageHeight,
            focused: true,
            root,
          };
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: snapshot,
          };
        }
        case "query-sgnodes": {
          const app = getAppSnapshot();
          const stageWidth = options.stage.width || 1920;
          const stageHeight = options.stage.height || 1080;
          const root = serializeHostTree(options.host.rootNode, {
            width: stageWidth,
            height: stageHeight,
          });
          const snapshot: EcpSgNodesSnapshot = {
            timestamp: Date.now(),
            mode: command.mode,
            nodeId: command.nodeId,
            app,
            root,
          };
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: snapshot,
          };
        }
        case "query-scenegraph": {
          const stageWidth = options.stage.width || 1920;
          const stageHeight = options.stage.height || 1080;
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: serializeHostTree(options.host.rootNode, {
              width: stageWidth,
              height: stageHeight,
            }),
          };
        }
        case "query-media-player": {
          const app = getAppSnapshot();
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: buildMediaPlayerSnapshot(options.host, app),
          };
        }
        case "query-bitmaps": {
          const app = getAppSnapshot();
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: collectBitmapsSnapshot(options.host, app.id),
          };
        }
        case "query-fwbeacons": {
          const app = getAppSnapshot();
          const runtimeBridge = (
            globalThis as unknown as {
              __rsgWebRuntimeBridge?: { getRecordedBeacons?: () => EcpBeaconEntry[] };
            }
          ).__rsgWebRuntimeBridge;
          const rawBeacons =
            options.getSignalBeacons?.() ?? runtimeBridge?.getRecordedBeacons?.() ?? [];
          const snapshot: EcpFwBeaconsSnapshot = {
            app,
            beacons: rawBeacons.map((b) => ({
              name: String(b.name),
              timestamp: Number(b.timestamp) || Date.now(),
              isoTime: b.isoTime,
            })),
            timestamp: Date.now(),
          };
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: snapshot,
          };
        }
        case "query-icon": {
          const app = getAppSnapshot();
          if (command.appId !== app.id) {
            return {
              requestId: command.requestId,
              ok: false,
              status: 404,
            };
          }
          if (options.getAppIcon) {
            const custom = await options.getAppIcon();
            if (custom) {
              return {
                requestId: command.requestId,
                ok: true,
                status: 200,
                contentType: custom.contentType,
                bodyBase64: encodeBase64(custom.data),
              };
            }
          }
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            contentType: "image/png",
            body: { isDefault: true },
            bodyBase64: DEFAULT_APP_ICON_PNG_BASE64,
          };
        }
        case "query-registry": {
          const app = getAppSnapshot();
          if (command.appId !== app.id) {
            return {
              requestId: command.requestId,
              ok: false,
              status: 404,
            };
          }
          if (command.live) {
            const snapshot = options.getRegistrySnapshot?.() ?? readLiveRegistrySnapshot(app);
            return {
              requestId: command.requestId,
              ok: true,
              status: 200,
              body: snapshot,
            };
          }
          return {
            requestId: command.requestId,
            ok: true,
            status: 202,
            body: { status: "FAILED", error: "Device not keyed" },
          };
        }
        case "reload": {
          if (command.clearRegistry) {
            const runtimeBridge = (
              globalThis as unknown as {
                __rsgWebRuntimeBridge?: { clearRegistry?: () => void };
              }
            ).__rsgWebRuntimeBridge;
            runtimeBridge?.clearRegistry?.();
          }
          if (options.onReload) {
            await options.onReload({
              reason: command.reason,
              clearRegistry: command.clearRegistry,
            });
          } else if (typeof globalWithBrowser.CustomEvent === "function") {
            globalWithBrowser.window?.dispatchEvent?.(
              new globalWithBrowser.CustomEvent("rsg:ecp-reload", {
                detail: {
                  reason: command.reason ?? "plugin_install",
                  clearRegistry: Boolean(command.clearRegistry),
                },
              })
            );
          }
          return {
            requestId: command.requestId,
            ok: true,
            status: 200,
            body: {
              reloaded: true,
              reason: command.reason ?? "plugin_install",
              clearRegistry: Boolean(command.clearRegistry),
            },
          };
        }
        case "screenshot": {
          let result: EcpScreenshotResult | null | undefined;
          if (options.captureScreenshot) {
            result = await options.captureScreenshot(command.format);
          } else if (options.svgScreenshotFallback) {
            if (command.format === "jpeg" || command.format === "png") {
              result =
                tryCreateRasterStageScreenshot(options.host, options.stage, command.format) ??
                createSvgStageScreenshot(options.host, options.stage);
            } else {
              result = createSvgStageScreenshot(options.host, options.stage);
            }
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

  if (options.streamConsoleLogs !== false && fetchImpl) {
    const runtimeBridge = (
      globalThis as unknown as {
        __rsgWebRuntimeBridge?: {
          subscribeDevConsoleLogs?: (listener: (entry: EcpDevConsoleLogEntry) => void) => () => void;
        };
      }
    ).__rsgWebRuntimeBridge;
    if (typeof runtimeBridge?.subscribeDevConsoleLogs === "function") {
      unsubscribeConsoleLogs = runtimeBridge.subscribeDevConsoleLogs((entry) => {
        pushConsoleLogEntry(entry);
      });
    }
  }

  return {
    isConnected: () => connected,
    handleCommand,
    emitConsoleLog,
    disconnect: () => {
      connected = false;
      unsubscribeConsoleLogs?.();
      unsubscribeConsoleLogs = null;
      eventSource?.close();
      eventSource = null;
    },
  };
}
