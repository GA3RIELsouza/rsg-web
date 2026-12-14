import crypto from "node:crypto";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import net from "node:net";

import {
  DEFAULT_ECP_RELAY_PATH,
  mapEcpKeyToRemoteKey,
  mapTagToSgClassName,
  normalizeRelayPath,
  type EcpActiveAppSnapshot,
  type EcpAppUiSnapshot,
  type EcpBitmapsSnapshot,
  type EcpDevConsoleLogEntry,
  type EcpDeviceInfoSnapshot,
  type EcpFwBeaconsSnapshot,
  type EcpMediaPlayerSnapshot,
  type EcpRegistrySnapshot,
  type EcpRelayCommand,
  type EcpRelayReply,
  type EcpScreenshotFormat,
  type EcpSerializedNode,
  type EcpSgNodesSnapshot,
} from "./client.js";
import { readManifestIcon } from "./manifest.js";

export interface DedicatedEcpServer {
  server: http.Server;
  port: number;
  url: string;
  close: () => Promise<void>;
}

export interface DedicatedConsoleServer {
  server: net.Server;
  host: string;
  port: number;
  close: () => Promise<void>;
}

export interface EcpPackageReloadInfo {
  bytesReceived: number;
  clearRegistry: boolean;
  action: string;
}

export interface RsgEcpOptions {
  /** Optional URL prefix for ECP endpoints (default: "" so `/keypress/:key`, `/query/device-info`, etc. live at root). */
  basePath?: string;
  /** Internal SSE/POST relay prefix used by `attachEcpBridge()` (default: "/__rsg_ecp"). */
  relayPath?: string;
  /** Maximum milliseconds to wait for the browser tab to reply to an ECP command (default: 5000). */
  requestTimeoutMs?: number;
  /**
   * Enable non-standard dev convenience routes (`/query/scenegraph`, `/query/screenshot`,
   * `POST /screenshot`) and `Accept: application/json` negotiation.
   * Defaults to `false` for 100% strict ECP `:8060` wire-format parity (`?format=json` and
   * `/__rsg_ecp/screenshot` remain available for local tooling).
   */
  devExtensions?: boolean;
  /**
   * Enable localhost-only dev-installer screenshot routes (`POST /plugin_inspect` +
   * `GET /pkgs/dev.jpg` / `GET /pkgs/dev.png`) matching hardware screenshot capture scripts.
   * Defaults to `true` since these paths do not collide with ECP `:8060` routes.
   */
  pluginInspect?: boolean;
  /**
   * Enable opt-in live Registry inspection on `GET /query/registry/dev` backed by `@rsg-web/core`'s
   * `Registry` shim (returns HTTP 200 keyed `<plugin-registry>` XML).
   * Defaults to `false` (strict unkeyed device parity: HTTP 202 `Device not keyed`).
   */
  liveRegistry?: boolean;
  /**
   * Enable opt-in localhost-only mock package-reload route (`GET`/`POST /plugin_install`) for
   * external E2E drivers (e.g. WebDriver / Robot Framework) that reinstall between test cases.
   * Also automatically enabled when `onPackageReload` is provided.
   */
  pluginInstall?: boolean;
  /** Optional hook invoked when `POST /plugin_install` or `POST /__rsg_ecp/reload` triggers. */
  onPackageReload?: (info: EcpPackageReloadInfo) => void | Promise<void>;
  /**
   * Optional dedicated strictly `127.0.0.1`-only HTTP port to expose the exact same ECP middleware
   * instance alongside the Vite dev server (e.g. `8060`).
   */
  port?: number;
  /**
   * Optional strictly `127.0.0.1`-only TCP port (e.g. `8085`) streaming hardware-formatted
   * dev-console lines to external automation drivers.
   */
  consolePort?: number;
  /** Maximum number of structured dev-console log entries retained in memory (default: 500). */
  maxConsoleLogs?: number;
  /**
   * Optional absolute file path to a local app icon image (e.g. resolved from `manifest`
   * `mm_icon_focus_fhd` / `mm_icon_focus_hd`) served for `GET /query/icon/dev` when the browser
   * bridge does not supply a custom `getAppIcon` override.
   */
  appIconPath?: string;
  /** Optional callback invoked once the dedicated localhost ECP HTTP server is bound. */
  onServerReady?: (info: { port: number; url: string }) => void;
  /** Optional callback invoked once the optional localhost TCP dev-console server is bound. */
  onConsoleServerReady?: (info: { port: number; host: string }) => void;
}

export interface EcpMiddleware {
  (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void): void;
  getConnectedClientCount: () => number;
  emitConsoleLog: (
    entry: Partial<EcpDevConsoleLogEntry> & { message: string }
  ) => EcpDevConsoleLogEntry;
  getConsoleLogs: (sinceSeq?: number) => EcpDevConsoleLogEntry[];
  clearConsoleLogs: () => void;
  subscribeConsoleLogs: (listener: (entry: EcpDevConsoleLogEntry) => void) => () => void;
  close: () => void;
}

