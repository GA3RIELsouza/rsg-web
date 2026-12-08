import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import {
  DEFAULT_ECP_RELAY_PATH,
  mapEcpKeyToRemoteKey,
  normalizeRelayPath,
  type EcpActiveAppSnapshot,
  type EcpDeviceInfoSnapshot,
  type EcpRelayCommand,
  type EcpRelayReply,
  type EcpSerializedNode,
} from "./client.js";

export interface RsgEcpOptions {
  /** Optional URL prefix for ECP endpoints (default: "" so `/keypress/:key`, `/query/device-info`, etc. live at root). */
  basePath?: string;
  /** Internal SSE/POST relay prefix used by `attachEcpBridge()` (default: "/__rsg_ecp"). */
  relayPath?: string;
  /** Maximum milliseconds to wait for the browser tab to reply to an ECP command (default: 5000). */
  requestTimeoutMs?: number;
}

export interface EcpMiddleware {
  (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void): void;
  getConnectedClientCount: () => number;
  close: () => void;
}

interface PendingRelayRequest {
  resolve: (reply: EcpRelayReply) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const IPV4_LOOPBACK_RE = /^127(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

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

export function formatDeviceInfoXml(info: EcpDeviceInfoSnapshot): string {
  const fields: Array<[string, string | number | boolean]> = [
    ["udn", info.udn],
    ["serial-number", info.serialNumber],
    ["device-id", info.deviceId],
    ["vendor-name", info.vendorName],
    ["model-name", info.modelName],
    ["model-number", info.modelNumber],
    ["model-region", info.modelRegion],
    ["friendly-device-name", info.friendlyDeviceName],
    ["friendly-model-name", info.friendlyModelName],
    ["user-device-name", info.userDeviceName],
    ["software-version", info.softwareVersion],
    ["software-build", info.softwareBuild],
    ["ui-resolution", info.uiResolution],
    ["video-mode", info.videoMode],
    ["display-width", info.displayWidth],
    ["display-height", info.displayHeight],
    ["graphics-platform", info.graphicsPlatform],
    ["locale", info.locale],
    ["country", info.country],
    ["time-zone", info.timezone],
    ["developer-enabled", info.developerEnabled],
  ];

  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', "<device-info>"];
  for (const [key, val] of fields) {
    lines.push(`  <${key}>${escapeXml(String(val))}</${key}>`);
  }
  lines.push("</device-info>");
  return `${lines.join("\n")}\n`;
}

export function formatActiveAppXml(app: EcpActiveAppSnapshot): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<active-app>",
    `  <app id="${escapeXml(app.id)}" type="${escapeXml(app.type)}" version="${escapeXml(app.version)}">${escapeXml(app.title)}</app>`,
    "</active-app>",
    "",
  ].join("\n");
}

function formatNodeXml(node: EcpSerializedNode, indent: string): string {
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
  const childLines = node.children.map((child) => formatNodeXml(child, `${indent}  `));
  return `${indent}<${tagName}${attrStr}>\n${childLines.join("\n")}\n${indent}</${tagName}>`;
}

export function formatScenegraphXml(root: EcpSerializedNode): string {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', "<scenegraph>"];
  if (root.tag === "anchor") {
    for (const child of root.children) {
      lines.push(formatNodeXml(child, "  "));
    }
  } else {
    lines.push(formatNodeXml(root, "  "));
  }
  lines.push("</scenegraph>");
  return `${lines.join("\n")}\n`;
}

