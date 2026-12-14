import { GraphicsPlatform, RuntimeInterfaces, type DeviceInfo } from "@roku-sdk/interfaces";

import { resolveAssetUrl } from "./assets.js";
import { measureNodeLocalBounds } from "./layoutGroup.js";
import type { HostNode } from "./nodes.js";
import type { PosterFieldDispatcher } from "./poster.js";

interface MaskLoadState {
  uri: string;
  loader: HTMLImageElement | null;
}

const maskStates = new WeakMap<object, MaskLoadState>();

function asNumberTuple(value: unknown): [number, number] | undefined {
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

function resolveMaskUriProp(raw: unknown, pkgBaseUrl: string): string {
  if (typeof raw === "string") {
    return raw ? resolveAssetUrl(raw, pkgBaseUrl) : "";
  }
  if (raw && typeof raw === "object") {
    const resObj = raw as { fhd?: unknown; hd?: unknown };
    const candidate =
      typeof resObj.fhd === "string"
        ? resObj.fhd
        : typeof resObj.hd === "string"
          ? resObj.hd
          : "";
    return candidate ? resolveAssetUrl(candidate, pkgBaseUrl) : "";
  }
  return "";
}

export function isOpenGlGraphicsPlatform(): boolean {
  try {
    const rokuGlobal = (
      globalThis as unknown as {
        roku?: { getRuntimeSingletonSync?: (key: string) => unknown };
      }
    ).roku;
    const deviceInfo = rokuGlobal?.getRuntimeSingletonSync?.(
      RuntimeInterfaces.DeviceInfo
    ) as Partial<DeviceInfo> | undefined;
    if (deviceInfo && typeof deviceInfo.graphicsPlatform === "string") {
      return deviceInfo.graphicsPlatform === GraphicsPlatform.OpenGL;
    }
  } catch {
    // Default to OpenGL when DeviceInfo is unavailable.
  }
  return true;
}

function clearMaskStyles(el: HTMLElement): void {
  el.style.maskImage = "";
  el.style.webkitMaskImage = "";
  el.style.maskSize = "";
  el.style.webkitMaskSize = "";
  el.style.maskPosition = "";
  el.style.webkitMaskPosition = "";
  el.style.maskRepeat = "";
  el.style.webkitMaskRepeat = "";
}

export function syncMaskGroup(
  node: HostNode,
  pkgBaseUrl: string,
  dispatchFieldChange: PosterFieldDispatcher
): void {
  const el = node.element;
  if (!el || node.tag !== "maskGroup") {
    return;
  }

  const resolvedUrl = resolveMaskUriProp(node.props.maskUri, pkgBaseUrl);

  // SceneGraph MaskGroup only masks on OpenGL devices; non-OpenGL renders children unmasked.
  if (!resolvedUrl || !isOpenGlGraphicsPlatform()) {
    clearMaskStyles(el);
    if (!resolvedUrl) {
      cleanupMaskGroup(node);
    }
    return;
  }

  const maskUrl = `url(${JSON.stringify(resolvedUrl)})`;
  const maskSize = asNumberTuple(node.props.maskSize);
  const maskOffset = asNumberTuple(node.props.maskOffset) ?? [0, 0];

  const cssMaskSize =
    maskSize && (maskSize[0] > 0 || maskSize[1] > 0)
      ? `${maskSize[0] > 0 ? `${maskSize[0]}px` : "auto"} ${maskSize[1] > 0 ? `${maskSize[1]}px` : "auto"}`
      : "auto";
  const cssMaskPos = `${maskOffset[0]}px ${maskOffset[1]}px`;

  el.style.maskImage = maskUrl;
  el.style.webkitMaskImage = maskUrl;
  el.style.maskSize = cssMaskSize;
  el.style.webkitMaskSize = cssMaskSize;
  el.style.maskPosition = cssMaskPos;
  el.style.webkitMaskPosition = cssMaskPos;
  el.style.maskRepeat = "no-repeat";
  el.style.webkitMaskRepeat = "no-repeat";

  // Ensure the container box spans its content so CSS mask-clip: border-box doesn't collapse to 0x0.
  const hasExplicitW = typeof node.props.width === "number" && node.props.width > 0;
  const hasExplicitH = typeof node.props.height === "number" && node.props.height > 0;
  if (!hasExplicitW || !hasExplicitH) {
    const bounds = measureNodeLocalBounds(node);
    const fallbackW = Math.max(bounds.x + bounds.width, maskSize ? maskOffset[0] + maskSize[0] : 0);
    const fallbackH = Math.max(bounds.y + bounds.height, maskSize ? maskOffset[1] + maskSize[1] : 0);
    if (!hasExplicitW && fallbackW > 0) {
      el.style.width = `${fallbackW}px`;
    }
    if (!hasExplicitH && fallbackH > 0) {
      el.style.height = `${fallbackH}px`;
    }
  }

  const prev = maskStates.get(node.ref);
  if (prev?.uri !== resolvedUrl) {
    const loader = el.ownerDocument.createElement("img");
    loader.addEventListener("load", () => {
      if (loader.naturalWidth > 0) {
        dispatchFieldChange(node.ref, "maskBitmapWidth", loader.naturalWidth);
      }
      if (loader.naturalHeight > 0) {
        dispatchFieldChange(node.ref, "maskBitmapHeight", loader.naturalHeight);
      }
    });
    maskStates.set(node.ref, { uri: resolvedUrl, loader });
    loader.src = resolvedUrl;
  }
}

export function cleanupMaskGroup(node: HostNode): void {
  maskStates.delete(node.ref);
}