interface PendingRelayRequest {
  resolve: (reply: EcpRelayReply) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface CachedScreenshot {
  bytes: Buffer;
  contentType: string;
}

const IPV4_LOOPBACK_RE = /^127(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" ?>';
const XML_CONTENT_TYPE = 'text/xml; charset="utf-8"';
const SGNODES_DEFAULT_TAG =
  '<Default focused="false" focusable="false" children="0" visible="true" opacity="100" name="" index="0" thread="render" />';

export function isLoopbackAddress(address: string | undefined | null): boolean {
  if (!address) {
    return false;
  }
  const normalized = address.trim().toLowerCase();
  if (normalized === "::1" || normalized === "localhost") {
    return true;
  }
  if (IPV4_LOOPBACK_RE.test(normalized)) {
    return true;
  }
  if (normalized.startsWith("::ffff:")) {
    return IPV4_LOOPBACK_RE.test(normalized.slice("::ffff:".length));
  }
  return false;
}

export function isLoopbackRequest(req: IncomingMessage): boolean {
  const remoteAddr = req.socket?.remoteAddress;
  if (!isLoopbackAddress(remoteAddr)) {
    return false;
  }
  const forwarded = req.headers["x-forwarded-for"];
  if (forwarded) {
    const raw = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;
    const hops = raw
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (hops.some((hop) => !isLoopbackAddress(hop))) {
      return false;
    }
  }
  return true;
}

function normalizeBasePath(basePath = ""): string {
  const trimmed = basePath.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "/") {
    return "";
  }
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeXmlTag(tag: string): string {
  const cleaned = tag.replace(/[^a-zA-Z0-9_.-]/g, "_");
  if (!cleaned || !/^[a-zA-Z_]/.test(cleaned)) {
    return `node_${cleaned}`;
  }
  return cleaned;
}

function formatXmlTagLine(tag: string, value: string | number | boolean, indent = "\t"): string {
  const text = String(value);
  if (text.length === 0) {
    return `${indent}<${tag} />`;
  }
  return `${indent}<${tag}>${escapeXml(text)}</${tag}>`;
}

export function formatDeviceInfoXml(info: EcpDeviceInfoSnapshot): string {
  const fields: Array<[string, string | number | boolean]> = [
    ["udn", info.udn],
    ["serial-number", info.serialNumber],
    ["device-id", info.deviceId],
    ["advertising-id", info.advertisingId],
    ["user-profile-type", info.userProfileType],
    ["vendor-name", info.vendorName],
    ["model-name", info.modelName],
    ["model-number", info.modelNumber],
    ["model-region", info.modelRegion],
    ["is-tv", info.isTv],
    ["is-stick", info.isStick],
    ["screen-size", info.screenSize],
    ["ui-resolution", info.uiResolution],
    ["supports-ethernet", info.supportsEthernet],
    ["wifi-mac", info.wifiMac],
    ["wifi-driver", info.wifiDriver],
    ["has-wifi-5G-support", info.hasWifi5GSupport],
    ["ethernet-mac", info.ethernetMac],
    ["network-type", info.networkType],
    ["network-name", info.networkName],
    ["friendly-device-name", info.friendlyDeviceName],
    ["friendly-model-name", info.friendlyModelName],
    ["default-device-name", info.defaultDeviceName],
    ["user-device-name", info.userDeviceName],
    ["user-device-location", info.userDeviceLocation],
    ["build-number", info.buildNumber],
    ["software-version", info.softwareVersion],
    ["software-build", info.softwareBuild],
    ["lightning-base-build-number", info.lightningBaseBuildNumber],
    ["ui-build-number", info.uiBuildNumber],
    ["ui-software-version", info.uiSoftwareVersion],
    ["ui-software-build", info.uiSoftwareBuild],
    ["secure-device", info.secureDevice],
    ["ecp-setting-mode", info.ecpSettingMode],
    ["ecp-tls-enabled", info.ecpTlsEnabled],
    ["language", info.language],
    ["country", info.country],
    ["locale", info.locale],
    ["closed-caption-mode", info.closedCaptionMode],
    ["time-zone-auto", info.timeZoneAuto],
    ["time-zone", info.timezone],
    ["time-zone-name", info.timeZoneName],
    ["time-zone-tz", info.timeZoneTz],
    ["time-zone-offset", info.timeZoneOffset],
    ["clock-format", info.clockFormat],
    ["uptime", info.uptime],
    ["power-mode", info.powerMode],
    ["supports-suspend", info.supportsSuspend],
    ["supports-find-remote", info.supportsFindRemote],
    ["supports-audio-guide", info.supportsAudioGuide],
    ["supports-rva", info.supportsRva],
    ["has-hands-free-voice-remote", info.hasHandsFreeVoiceRemote],
    ["developer-enabled", info.developerEnabled],
    ["keyed-developer-id", info.keyedDeveloperId],
    ["device-automation-bridge-enabled", info.deviceAutomationBridgeEnabled],
    ["search-enabled", info.searchEnabled],
    ["search-channels-enabled", info.searchChannelsEnabled],
    ["voice-search-enabled", info.voiceSearchEnabled],
    ["supports-private-listening", info.supportsPrivateListening],
    ["private-listening-blocked", info.privateListeningBlocked],
    ["supports-warm-standby", info.supportsWarmStandby],
    ["headphones-connected", info.headphonesConnected],
    ["supports-audio-settings", info.supportsAudioSettings],
    ["supports-ecs-textedit", info.supportsEcsTextedit],
    ["supports-ecs-microphone", info.supportsEcsMicrophone],
    ["supports-wake-on-wlan", info.supportsWakeOnWlan],
    ["supports-airplay", info.supportsAirplay],
    ["has-mobile-screensaver", info.hasMobileScreensaver],
    ["support-url", info.supportUrl],
    ["supports-trc", info.supportsTrc],
  ];

  const lines = [XML_DECLARATION, "<device-info>"];
  for (const [key, val] of fields) {
    lines.push(formatXmlTagLine(key, val, "\t"));
  }
  lines.push("</device-info>");
  return `${lines.join("\n")}\n`;
}

export function formatAppsXml(apps: EcpActiveAppSnapshot[]): string {
  const lines = [XML_DECLARATION, "<apps>"];
  for (const app of apps) {
    lines.push(
      `\t<app id="${escapeXml(app.id)}" type="${escapeXml(app.type)}" version="${escapeXml(app.version)}">${escapeXml(app.title)}</app>`
    );
  }
  lines.push("</apps>");
  return `${lines.join("\n")}\n`;
}

export function formatActiveAppXml(app: EcpActiveAppSnapshot): string {
  const uiLocation = app.uiLocation || app.id;
  return [
    XML_DECLARATION,
    "<active-app>",
    `\t<app id="${escapeXml(app.id)}" type="${escapeXml(app.type)}" version="${escapeXml(app.version)}" ui-location="${escapeXml(uiLocation)}">${escapeXml(app.title)}</app>`,
    "</active-app>",
    "",
  ].join("\n");
}

function formatBraceTuple2(t: [number, number]): string {
  return `{${t[0]}, ${t[1]}}`;
}

function formatBraceTuple4(t: [number, number, number, number]): string {
  return `{${t[0]}, ${t[1]}, ${t[2]}, ${t[3]}}`;
}

function buildSgAttributes(
  node: EcpSerializedNode,
  visibleChildCount: number,
  extra: { index?: number; sn?: number; psn?: number }
): string[] {
  const attrs: string[] = [];
  if (visibleChildCount > 0) {
    attrs.push(`children="${visibleChildCount}"`);
  }
  if (node.extends) {
    attrs.push(`extends="${escapeXml(node.extends)}"`);
  }
  if (node.id) {
    attrs.push(`name="${escapeXml(node.id)}"`);
  }
  if (node.focused) {
    attrs.push('focused="true"');
  }
  if (node.focusable) {
    attrs.push('focusable="true"');
  }
  attrs.push('rcid="0"');
  if (!node.visible) {
    attrs.push('visible="false"');
  }
  if (typeof node.opacity === "number" && node.opacity < 100) {
    attrs.push(`opacity="${node.opacity}"`);
  }
  if (node.clippingRect) {
    attrs.push(`clippingRect="${formatBraceTuple4(node.clippingRect)}"`);
  }
  if (node.translation && (node.translation[0] !== 0 || node.translation[1] !== 0)) {
    attrs.push(`translation="${formatBraceTuple2(node.translation)}"`);
  }
  if (node.bounds) {
    attrs.push(`bounds="${formatBraceTuple4(node.bounds)}"`);
  }
  if (typeof node.text === "string" && node.text.length > 0) {
    attrs.push(`text="${escapeXml(node.text)}"`);
  }
  if (node.color) {
    attrs.push(`color="${escapeXml(node.color)}"`);
  }
  if (node.uri) {
    attrs.push(`uri="${escapeXml(node.uri)}"`);
  }
  if (typeof node.loadStatus === "number") {
    attrs.push(`loadStatus="${node.loadStatus}"`);
  }
  if (extra.index !== undefined) {
    attrs.push(`index="${extra.index}"`);
  }
  if (extra.sn !== undefined) {
    attrs.push(`_sn="${extra.sn}"`);
    attrs.push('osref="1"');
    attrs.push('bscref="0"');
  }
  if (extra.psn !== undefined) {
    attrs.push(`_psn="${extra.psn}"`);
  }
  return attrs;
}

function formatAppUiNodeXml(
  node: EcpSerializedNode,
  indent: string,
  index?: number
): string {
  const tagName = sanitizeXmlTag(node.sgClass || mapTagToSgClassName(node.tag));
  const visualChildren = node.children.filter((c) => !c.isMetadata);
  const attrs = buildSgAttributes(node, visualChildren.length, { index });
  const attrStr = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
  if (visualChildren.length === 0) {
    return `${indent}<${tagName}${attrStr} />`;
  }
  const perTagCounts = new Map<string, number>();
  const childLines = visualChildren.map((child) => {
    const childTag = sanitizeXmlTag(child.sgClass || mapTagToSgClassName(child.tag));
    const idx = perTagCounts.get(childTag) ?? 0;
    perTagCounts.set(childTag, idx + 1);
    return formatAppUiNodeXml(child, `${indent}\t`, idx);
  });
  return `${indent}<${tagName}${attrStr}>\n${childLines.join("\n")}\n${indent}</${tagName}>`;
}

export function formatAppUiXml(snapshot: EcpAppUiSnapshot): string {
  const lines = [
    XML_DECLARATION,
    "<app-ui>",
    "\t<status>OK</status>",
    "\t<topscreen>",
    `\t\t<plugin id="${escapeXml(snapshot.app.id)}" name="${escapeXml(snapshot.app.title)}" />`,
    `\t\t<screen type="SGScreen" focused="${String(snapshot.focused)}">`,
    formatAppUiNodeXml(snapshot.root, "\t\t\t"),
    "\t\t</screen>",
    "\t</topscreen>",
    "</app-ui>",
  ];
  return `${lines.join("\n")}\n`;
}

function collectMatchingNodesById(
  node: EcpSerializedNode,
  targetId: string,
  out: EcpSerializedNode[]
): void {
  if (node.id === targetId) {
    out.push(node);
  }
  for (const child of node.children) {
    collectMatchingNodesById(child, targetId, out);
  }
}

export function formatSgNodesXml(snapshot: EcpSgNodesSnapshot): string {
  const lines = [
    XML_DECLARATION,
    "<sgnodes>",
    `\t<timestamp>${snapshot.timestamp}</timestamp>`,
    `\t<channel-id>${escapeXml(snapshot.app.id)}</channel-id>`,
    `\t<channel-title>${escapeXml(snapshot.app.title)}</channel-title>`,
    `\t<channel-version>${escapeXml(snapshot.app.version)}</channel-version>`,
  ];

  if (snapshot.mode === "roots") {
    const rootTag = sanitizeXmlTag(snapshot.root.sgClass || mapTagToSgClassName(snapshot.root.tag));
    const visualChildren = snapshot.root.children.filter((c) => !c.isMetadata);
    const attrs = buildSgAttributes(snapshot.root, visualChildren.length, { sn: 1 });
    lines.push('\t<Root_Nodes node-count="2">');
    lines.push(`\t\t${SGNODES_DEFAULT_TAG}`);
    lines.push(`\t\t<${rootTag} ${attrs.join(" ")} />`);
    lines.push("\t</Root_Nodes>");
  } else if (snapshot.mode === "nodes") {
    const targetId = snapshot.nodeId ?? "";
    const matches: EcpSerializedNode[] = [];
    collectMatchingNodesById(snapshot.root, targetId, matches);
    lines.push(
      `\t<Nodes_Nodes node-id="${escapeXml(targetId)}" node-count="${1 + matches.length}">`
    );
    lines.push(`\t\t${SGNODES_DEFAULT_TAG}`);
    matches.forEach((matchNode, idx) => {
      const tagName = sanitizeXmlTag(matchNode.sgClass || mapTagToSgClassName(matchNode.tag));
      const visualChildren = matchNode.children.filter((c) => !c.isMetadata);
      const attrs = buildSgAttributes(matchNode, visualChildren.length, { sn: idx + 1 });
      lines.push(`\t\t<${tagName} ${attrs.join(" ")} />`);
    });
    lines.push("\t</Nodes_Nodes>");
  } else {
    let seq = 0;
    const renderAll = (node: EcpSerializedNode, indent: string, parentSn?: number): string => {
      const sn = ++seq;
      const tagName = sanitizeXmlTag(node.sgClass || mapTagToSgClassName(node.tag));
      const visualChildren = node.children.filter((c) => !c.isMetadata);
      const attrs = buildSgAttributes(node, visualChildren.length, { sn, psn: parentSn });
      const attrStr = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
      if (node.children.length === 0) {
        return `${indent}<${tagName}${attrStr} />`;
      }
      const childLines = node.children.map((child) => renderAll(child, `${indent}\t`, sn));
      return `${indent}<${tagName}${attrStr}>\n${childLines.join("\n")}\n${indent}</${tagName}>`;
    };
    const renderedTree = renderAll(snapshot.root, "\t\t");
    lines.push(`\t<All_Nodes node-count="${1 + seq}">`);
    lines.push(`\t\t${SGNODES_DEFAULT_TAG}`);
    lines.push(renderedTree);
    lines.push("\t</All_Nodes>");
  }

  lines.push("\t<status>OK</status>");
  lines.push("</sgnodes>");
  return `${lines.join("\n")}\n`;
}

export function formatSgNodesErrorXml(errorMessage: string): string {
  return [
    XML_DECLARATION,
    "<sgnodes>",
    "\t<status>FAILED</status>",
    `\t<error>${escapeXml(errorMessage)}</error>`,
    "</sgnodes>",
    "",
  ].join("\n");
}

export function formatMediaPlayerXml(snapshot: EcpMediaPlayerSnapshot): string {
  const lines = [
    XML_DECLARATION,
    `<player state="${escapeXml(snapshot.state)}" error="${String(snapshot.error)}">`,
    `\t<plugin id="${escapeXml(snapshot.plugin.id)}" name="${escapeXml(snapshot.plugin.name)}" bandwidth="${escapeXml(snapshot.plugin.bandwidth)}" />`,
    `\t<format audio="${escapeXml(snapshot.format.audio)}" video="${escapeXml(snapshot.format.video)}" captions="${escapeXml(snapshot.format.captions)}" drm="${escapeXml(snapshot.format.drm)}" />`,
  ];
  if (typeof snapshot.positionMs === "number") {
    lines.push(`\t<position>${snapshot.positionMs} ms</position>`);
  }
  if (typeof snapshot.durationMs === "number") {
    lines.push(`\t<duration>${snapshot.durationMs} ms</duration>`);
  }
  if (typeof snapshot.isLive === "boolean") {
    lines.push(`\t<is_live>${String(snapshot.isLive)}</is_live>`);
  }
  if (typeof snapshot.durationMs === "number") {
    lines.push(`\t<runtime>${snapshot.durationMs} ms</runtime>`);
  }
  lines.push("</player>");
  return `${lines.join("\n")}\n`;
}

export function formatChanperfXml(channelId: string): string {
  const mem = process.memoryUsage();
  const cpu = process.cpuUsage();
  const utime = Math.floor(cpu.user / 10_000);
  const stime = Math.floor(cpu.system / 10_000);
  return [
    XML_DECLARATION,
    "<chanperf>",
    `\t<timestamp>${Date.now()}</timestamp>`,
    "\t<plugin>",
    "\t\t<cpu-percent>",
    "\t\t\t<duration-seconds>1.000000</duration-seconds>",
    "\t\t\t<user>0.0</user>",
    "\t\t\t<sys>0.0</sys>",
    "\t\t</cpu-percent>",
    "\t\t<proc-stat>",
    `\t\t\t<utime>${utime}</utime>`,
    `\t\t\t<stime>${stime}</stime>`,
    "\t\t\t<cutime>0</cutime>",
    "\t\t\t<cstime>0</cstime>",
    "\t\t\t<minflt>0</minflt>",
    "\t\t\t<majflt>0</majflt>",
    "\t\t\t<cminflt>0</cminflt>",
    "\t\t\t<cmajflt>0</cmajflt>",
    "\t\t\t<starttime>0</starttime>",
    "\t\t\t<state>S</state>",
    "\t\t\t<clk-tck>100</clk-tck>",
    "\t\t</proc-stat>",
    "\t\t<memory>",
    `\t\t\t<used>${mem.rss}</used>`,
    `\t\t\t<res>${mem.rss}</res>`,
    `\t\t\t<anon>${mem.heapUsed}</anon>`,
    "\t\t\t<swap>0</swap>",
    `\t\t\t<file>${mem.external}</file>`,
    "\t\t\t<shared>0</shared>",
    `\t\t\t<limit>${Math.max(mem.rss, 268_435_456)}</limit>`,
    "\t\t</memory>",
    `\t\t<id>${escapeXml(channelId)}</id>`,
    "\t</plugin>",
    "\t<status>OK</status>",
    "</chanperf>",
    "",
  ].join("\n");
}

export function formatBitmapsXml(snapshot: EcpBitmapsSnapshot): string {
  const maxTex = 50_000_000;
  const usedTex = snapshot.bitmaps.reduce((sum, b) => sum + b.size, 0);
  const availTex = Math.max(0, maxTex - usedTex);
  const lines = [
    XML_DECLARATION,
    "<r2d2-bitmaps>",
    `\t<timestamp>${snapshot.timestamp}</timestamp>`,
    `\t<channel-id>${escapeXml(snapshot.channelId)}</channel-id>`,
    "\t<graphics-instances>",
    "\t\t<rographics>",
    "\t\t\t<sytem-memory>",
    "\t\t\t\t<used>0</used>",
    "\t\t\t</sytem-memory>",
    "\t\t\t<texture-memory>",
    `\t\t\t\t<used>${usedTex}</used>`,
    `\t\t\t\t<available>${availTex}</available>`,
    `\t\t\t\t<max>${maxTex}</max>`,
    "\t\t\t</texture-memory>",
  ];
  for (const bmp of snapshot.bitmaps) {
    lines.push(
      "\t\t\t<bitmap>",
      `\t\t\t\t<width>${bmp.width}</width>`,
      `\t\t\t\t<height>${bmp.height}</height>`,
      `\t\t\t\t<bpp>${bmp.bpp}</bpp>`,
      `\t\t\t\t<size>${bmp.size}</size>`,
      `\t\t\t\t<name>${escapeXml(bmp.name)}</name>`,
      "\t\t\t</bitmap>"
    );
  }
  lines.push("\t\t</rographics>", "\t</graphics-instances>", "</r2d2-bitmaps>");
  return `${lines.join("\n")}\n`;
}

export function formatRegistryErrorXml(errorMessage: string): string {
  return [
    XML_DECLARATION,
    "<plugin-registry>",
    "\t<status>FAILED</status>",
    `\t<error>${escapeXml(errorMessage)}</error>`,
    "</plugin-registry>",
    "",
  ].join("\n");
}

export function formatRegistryXml(snapshot: EcpRegistrySnapshot): string {
  const lines = [
    XML_DECLARATION,
    "<plugin-registry>",
    "\t<status>OK</status>",
    formatXmlTagLine("dev-id", snapshot.devId || "rsg-web-dev", "\t"),
    formatXmlTagLine(
      "plugins",
      snapshot.plugins.length > 0 ? snapshot.plugins.join(",") : "dev",
      "\t"
    ),
    formatXmlTagLine("space-available", snapshot.spaceAvailable, "\t"),
  ];

  if (snapshot.sections.length === 0) {
    lines.push("\t<sections />");
  } else {
    lines.push("\t<sections>");
    for (const section of snapshot.sections) {
      lines.push("\t\t<section>");
      lines.push(formatXmlTagLine("name", section.name, "\t\t\t"));
      if (section.items.length === 0) {
        lines.push("\t\t\t<items />");
      } else {
        lines.push("\t\t\t<items>");
        for (const item of section.items) {
          lines.push("\t\t\t\t<item>");
          lines.push(formatXmlTagLine("key", item.key, "\t\t\t\t\t"));
          lines.push(formatXmlTagLine("value", item.value, "\t\t\t\t\t"));
          lines.push("\t\t\t\t</item>");
        }
        lines.push("\t\t\t</items>");
      }
      lines.push("\t\t</section>");
    }
    lines.push("\t</sections>");
  }

  lines.push("</plugin-registry>", "");
  return lines.join("\n");
}

function formatLegacyNodeXml(node: EcpSerializedNode, indent: string): string {
  const tagName = sanitizeXmlTag(node.tag);
  const attrs: string[] = [];
  if (node.id) {
    attrs.push(`id="${escapeXml(node.id)}"`);
  }
  attrs.push(`focused="${String(node.focused)}"`);
  attrs.push(`visible="${String(node.visible)}"`);
  if (node.translation) {
    attrs.push(`translation="[${node.translation[0]},${node.translation[1]}]"`);
  }
  if (typeof node.width === "number") {
    attrs.push(`width="${node.width}"`);
  }
  if (typeof node.height === "number") {
    attrs.push(`height="${node.height}"`);
  }
  if (typeof node.text === "string" && node.text.length > 0) {
    attrs.push(`text="${escapeXml(node.text)}"`);
  }
  const attrStr = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
  if (node.children.length === 0) {
    return `${indent}<${tagName}${attrStr} />`;
  }
  const childLines = node.children.map((child) => formatLegacyNodeXml(child, `${indent}  `));
  return `${indent}<${tagName}${attrStr}>\n${childLines.join("\n")}\n${indent}</${tagName}>`;
}

export function formatScenegraphXml(root: EcpSerializedNode): string {
  const lines = [XML_DECLARATION, "<scenegraph>"];
  if (root.tag === "anchor") {
    for (const child of root.children) {
      lines.push(formatLegacyNodeXml(child, "  "));
    }
  } else {
    lines.push(formatLegacyNodeXml(root, "  "));
  }
  lines.push("</scenegraph>");
  return `${lines.join("\n")}\n`;
}

function wantsJson(req: IncomingMessage, parsedUrl: URL, allowAcceptJson: boolean): boolean {
  if (parsedUrl.searchParams.get("format")?.toLowerCase() === "json") {
    return true;
  }
  if (allowAcceptJson) {
    const accept = req.headers.accept;
    if (typeof accept === "string") {
      return accept.toLowerCase().includes("application/json");
    }
  }
  return false;
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.end(JSON.stringify(payload));
}

function sendXml(res: ServerResponse, statusCode: number, xml: string): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", XML_CONTENT_TYPE);
  res.setHeader("Cache-Control", "no-cache");
  res.end(xml);
}

function sendEmpty(res: ServerResponse, statusCode: number): void {
  res.statusCode = statusCode;
  res.end();
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  if (chunks.length === 0) {
    return null;
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function drainBodyAndCount(req: IncomingMessage): Promise<{
  bytes: number;
  previewText: string;
}> {
  let bytes = 0;
  const previewChunks: Buffer[] = [];
  let previewBytes = 0;
  try {
    for await (const chunk of req) {
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk);
      bytes += buf.length;
      if (previewBytes < 4096) {
        const take = buf.subarray(0, 4096 - previewBytes);
        previewChunks.push(take);
        previewBytes += take.length;
      }
    }
  } catch {
    // Ignore stream errors on aborted/mock requests.
  }
  return {
    bytes,
    previewText: Buffer.concat(previewChunks).toString("utf8"),
  };
}

async function drainBody(req: IncomingMessage): Promise<void> {
  await drainBodyAndCount(req);
}

type MatchedRoute =
  | { kind: "relay-events" }
  | { kind: "relay-reply" }
  | { kind: "relay-screenshot" }
  | { kind: "relay-console" }
  | { kind: "relay-reload" }
  | { kind: "plugin-inspect" }
  | { kind: "plugin-install" }
  | { kind: "pkgs-screenshot"; format: "jpeg" | "png" }
  | { kind: "key"; action: "keypress" | "keydown" | "keyup"; rawKey: string }
  | { kind: "launch"; appId: string }
  | { kind: "input" }
  | { kind: "fwbeacons-track" }
  | { kind: "fwbeacons-untrack" }
  | { kind: "query-device-info" }
  | { kind: "query-apps" }
  | { kind: "query-active-app" }
  | { kind: "query-icon"; appId: string }
  | { kind: "query-app-ui" }
  | { kind: "query-sgnodes"; mode: "all" | "roots" | "nodes" }
  | { kind: "query-media-player" }
  | { kind: "query-chanperf" }
  | { kind: "query-bitmaps" }
  | { kind: "query-tv-channels" }
  | { kind: "query-tv-active-channel" }
  | { kind: "query-fwbeacons" }
  | { kind: "query-graphics-frame-rate" }
  | { kind: "query-registry"; appId: string }
  | { kind: "query-scenegraph" }
  | { kind: "screenshot"; viaPost: boolean }
  | { kind: "query-unknown" };

function matchRoute(
  pathname: string,
  basePath: string,
  relayPath: string,
  devExtensions: boolean,
  pluginInspect: boolean,
  pluginInstall: boolean
): MatchedRoute | null {
  if (pathname === `${relayPath}/events`) {
    return { kind: "relay-events" };
  }
  if (pathname === `${relayPath}/reply`) {
    return { kind: "relay-reply" };
  }
  if (pathname === `${relayPath}/screenshot`) {
    return { kind: "relay-screenshot" };
  }
  if (pathname === `${relayPath}/console`) {
    return { kind: "relay-console" };
  }
  if (pathname === `${relayPath}/reload`) {
    return { kind: "relay-reload" };
  }

  let relPath = pathname;
  if (basePath) {
    if (!pathname.startsWith(`${basePath}/`) && pathname !== basePath) {
      return null;
    }
    relPath = pathname.slice(basePath.length) || "/";
  }

  if (pluginInspect) {
    if (relPath === "/plugin_inspect") {
      return { kind: "plugin-inspect" };
    }
    if (relPath === "/pkgs/dev.jpg" || relPath === "/pkgs/dev.jpeg") {
      return { kind: "pkgs-screenshot", format: "jpeg" };
    }
    if (relPath === "/pkgs/dev.png") {
      return { kind: "pkgs-screenshot", format: "png" };
    }
  }
  if (pluginInstall && relPath === "/plugin_install") {
    return { kind: "plugin-install" };
  }

  if (relPath === "/query/device-info") {
    return { kind: "query-device-info" };
  }
  if (relPath === "/query/apps") {
    return { kind: "query-apps" };
  }
  if (relPath === "/query/active-app") {
    return { kind: "query-active-app" };
  }
  if (relPath === "/query/app-ui") {
    return { kind: "query-app-ui" };
  }
  if (relPath === "/query/sgnodes/all") {
    return { kind: "query-sgnodes", mode: "all" };
  }
  if (relPath === "/query/sgnodes/roots") {
    return { kind: "query-sgnodes", mode: "roots" };
  }
  if (relPath === "/query/sgnodes/nodes") {
    return { kind: "query-sgnodes", mode: "nodes" };
  }
  if (relPath === "/query/media-player") {
    return { kind: "query-media-player" };
  }
  if (relPath === "/query/chanperf") {
    return { kind: "query-chanperf" };
  }
  if (relPath === "/query/r2d2-bitmaps") {
    return { kind: "query-bitmaps" };
  }
  if (relPath === "/query/tv-channels") {
    return { kind: "query-tv-channels" };
  }
  if (relPath === "/query/tv-active-channel") {
    return { kind: "query-tv-active-channel" };
  }
  if (relPath === "/query/fwbeacons") {
    return { kind: "query-fwbeacons" };
  }
  if (relPath === "/query/graphics-frame-rate") {
    return { kind: "query-graphics-frame-rate" };
  }

  const iconMatch = relPath.match(/^\/query\/icon\/([^/]+)$/);
  if (iconMatch) {
    return { kind: "query-icon", appId: decodeURIComponent(iconMatch[1]) };
  }

  const registryMatch = relPath.match(/^\/query\/registry\/([^/]+)$/);
  if (registryMatch) {
    return { kind: "query-registry", appId: decodeURIComponent(registryMatch[1]) };
  }

  if (relPath === "/query/scenegraph") {
    return devExtensions ? { kind: "query-scenegraph" } : { kind: "query-unknown" };
  }
  if (relPath === "/query/screenshot") {
    return devExtensions ? { kind: "screenshot", viaPost: false } : { kind: "query-unknown" };
  }
  if (relPath === "/screenshot") {
    return devExtensions ? { kind: "screenshot", viaPost: true } : { kind: "query-unknown" };
  }

  // Intercept every unknown `/query/*` route so Vite's SPA fallback never returns `index.html`.
  if (relPath === "/query" || relPath.startsWith("/query/")) {
    return { kind: "query-unknown" };
  }

  const keyMatch = relPath.match(/^\/(keypress|keydown|keyup)\/(.*)$/);
  if (keyMatch) {
    return {
      kind: "key",
      action: keyMatch[1] as "keypress" | "keydown" | "keyup",
      rawKey: keyMatch[2],
    };
  }

  const launchMatch = relPath.match(/^\/launch\/([^/]+)$/);
  if (launchMatch) {
    return {
      kind: "launch",
      appId: decodeURIComponent(launchMatch[1]),
    };
  }

  if (relPath === "/input") {
    return { kind: "input" };
  }
  if (relPath === "/fwbeacons/track") {
    return { kind: "fwbeacons-track" };
  }
  if (relPath === "/fwbeacons/untrack") {
    return { kind: "fwbeacons-untrack" };
  }

  return null;
}

function toFwBeaconXmlTag(beaconName: string): string {
  switch (beaconName) {
    case "AppLaunchComplete":
      return "app-launch-complete";
    case "AppDialogInitiate":
      return "app-dialog-initiate";
    case "AppDialogComplete":
      return "app-dialog-complete";
    case "EPGLaunchInitiate":
      return "epg-launch-initiate";
    case "EPGLaunchComplete":
      return "epg-launch-complete";
    default:
      return (
        beaconName
          .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
          .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, "-")
          .replace(/^-+|-+$/g, "") || "app-beacon"
      );
  }
}

export function formatFwBeaconsXml(
  trackingEnabled: boolean,
  timestamp: number,
  snapshot?: EcpFwBeaconsSnapshot
): string {
  if (!trackingEnabled) {
    return [
      XML_DECLARATION,
      "<fwbeacons>",
      "\t<tracking-enabled>false</tracking-enabled>",
      `\t<timestamp>${timestamp}</timestamp>`,
      "\t<status>OK</status>",
      "</fwbeacons>",
      "",
    ].join("\n");
  }

  const pluginId = snapshot?.app.id ?? "dev";
  const pluginTitle = snapshot?.app.title ?? "RSG Web Preview";
  const beacons = snapshot?.beacons ?? [];
  const lines = [
    XML_DECLARATION,
    "<fwbeacons>",
    "\t<tracking-enabled>true</tracking-enabled>",
    formatXmlTagLine("plugin-id", pluginId, "\t"),
    formatXmlTagLine("plugin-title", pluginTitle, "\t"),
    "\t<drop-count>0</drop-count>",
    "\t<interval-drop-count>0</interval-drop-count>",
    `\t<count>${beacons.length}</count>`,
  ];
  // Verified on Roku OS 16.0.4: each recorded beacon wraps `<timestamp>` on an indented child line.
  for (const beacon of beacons) {
    const tag = toFwBeaconXmlTag(beacon.name);
    lines.push(`\t<${tag}>`, `\t\t<timestamp>${beacon.timestamp}</timestamp>`, `\t</${tag}>`);
  }
  lines.push(`\t<timestamp>${timestamp}</timestamp>`, "\t<status>OK</status>", "</fwbeacons>", "");
  return lines.join("\n");
}

function formatServerConsoleLine(input: {
  timestamp: number;
  level: string;
  source: string;
  message: string;
}): string {
  const d = new Date(input.timestamp);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  const ms = String(d.getMilliseconds()).padStart(3, "0");
  if (input.level === "beacon") {
    return `${mm}-${dd} ${hh}:${min}:${ss}.${ms} sdkl [beacon.signal] |${input.message.padEnd(28, "-")}> TimeBase(0 ms)`;
  }
  if (input.level === "console") {
    return `[TS]: ${input.message}`;
  }
  return `${mm}-${dd} ${hh}-${min}-${ss}.${ms} [${input.level.toUpperCase()}] [${input.source || "rsg"}] [1] ${input.message}`;
}

export function createEcpMiddleware(options: RsgEcpOptions = {}): EcpMiddleware {
  const basePath = normalizeBasePath(options.basePath);
  const relayPath = normalizeRelayPath(options.relayPath ?? DEFAULT_ECP_RELAY_PATH);
  const requestTimeoutMs = options.requestTimeoutMs ?? 5_000;
  const devExtensions = options.devExtensions === true;
  const pluginInspect = options.pluginInspect !== false;
  const liveRegistry = options.liveRegistry === true;
  const pluginInstall =
    options.pluginInstall === true || typeof options.onPackageReload === "function";
  const maxConsoleLogs =
    typeof options.maxConsoleLogs === "number" && options.maxConsoleLogs > 0
      ? Math.trunc(options.maxConsoleLogs)
      : 500;

  const clients = new Map<string, ServerResponse>();
  const consoleSseClients = new Map<string, ServerResponse>();
  const consoleLogListeners = new Set<(entry: EcpDevConsoleLogEntry) => void>();
  const consoleLogBuffer: EcpDevConsoleLogEntry[] = [];
  const pending = new Map<string, PendingRelayRequest>();
  let cachedScreenshot: CachedScreenshot | null = null;
  let fwBeaconsTrackingEnabled = false;
  let nextRequestSeq = 1;
  let nextConsoleSeq = 1;

  const recordConsoleLog = (
    raw: Partial<EcpDevConsoleLogEntry> & { message: string }
  ): EcpDevConsoleLogEntry => {
    const timestamp = typeof raw.timestamp === "number" ? raw.timestamp : Date.now();
    const level = typeof raw.level === "string" && raw.level ? raw.level : "console";
    const source = typeof raw.source === "string" && raw.source ? raw.source : "rsg";
    const message = String(raw.message ?? "");
    const entry: EcpDevConsoleLogEntry = {
      seq: nextConsoleSeq++,
      timestamp,
      isoTime: typeof raw.isoTime === "string" ? raw.isoTime : new Date(timestamp).toISOString(),
      level,
      source,
      message,
      formatted:
        typeof raw.formatted === "string" && raw.formatted.length > 0
          ? raw.formatted
          : formatServerConsoleLine({ timestamp, level, source, message }),
    };
    consoleLogBuffer.push(entry);
    if (consoleLogBuffer.length > maxConsoleLogs) {
      consoleLogBuffer.splice(0, consoleLogBuffer.length - maxConsoleLogs);
    }
    const ssePayload = `event: log\ndata: ${JSON.stringify(entry)}\n\n`;
    for (const [id, streamRes] of consoleSseClients.entries()) {
      try {
        streamRes.write(ssePayload);
      } catch {
        consoleSseClients.delete(id);
      }
    }
    for (const listener of consoleLogListeners) {
      try {
        listener(entry);
      } catch {
        // Keep console log listeners isolated.
      }
    }
    return entry;
  };

  const getActiveClient = (): [string, ServerResponse] | null => {
    let latest: [string, ServerResponse] | null = null;
    for (const entry of clients.entries()) {
      latest = entry;
    }
    return latest;
  };

  const sendCommandToBrowser = (
    buildCommand: (requestId: string) => EcpRelayCommand
  ): Promise<EcpRelayReply> => {
    const active = getActiveClient();
    if (!active) {
      return Promise.resolve({
        requestId: "",
        ok: false,
        status: 503,
        error: "No rsg-web preview browser tab is connected to the ECP relay.",
      });
    }

    const [clientId, clientRes] = active;
    const requestId = `ecp-${nextRequestSeq++}-${crypto.randomBytes(4).toString("hex")}`;
    const command = buildCommand(requestId);

    return new Promise<EcpRelayReply>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolve({
          requestId,
          ok: false,
          status: 504,
          error: `Timed out waiting for preview browser tab (${requestTimeoutMs}ms).`,
        });
      }, requestTimeoutMs);