function wantsJson(req: IncomingMessage, parsedUrl: URL): boolean {
  if (parsedUrl.searchParams.get("format")?.toLowerCase() === "json") {
    return true;
  }
  const accept = req.headers.accept;
  if (typeof accept === "string") {
    return accept.toLowerCase().includes("application/json");
  }
  return false;
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function sendXml(res: ServerResponse, statusCode: number, xml: string): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.end(xml);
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

type MatchedRoute =
  | { kind: "relay-events" }
  | { kind: "relay-reply" }
  | { kind: "key"; action: "keypress" | "keydown" | "keyup"; rawKey: string }
  | { kind: "launch"; appId: string }
  | { kind: "query-device-info" }
  | { kind: "query-active-app" }
  | { kind: "query-scenegraph" }
  | { kind: "screenshot"; viaPost: boolean };

function matchRoute(
  pathname: string,
  basePath: string,
  relayPath: string
): MatchedRoute | null {
  if (pathname === `${relayPath}/events`) {
    return { kind: "relay-events" };
  }
  if (pathname === `${relayPath}/reply`) {
    return { kind: "relay-reply" };
  }

  let relPath = pathname;
  if (basePath) {
    if (!pathname.startsWith(`${basePath}/`) && pathname !== basePath) {
      return null;
    }
    relPath = pathname.slice(basePath.length) || "/";
  }

  if (relPath === "/query/device-info") {
    return { kind: "query-device-info" };
  }
  if (relPath === "/query/active-app") {
    return { kind: "query-active-app" };
  }
  if (relPath === "/query/scenegraph") {
    return { kind: "query-scenegraph" };
  }
  if (relPath === "/query/screenshot") {
    return { kind: "screenshot", viaPost: false };
  }
  if (relPath === "/screenshot") {
    return { kind: "screenshot", viaPost: true };
  }

  const keyMatch = relPath.match(/^\/(keypress|keydown|keyup)\/(.+)$/);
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

  return null;
}

export function createEcpMiddleware(options: RsgEcpOptions = {}): EcpMiddleware {
  const basePath = normalizeBasePath(options.basePath);
  const relayPath = normalizeRelayPath(options.relayPath ?? DEFAULT_ECP_RELAY_PATH);
  const requestTimeoutMs = options.requestTimeoutMs ?? 5_000;

  const clients = new Map<string, ServerResponse>();
  const pending = new Map<string, PendingRelayRequest>();
  let nextRequestSeq = 1;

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

  const middleware = ((req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => {
    const rawUrl = req.url ?? "/";
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl, "http://localhost");
    } catch {
      next();
      return;
    }

    const route = matchRoute(parsedUrl.pathname, basePath, relayPath);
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

    if (route.kind === "key") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method Not Allowed. Use POST." });
        return;
      }
      const remoteKey = mapEcpKeyToRemoteKey(route.rawKey);
      if (!remoteKey) {
        sendJson(res, 400, { error: `Unsupported ECP key "${route.rawKey}".` });
        return;
      }
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: route.action,
        ecpKey: route.rawKey,
        key: remoteKey,
      })).then((reply) => {
        if (!reply.ok) {
          sendJson(res, reply.status || 503, { error: reply.error ?? "ECP key dispatch failed." });
          return;
        }
        if (wantsJson(req, parsedUrl)) {
          sendJson(res, 200, reply.body ?? { ok: true, key: remoteKey });
        } else {
          res.statusCode = 200;
          res.end();
        }
      });
      return;
    }

    if (route.kind === "launch") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method Not Allowed. Use POST." });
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
          sendJson(res, reply.status || 503, { error: reply.error ?? "ECP launch failed." });
          return;
        }
        if (wantsJson(req, parsedUrl)) {
          sendJson(res, 200, reply.body ?? { ok: true, appId: route.appId, params });
        } else {
          res.statusCode = 200;
          res.end();
        }
      });
      return;
    }

    if (route.kind === "query-device-info") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method Not Allowed. Use GET." });
        return;
      }
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-device-info",
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendJson(res, reply.status || 503, {
            error: reply.error ?? "Failed to query device-info.",
          });
          return;
        }
        const info = reply.body as EcpDeviceInfoSnapshot;
        if (wantsJson(req, parsedUrl)) {
          sendJson(res, 200, info);
        } else {
          sendXml(res, 200, formatDeviceInfoXml(info));
        }
      });
      return;
    }

    if (route.kind === "query-active-app") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method Not Allowed. Use GET." });
        return;
      }
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-active-app",
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendJson(res, reply.status || 503, {
            error: reply.error ?? "Failed to query active-app.",
          });
          return;
        }
        const app = reply.body as EcpActiveAppSnapshot;
        if (wantsJson(req, parsedUrl)) {
          sendJson(res, 200, app);
        } else {
          sendXml(res, 200, formatActiveAppXml(app));
        }
      });
      return;
    }

    if (route.kind === "query-scenegraph") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method Not Allowed. Use GET." });
        return;
      }
      void sendCommandToBrowser((requestId) => ({
        requestId,
        type: "query-scenegraph",
      })).then((reply) => {
        if (!reply.ok || !reply.body) {
          sendJson(res, reply.status || 503, {
            error: reply.error ?? "Failed to query scenegraph.",
          });
          return;
        }
        const tree = reply.body as EcpSerializedNode;
        if (wantsJson(req, parsedUrl)) {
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
        sendJson(res, 405, { error: `Method Not Allowed. Use ${expectedMethod}.` });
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
        res.end(binary);
      });
    }
  }) as EcpMiddleware;

  middleware.getConnectedClientCount = () => clients.size;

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
  };

  return middleware;
}
