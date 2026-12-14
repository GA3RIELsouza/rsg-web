import { resolveAssetUrl } from "./assets.js";
import { parseRsgColor } from "./color.js";
import type { HostNode } from "./nodes.js";

const DEFAULT_SPINNER_SIZE = 120;
const styledDocs = new WeakSet<Document>();

function ensureSpinnerStylesheet(doc: Document): void {
  if (styledDocs.has(doc)) {
    return;
  }
  styledDocs.add(doc);
  const style = doc.createElement("style");
  style.dataset.rsgSpinnerStyles = "";
  style.textContent = [
    "@keyframes rsg-spin-cw { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }",
    "@keyframes rsg-spin-ccw { from { transform: rotate(0deg); } to { transform: rotate(-360deg); } }",
  ].join("\n");
  (doc.head ?? doc.documentElement).appendChild(style);
}

function isOpaqueWhite(cssColor: string | undefined): boolean {
  if (!cssColor) {
    return true;
  }
  const upper = cssColor.toUpperCase();
  return upper === "#FFFFFF" || upper === "#FFFFFFFF" || upper === "#FFF";
}

function asHostNode(value: unknown): HostNode | null {
  if (value && typeof value === "object" && "props" in value && "ref" in value) {
    return value as HostNode;
  }
  return null;
}

export function syncBusySpinnerNode(node: HostNode, pkgBaseUrl: string): void {
  const el = node.element;
  if (!el) {
    return;
  }

  const doc = el.ownerDocument;
  ensureSpinnerStylesheet(doc);

  const { props } = node;
  const posterNode = asHostNode(props.poster);

  const rawWidth =
    typeof props.width === "number" && props.width > 0
      ? props.width
      : typeof posterNode?.props.width === "number" && posterNode.props.width > 0
        ? posterNode.props.width
        : DEFAULT_SPINNER_SIZE;
  const rawHeight =
    typeof props.height === "number" && props.height > 0
      ? props.height
      : typeof posterNode?.props.height === "number" && posterNode.props.height > 0
        ? posterNode.props.height
        : DEFAULT_SPINNER_SIZE;

  el.style.width = `${rawWidth}px`;
  el.style.height = `${rawHeight}px`;

  const rawUri =
    typeof props.uri === "string" && props.uri.length > 0
      ? props.uri
      : typeof posterNode?.props.uri === "string" && posterNode.props.uri.length > 0
        ? posterNode.props.uri
        : "";
  const isCustomImage = rawUri.length > 0 && !rawUri.startsWith("theme:");
  const resolvedUrl = isCustomImage ? resolveAssetUrl(rawUri, pkgBaseUrl) : "";

  const blendRaw = props.blendColor ?? posterNode?.props.blendColor;
  const blendCss = parseRsgColor(blendRaw as string | number | null | undefined);

  const control = typeof props.control === "string" ? props.control : "none";
  const clockwise = props.clockwise !== false;
  const spinInterval =
    typeof props.spinInterval === "number" && Number.isFinite(props.spinInterval)
      ? Math.max(0, props.spinInterval)
      : 2;
  const isRunning = control !== "stop" && spinInterval > 0 && props.visible !== false;

  el.dataset.rsgSpinnerState = isRunning ? "running" : "paused";
  el.dataset.rsgSpinnerDirection = clockwise ? "cw" : "ccw";
  el.dataset.rsgSpinnerMode = isCustomImage ? "image" : "ring";

  let rotator = el.querySelector<HTMLDivElement>(":scope > [data-rsg-spinner-rotator]");
  if (!rotator) {
    rotator = doc.createElement("div");
    rotator.dataset.rsgSpinnerRotator = "";
    Object.assign(rotator.style, {
      position: "relative",
      width: "100%",
      height: "100%",
      boxSizing: "border-box",
      pointerEvents: "none",
    });
    el.appendChild(rotator);
  }

  rotator.style.animationName = spinInterval > 0 ? (clockwise ? "rsg-spin-cw" : "rsg-spin-ccw") : "none";
  rotator.style.animationDuration = spinInterval > 0 ? `${spinInterval}s` : "0s";
  rotator.style.animationTimingFunction = "linear";
  rotator.style.animationIterationCount = "infinite";
  rotator.style.animationPlayState = isRunning ? "running" : "paused";

  let ring = rotator.querySelector<HTMLDivElement>(":scope > [data-rsg-spinner-ring]");
  let img = rotator.querySelector<HTMLImageElement>(":scope > [data-rsg-spinner-img]");
  let tint = rotator.querySelector<HTMLDivElement>(":scope > [data-rsg-spinner-tint]");

  if (isCustomImage) {
    ring?.remove();

    if (!img) {
      img = doc.createElement("img");
      img.dataset.rsgSpinnerImg = "";
      img.alt = "";
      img.draggable = false;
      Object.assign(img.style, {
        display: "block",
        width: "100%",
        height: "100%",
        objectFit: "contain",
        pointerEvents: "none",
      });
      rotator.insertBefore(img, rotator.firstChild);
    }
    if (img.getAttribute("src") !== resolvedUrl) {
      img.src = resolvedUrl;
    }

    const useTintMask = !isOpaqueWhite(blendCss);
    if (useTintMask) {
      img.style.opacity = "0";
      if (!tint) {
        tint = doc.createElement("div");
        tint.dataset.rsgSpinnerTint = "";
        Object.assign(tint.style, {
          position: "absolute",
          inset: "0",
          pointerEvents: "none",
        });
        rotator.appendChild(tint);
      }
      const maskUrl = `url(${JSON.stringify(resolvedUrl)})`;
      tint.style.backgroundColor = blendCss!;
      tint.style.maskImage = maskUrl;
      tint.style.webkitMaskImage = maskUrl;
      tint.style.maskRepeat = "no-repeat";
      tint.style.webkitMaskRepeat = "no-repeat";
      tint.style.maskPosition = "center";
      tint.style.webkitMaskPosition = "center";
      tint.style.maskSize = "contain";
      tint.style.webkitMaskSize = "contain";
    } else {
      img.style.opacity = "1";
      tint?.remove();
    }
  } else {
    img?.remove();
    tint?.remove();

    if (!ring) {
      ring = doc.createElement("div");
      ring.dataset.rsgSpinnerRing = "";
      Object.assign(ring.style, {
        width: "100%",
        height: "100%",
        borderRadius: "50%",
        boxSizing: "border-box",
        pointerEvents: "none",
      });
      rotator.appendChild(ring);
    }

    const thickness = Math.max(4, Math.round(Math.min(rawWidth, rawHeight) * 0.1));
    const accentColor = blendCss ?? "#E2E8F0";
    ring.style.border = `${thickness}px solid rgba(255, 255, 255, 0.18)`;
    ring.style.borderTopColor = accentColor;
    ring.style.borderRightColor = accentColor;
  }
}