      pending.set(requestId, { resolve, reject, timer });

      try {
        clientRes.write(`event: command\ndata: ${JSON.stringify(command)}\n\n`);
      } catch (err) {
        clearTimeout(timer);
        pending.delete(requestId);
        clients.delete(clientId);
        resolve({
          requestId,
          ok: false,
          status: 503,
          error: `Failed to deliver command to preview browser tab: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    });
  };

  const sendRelayFailure = (res: ServerResponse, reply: EcpRelayReply, fallbackStatus = 503) => {
    const status = reply.status || fallbackStatus;
    if (status === 404 || status === 400) {
      sendEmpty(res, status);
      return;
    }
    sendJson(res, status, { error: reply.error ?? "ECP relay request failed." });
  };

  const middleware = ((req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => {
    const rawUrl = req.url ?? "/";
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl, "http://localhost");
    } catch {
      next();
      return;
    }

    const route = matchRoute(
      parsedUrl.pathname,
      basePath,
      relayPath,
      devExtensions,
      pluginInspect,
      pluginInstall
    );
    if (!route) {
      next();
      return;
    }

    if (!isLoopbackRequest(req)) {
      sendJson(res, 403, {
        error: "rsg-web ECP bridge is strictly restricted to localhost loopback requests.",
      });
      return;
    }

    const method = (req.method ?? "GET").toUpperCase();

    if (route.kind === "relay-events") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method Not Allowed. Use GET." });
        return;
      }
      const clientId = `tab-${crypto.randomBytes(4).toString("hex")}`;
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.write(`event: ready\ndata: ${JSON.stringify({ clientId })}\n\n`);
      clients.set(clientId, res);

      const cleanup = () => {
        clients.delete(clientId);
      };
      req.on?.("close", cleanup);
      res.on?.("close", cleanup);
      return;
    }

    if (route.kind === "relay-reply") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method Not Allowed. Use POST." });
        return;
      }
      void (async () => {
        try {
          const payload = (await readJsonBody(req)) as EcpRelayReply | null;
          if (!payload || typeof payload.requestId !== "string") {
            sendJson(res, 400, { error: "Invalid ECP relay reply payload." });
            return;
          }
          const waiter = pending.get(payload.requestId);
          if (waiter) {
            clearTimeout(waiter.timer);
            pending.delete(payload.requestId);
            waiter.resolve(payload);
          }
          res.statusCode = 204;
          res.end();
        } catch {
          sendJson(res, 400, { error: "Malformed JSON in ECP relay reply." });
        }
      })();
      return;
    }

    if (route.kind === "relay-screenshot") {
      if (method !== "GET" && method !== "POST") {
        sendJson(res, 405, { error: "Method Not Allowed. Use GET or POST." });
        return;
      }
      const rawFmt = parsedUrl.searchParams.get("format")?.toLowerCase();
      const format: EcpScreenshotFormat | undefined =
        rawFmt === "jpeg" || rawFmt === "jpg"
          ? "jpeg"
          : rawFmt === "png"
            ? "png"
            : rawFmt === "svg"
              ? "svg"
              : undefined;
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "screenshot",
        format,
      })).then((reply) => {
        if (!reply.ok || !reply.bodyBase64) {
          sendJson(res, reply.status || 501, {
            error: reply.error ?? "Screenshot capture is unavailable.",
          });
          return;
        }
        const binary = Buffer.from(reply.bodyBase64, "base64");
        const contentType = reply.contentType ?? "application/octet-stream";
        cachedScreenshot = { bytes: binary, contentType };
        res.statusCode = 200;
        res.setHeader("Content-Type", contentType);
        res.setHeader("Cache-Control", "no-cache");
        res.end(binary);
      });
      return;
    }

    if (route.kind === "relay-console") {
      if (method === "POST") {
        void (async () => {
          try {
            const payload = await readJsonBody(req);
            if (!payload || typeof payload !== "object") {
              sendJson(res, 400, { error: "Invalid console log payload." });
              return;
            }
            const items = Array.isArray(payload) ? payload : [payload];
            const recorded: EcpDevConsoleLogEntry[] = [];
            for (const item of items) {
              if (item && typeof item === "object" && "message" in item) {
                recorded.push(
                  recordConsoleLog(item as Partial<EcpDevConsoleLogEntry> & { message: string })
                );
              }
            }
            res.statusCode = 204;
            res.end();
          } catch {
            sendJson(res, 400, { error: "Malformed JSON in console log payload." });
          }
        })();
        return;
      }
      if (method === "DELETE") {
        consoleLogBuffer.length = 0;
        res.statusCode = 204;
        res.end();
        return;
      }
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method Not Allowed. Use GET, POST, or DELETE." });
        return;
      }

      const rawSince = parsedUrl.searchParams.get("since");
      const sinceSeq = rawSince !== null ? Number(rawSince) : undefined;
      const levelFilter = parsedUrl.searchParams.get("level")?.toLowerCase();
      const filtered = consoleLogBuffer.filter((entry) => {
        if (typeof sinceSeq === "number" && Number.isFinite(sinceSeq) && entry.seq <= sinceSeq) {
          return false;
        }
        if (levelFilter && entry.level.toLowerCase() !== levelFilter) {
          return false;
        }
        return true;
      });

      const acceptHeader = typeof req.headers.accept === "string" ? req.headers.accept.toLowerCase() : "";
      const streamParam = parsedUrl.searchParams.get("stream")?.toLowerCase();
      const wantsStream =
        streamParam === "1" || streamParam === "true" || acceptHeader.includes("text/event-stream");

      if (wantsStream) {
        const subId = `console-${crypto.randomBytes(4).toString("hex")}`;
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.write(`event: ready\ndata: ${JSON.stringify({ streamId: subId })}\n\n`);
        for (const entry of filtered) {
          res.write(`event: log\ndata: ${JSON.stringify(entry)}\n\n`);
        }
        consoleSseClients.set(subId, res);
        const cleanup = () => {
          consoleSseClients.delete(subId);
        };
        req.on?.("close", cleanup);
        res.on?.("close", cleanup);
        return;
      }

      if (parsedUrl.searchParams.get("format")?.toLowerCase() === "text") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.end(filtered.map((entry) => entry.formatted).join("\n") + (filtered.length > 0 ? "\n" : ""));
        return;
      }

      sendJson(res, 200, {
        logs: filtered,
        total: filtered.length,
        latestSeq: consoleLogBuffer.length > 0 ? consoleLogBuffer[consoleLogBuffer.length - 1].seq : 0,
      });
      return;
    }

    if (route.kind === "relay-reload") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method Not Allowed. Use POST." });
        return;
      }
      void (async () => {
        let bodyObj: { clearRegistry?: boolean; reason?: string } = {};
        try {
          const parsed = await readJsonBody(req);
          if (parsed && typeof parsed === "object") {
            bodyObj = parsed as { clearRegistry?: boolean; reason?: string };
          }
        } catch {
          // Allow empty or non-JSON body on reload hook.
        }
        const clearRegistry =
          bodyObj.clearRegistry === true ||
          parsedUrl.searchParams.get("clearRegistry") === "true" ||
          parsedUrl.searchParams.get("clearRegistry") === "1";
        const reason = bodyObj.reason ?? parsedUrl.searchParams.get("reason") ?? "reload";

        if (options.onPackageReload) {
          await options.onPackageReload({
            bytesReceived: 0,
            clearRegistry,
            action: reason,
          });
        }
        cachedScreenshot = null;
        if (clients.size === 0) {
          sendJson(res, 200, { ok: true, reloaded: true, connectedTabs: 0, clearRegistry, reason });
          return;
        }
        const reply = await sendCommandToBrowser((requestId) => ({
          requestId,
          type: "reload",
          reason,
          clearRegistry,
        }));
        if (!reply.ok) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        sendJson(res, 200, {
          ok: true,
          reloaded: true,
          connectedTabs: clients.size,
          clearRegistry,
          reason,
          ...(reply.body && typeof reply.body === "object" ? reply.body : {}),
        });
      })();
      return;
    }

    if (route.kind === "plugin-install") {
      if (method === "GET") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.end(
          '<!doctype html><html><body><h1>rsg-web Mock Package Installer</h1><form method="POST" action="/plugin_install" enctype="multipart/form-data"><input type="file" name="archive" /><button type="submit" name="mysubmit" value="Install">Install</button></form></body></html>\n'
        );
        return;
      }
      if (method !== "POST") {
        sendEmpty(res, 404);
        return;
      }
      void (async () => {
        const { bytes, previewText } = await drainBodyAndCount(req);
        const isDelete = /mysubmit["']?[\r\n\s=]+Delete/i.test(previewText);
        const clearRegistry =
          isDelete ||
          parsedUrl.searchParams.get("clearRegistry") === "true" ||
          parsedUrl.searchParams.get("clearRegistry") === "1";
        const action = isDelete ? "Delete" : "Install";

        if (options.onPackageReload) {
          await options.onPackageReload({
            bytesReceived: bytes,
            clearRegistry,
            action,
          });
        }
        cachedScreenshot = null;
        if (clients.size > 0) {
          await sendCommandToBrowser((requestId) => ({
            requestId,
            type: "reload",
            reason: `plugin_install:${action}`,
            clearRegistry,
          }));
        }

        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, {
            ok: true,
            status: "Install Success.",
            action,
            bytesReceived: bytes,
            clearRegistry,
          });
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.end(
          `<!doctype html><html><body><font color="red">Application Received: ${bytes} bytes stored.</font><font color="red">Install Success.</font></body></html>\n`
        );
      })();
      return;
    }

    if (route.kind === "plugin-inspect") {
      if (method === "GET") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.end(
          '<!doctype html><html><body><h1>rsg-web Plugin Inspector</h1><form method="POST" action="/plugin_inspect"><button type="submit" name="mysubmit" value="Screenshot">Screenshot</button></form></body></html>\n'
        );
        return;
      }
      if (method !== "POST") {
        sendEmpty(res, 404);
        return;
      }
      void (async () => {
        await drainBody(req);
        const reply = await sendCommandToBrowser((requestId) => ({
          requestId,
          type: "screenshot",
          format: "jpeg",
        }));
        if (!reply.ok || !reply.bodyBase64) {
          sendRelayFailure(res, reply, 501);
          return;
        }
        const binary = Buffer.from(reply.bodyBase64, "base64");
        const contentType = reply.contentType ?? "image/jpeg";
        cachedScreenshot = { bytes: binary, contentType };
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.end(
          '<!doctype html><html><body><img src="pkgs/dev.jpg" alt="rsg-web screenshot" /></body></html>\n'
        );
      })();
      return;
    }

    if (route.kind === "pkgs-screenshot") {
      if (method !== "GET") {
        sendEmpty(res, 404);
        return;
      }
      if (cachedScreenshot) {
        res.statusCode = 200;
        res.setHeader("Content-Type", cachedScreenshot.contentType);
        res.setHeader("Cache-Control", "no-cache");
        res.end(cachedScreenshot.bytes);
        return;
      }
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "screenshot",
        format: route.format,
      })).then((reply) => {
        if (!reply.ok || !reply.bodyBase64) {
          sendRelayFailure(res, reply, 501);
          return;
        }
        const binary = Buffer.from(reply.bodyBase64, "base64");
        const contentType = reply.contentType ?? (route.format === "jpeg" ? "image/jpeg" : "image/png");
        cachedScreenshot = { bytes: binary, contentType };
        res.statusCode = 200;
        res.setHeader("Content-Type", contentType);
        res.setHeader("Cache-Control", "no-cache");
        res.end(binary);
      });
      return;
    }

    if (route.kind === "query-unknown") {
      sendEmpty(res, 404);
      return;
    }

    if (route.kind === "key") {
      if (method !== "POST") {
        sendEmpty(res, 404);
        return;
      }
      const remoteKey = mapEcpKeyToRemoteKey(route.rawKey);
      if (!remoteKey) {
        sendEmpty(res, 400);
        return;
      }
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: route.action,
        ecpKey: route.rawKey,
        key: remoteKey,
      })).then((reply) => {
        if (!reply.ok) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, reply.body ?? { ok: true, key: remoteKey });
        } else {
          sendEmpty(res, 200);
        }
      });
      return;
    }

    if (route.kind === "launch") {
      if (method !== "POST") {
        sendEmpty(res, 404);
        return;
      }
      const params: Record<string, string> = {};
      parsedUrl.searchParams.forEach((value, key) => {
        params[key] = value;
      });
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "launch",
        appId: route.appId,
        params,
      })).then((reply) => {
        if (!reply.ok) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, reply.body ?? { ok: true, appId: route.appId, params });
        } else {
          sendEmpty(res, 200);
        }
      });
      return;
    }

    if (route.kind === "input") {
      if (method !== "POST") {
        sendEmpty(res, 404);
        return;
      }
      const params: Record<string, string> = {};
      parsedUrl.searchParams.forEach((value, key) => {
        params[key] = value;
      });
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "input",
        params,
      })).then((reply) => {
        if (!reply.ok) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, reply.body ?? { ok: true, params });
        } else {
          sendEmpty(res, 200);
        }
      });
      return;
    }

    if (route.kind === "fwbeacons-track" || route.kind === "fwbeacons-untrack") {
      if (method !== "POST") {
        sendEmpty(res, 404);
        return;
      }
      fwBeaconsTrackingEnabled = route.kind === "fwbeacons-track";
      if (wantsJson(req, parsedUrl, devExtensions)) {
        sendJson(res, 200, {
          trackingEnabled: fwBeaconsTrackingEnabled,
          status: "OK",
        });
      } else {
        sendXml(
          res,
          200,
          [
            XML_DECLARATION,
            "<fwbeacons>",
            `\t<tracking-enabled>${fwBeaconsTrackingEnabled ? "true" : "false"}</tracking-enabled>`,
            "\t<status>OK</status>",
            "</fwbeacons>",
            "",
          ].join("\n")
        );
      }
      return;
    }

    // All `/query/*` routes accept GET only; wrong HTTP methods return 404 empty body on hardware.
    if (route.kind !== "screenshot" && method !== "GET") {
      sendEmpty(res, 404);
      return;
    }

    if (route.kind === "query-device-info") {
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-device-info",
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        const info = reply.body as EcpDeviceInfoSnapshot;
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, info);
        } else {
          sendXml(res, 200, formatDeviceInfoXml(info));
        }
      });
      return;
    }

    if (route.kind === "query-apps") {
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-apps",
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        const apps = reply.body as EcpActiveAppSnapshot[];
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, apps);
        } else {
          sendXml(res, 200, formatAppsXml(apps));
        }
      });
      return;
    }

    if (route.kind === "query-active-app") {
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-active-app",
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        const app = reply.body as EcpActiveAppSnapshot;
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, app);
        } else {
          sendXml(res, 200, formatActiveAppXml(app));
        }
      });
      return;
    }

    if (route.kind === "query-icon") {
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-icon",
        appId: route.appId,
      })).then((reply) => {
        if (!reply.ok || !reply.bodyBase64) {
          sendRelayFailure(res, reply, 404);
          return;
        }
        const isDefault =
          Boolean(reply.body && typeof reply.body === "object" && (reply.body as { isDefault?: boolean }).isDefault);
        if (isDefault && options.appIconPath) {
          const manifestIcon = readManifestIcon(options.appIconPath);
          if (manifestIcon) {
            res.statusCode = 200;
            res.setHeader("Content-Type", manifestIcon.contentType);
            res.setHeader("Cache-Control", "no-cache");
            res.end(manifestIcon.bytes);
            return;
          }
        }
        const binary = Buffer.from(reply.bodyBase64, "base64");
        res.statusCode = 200;
        res.setHeader("Content-Type", reply.contentType ?? "image/png");
        res.setHeader("Cache-Control", "no-cache");
        res.end(binary);
      });
      return;
    }

    if (route.kind === "query-app-ui") {
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-app-ui",
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        const snapshot = reply.body as EcpAppUiSnapshot;
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, snapshot);
        } else {
          sendXml(res, 200, formatAppUiXml(snapshot));
        }
      });
      return;
    }

    if (route.kind === "query-sgnodes") {
      if (route.mode === "nodes") {
        const nodeId = parsedUrl.searchParams.get("node-id");
        if (!nodeId) {
          if (wantsJson(req, parsedUrl, devExtensions)) {
            sendJson(res, 202, { status: "FAILED", error: "node-id required" });
          } else {
            sendXml(res, 202, formatSgNodesErrorXml("node-id required"));
          }
          return;
        }
      }
      const nodeId = parsedUrl.searchParams.get("node-id") ?? undefined;
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-sgnodes",
        mode: route.mode,
        nodeId,
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        const snapshot = reply.body as EcpSgNodesSnapshot;
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, snapshot);
        } else {
          sendXml(res, 200, formatSgNodesXml(snapshot));
        }
      });
      return;
    }

    if (route.kind === "query-media-player") {
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-media-player",
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        const snapshot = reply.body as EcpMediaPlayerSnapshot;
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, snapshot);
        } else {
          sendXml(res, 200, formatMediaPlayerXml(snapshot));
        }
      });
      return;
    }

    if (route.kind === "query-chanperf") {
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-active-app",
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        const app = reply.body as EcpActiveAppSnapshot;
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, {
            timestamp: Date.now(),
            id: app.id,
            memory: process.memoryUsage(),
            status: "OK",
          });
        } else {
          sendXml(res, 200, formatChanperfXml(app.id));
        }
      });
      return;
    }

    if (route.kind === "query-bitmaps") {
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-bitmaps",
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        const snapshot = reply.body as EcpBitmapsSnapshot;
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, snapshot);
        } else {
          sendXml(res, 200, formatBitmapsXml(snapshot));
        }
      });
      return;
    }

    if (route.kind === "query-tv-channels") {
      if (wantsJson(req, parsedUrl, devExtensions)) {
        sendJson(res, 200, { channels: [] });
      } else {
        sendXml(res, 200, `${XML_DECLARATION}\n<tv-channels />\n`);
      }
      return;
    }

    if (route.kind === "query-tv-active-channel") {
      if (wantsJson(req, parsedUrl, devExtensions)) {
        sendJson(res, 200, { channel: null });
      } else {
        sendXml(res, 200, `${XML_DECLARATION}\n<tv-channel>\n\t<channel />\n</tv-channel>\n`);
      }
      return;
    }

    if (route.kind === "query-fwbeacons") {
      const timestamp = Date.now();
      if (!fwBeaconsTrackingEnabled) {
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, { trackingEnabled: false, timestamp, status: "OK" });
        } else {
          sendXml(res, 200, formatFwBeaconsXml(false, timestamp));
        }
        return;
      }

      if (clients.size === 0) {
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, {
            trackingEnabled: true,
            pluginId: "dev",
            pluginTitle: "RSG Web Preview",
            dropCount: 0,
            intervalDropCount: 0,
            count: 0,
            beacons: [],
            timestamp,
            status: "OK",
          });
        } else {
          sendXml(res, 200, formatFwBeaconsXml(true, timestamp));
        }
        return;
      }

      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-fwbeacons",
      })).then((reply) => {
        const snapshot = reply.ok && reply.body ? (reply.body as EcpFwBeaconsSnapshot) : undefined;
        const now = snapshot?.timestamp ?? Date.now();
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, {
            trackingEnabled: true,
            pluginId: snapshot?.app.id ?? "dev",
            pluginTitle: snapshot?.app.title ?? "RSG Web Preview",
            dropCount: 0,
            intervalDropCount: 0,
            count: snapshot?.beacons.length ?? 0,
            beacons: snapshot?.beacons ?? [],
            timestamp: now,
            status: "OK",
          });
        } else {
          sendXml(res, 200, formatFwBeaconsXml(true, now, snapshot));
        }
      });
      return;
    }

    if (route.kind === "query-graphics-frame-rate") {
      const timestamp = Date.now();
      if (wantsJson(req, parsedUrl, devExtensions)) {
        sendJson(res, 200, { fps: 60, timestamp, status: "OK" });
      } else {
        sendXml(
          res,
          200,
          [
            XML_DECLARATION,
            "<graphics-frame-rate>",
            "\t<fps>60.000000</fps>",
            `\t<timestamp>${timestamp}</timestamp>`,
            "\t<status>OK</status>",
            "</graphics-frame-rate>",
            "",
          ].join("\n")
        );
      }
      return;
    }

    if (route.kind === "query-registry") {
      const liveQueryParam = parsedUrl.searchParams.get("live")?.toLowerCase();
      const useLiveRegistry =
        liveRegistry || (devExtensions && (liveQueryParam === "1" || liveQueryParam === "true"));

      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-registry",
        appId: route.appId,
        live: useLiveRegistry,
      })).then((reply) => {
        if (!reply.ok) {
          sendRelayFailure(res, reply, 404);
          return;
        }
        const status = reply.status || (useLiveRegistry ? 200 : 202);
        if (status === 200 && reply.body && (reply.body as { status?: string }).status === "OK") {
          const snapshot = reply.body as EcpRegistrySnapshot;
          if (wantsJson(req, parsedUrl, devExtensions)) {
            sendJson(res, 200, snapshot);
          } else {
            sendXml(res, 200, formatRegistryXml(snapshot));
          }
          return;
        }
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, status, reply.body ?? { status: "FAILED", error: "Device not keyed" });
        } else {
          const errMsg =
            (reply.body as { error?: string } | undefined)?.error ?? "Device not keyed";
          sendXml(res, status, formatRegistryErrorXml(errMsg));
        }
      });
      return;
    }

    if (route.kind === "query-scenegraph") {
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-scenegraph",
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendRelayFailure(res, reply, 503);
          return;
        }
        const tree = reply.body as EcpSerializedNode;
        if (wantsJson(req, parsedUrl, devExtensions)) {
          sendJson(res, 200, tree);
        } else {
          sendXml(res, 200, formatScenegraphXml(tree));
        }
      });
      return;
    }

    if (route.kind === "screenshot") {
      const expectedMethod = route.viaPost ? "POST" : "GET";
      if (method !== expectedMethod) {
        sendEmpty(res, 404);
        return;
      }
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "screenshot",
      })).then((reply) => {
        if (!reply.ok || !reply.bodyBase64) {
          sendJson(res, reply.status || 501, {
            error: reply.error ?? "Screenshot capture is unavailable.",
          });
          return;
        }
        const binary = Buffer.from(reply.bodyBase64, "base64");
        res.statusCode = 200;
        res.setHeader("Content-Type", reply.contentType ?? "application/octet-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.end(binary);
      });
    }
  }) as EcpMiddleware;

  middleware.getConnectedClientCount = () => clients.size;

  middleware.emitConsoleLog = recordConsoleLog;

  middleware.getConsoleLogs = (sinceSeq?: number) => {
    if (typeof sinceSeq === "number" && Number.isFinite(sinceSeq)) {
      return consoleLogBuffer.filter((entry) => entry.seq > sinceSeq).map((entry) => ({ ...entry }));
    }
    return consoleLogBuffer.map((entry) => ({ ...entry }));
  };

  middleware.clearConsoleLogs = () => {
    consoleLogBuffer.length = 0;
  };

  middleware.subscribeConsoleLogs = (listener: (entry: EcpDevConsoleLogEntry) => void) => {
    consoleLogListeners.add(listener);
    return () => {
      consoleLogListeners.delete(listener);
    };
  };

  middleware.close = () => {
    for (const [id, waiter] of pending.entries()) {
      clearTimeout(waiter.timer);
      waiter.resolve({
        requestId: id,
        ok: false,
        status: 503,
        error: "ECP bridge closed.",
      });
    }
    pending.clear();
    for (const clientRes of clients.values()) {
      try {
        clientRes.end();
      } catch {
        // Ignore already-closed client streams.
      }
    }
    clients.clear();
    for (const streamRes of consoleSseClients.values()) {
      try {
        streamRes.end();
      } catch {
        // Ignore already-closed console SSE streams.
      }
    }
    consoleSseClients.clear();
    consoleLogListeners.clear();
    cachedScreenshot = null;
  };

  return middleware;
}

/**
 * Starts a strictly `127.0.0.1`-only raw TCP dev-console server (mirroring port `8085`)
 * that replays recent buffered entries and streams live formatted console lines to connected
 * external automation drivers.
 */
export async function startDevConsoleTcpServer(
  middleware: EcpMiddleware,
  port: number
): Promise<DedicatedConsoleServer> {
  const sockets = new Set<net.Socket>();
  const unsubscribe = middleware.subscribeConsoleLogs((entry) => {
    const line = `${entry.formatted}\r\n`;
    for (const socket of sockets) {
      try {
        socket.write(line);
      } catch {
        sockets.delete(socket);
      }
    }
  });

  const server = net.createServer((socket) => {
    sockets.add(socket);
    for (const entry of middleware.getConsoleLogs()) {
      try {
        socket.write(`${entry.formatted}\r\n`);
      } catch {
        break;
      }
    }
    const cleanup = () => {
      sockets.delete(socket);
    };
    socket.on("close", cleanup);
    socket.on("error", cleanup);
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });

  const addr = server.address();
  const actualPort = addr && typeof addr === "object" ? addr.port : port;
  let closed = false;

  return {
    server,
    host: "127.0.0.1",
    port: actualPort,
    close: () => {
      if (closed) {
        return Promise.resolve();
      }
      closed = true;
      unsubscribe();
      for (const socket of sockets) {
        try {
          socket.destroy();
        } catch {
          // Ignore socket close errors.
        }
      }
      sockets.clear();
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

export async function startDedicatedEcpServer(
  middleware: EcpMiddleware,
  port: number
): Promise<DedicatedEcpServer> {
  const server = http.createServer((req, res) => {
    middleware(req, res, (err) => {
      if (err) {
        res.statusCode = 500;
        res.end();
        return;
      }
      res.statusCode = 404;
      res.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    // Strictly bind loopback only so the local ECP control bridge is never exposed on LAN.
    server.listen(port, "127.0.0.1");
  });

  const addr = server.address();
  const actualPort = addr && typeof addr === "object" ? addr.port : port;
  const url = `http://127.0.0.1:${actualPort}`;
  let closed = false;

  return {
    server,
    port: actualPort,
    url,
    close: () => {
      if (closed) {
        return Promise.resolve();
      }
      closed = true;
      return new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
    },
  };
}
