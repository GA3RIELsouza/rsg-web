import { resolveAssetUrl } from "./assets.js";
import { parseRsgColor } from "./color.js";

export interface PosterLikeNode {
  ref: object;
  element: HTMLElement | null;
  props: Record<string, unknown>;
}

export type PosterFieldDispatcher = (nodeRef: object, fieldName: string, value: unknown) => boolean;

export interface PosterAssetErrorInfo {
  nodeRef: object;
  uri: string;
  resolvedUrl: string;
}

export type PosterAssetErrorHandler = (info: PosterAssetErrorInfo) => void;

const loadedUriByNode = new WeakMap<object, string>();
const rawUriByNode = new WeakMap<object, string>();
const assetErrorHandlerByNode = new WeakMap<object, PosterAssetErrorHandler | undefined>();

function isOpaqueWhite(cssColor: string | undefined): boolean {
  if (!cssColor) {
    return true;
  }
  const upper = cssColor.toUpperCase();
  return upper === "#FFFFFF" || upper === "#FFFFFFFF" || upper === "#FFF";
}

function mapObjectFit(mode: unknown): string {
  switch (mode) {
    case "scaleToFit":
      return "contain";
    case "scaleToZoom":
      return "cover";
    case "scaleToFill":
    case "noScale":
    case "limitSize":
    default:
      return "fill";
  }
}

function mapMaskSize(mode: unknown): string {
  switch (mode) {
    case "scaleToFit":
      return "contain";
    case "scaleToZoom":
      return "cover";
    default:
      return "100% 100%";
  }
}

export function syncPosterNode(
  node: PosterLikeNode,
  pkgBaseUrl: string,
  dispatchFieldChange: PosterFieldDispatcher,
  onIntrinsicSizeChange?: (nodeRef: object) => void,
  onAssetError?: PosterAssetErrorHandler
): void {
  const el = node.element;
  if (!el) {
    return;
  }

  assetErrorHandlerByNode.set(node.ref, onAssetError);

  const doc = el.ownerDocument;
  const rawUri = typeof node.props.uri === "string" ? node.props.uri : "";
  const resolvedUrl = rawUri ? resolveAssetUrl(rawUri, pkgBaseUrl) : "";
  const width = typeof node.props.width === "number" ? node.props.width : 0;
  const height = typeof node.props.height === "number" ? node.props.height : 0;
  const displayMode = node.props.loadDisplayMode;
  const blendCss = parseRsgColor(node.props.blendColor as string | number | null | undefined);
  const useTintMask = Boolean(resolvedUrl) && !isOpaqueWhite(blendCss);

  el.style.width = width > 0 ? `${width}px` : "auto";
  el.style.height = height > 0 ? `${height}px` : "auto";

  let img = el.querySelector<HTMLImageElement>(":scope > [data-rsg-poster-img]");
  let tint = el.querySelector<HTMLDivElement>(":scope > [data-rsg-poster-tint]");

  if (!resolvedUrl) {
    img?.remove();
    tint?.remove();
    if (loadedUriByNode.get(node.ref) !== "") {
      loadedUriByNode.set(node.ref, "");
      dispatchFieldChange(node.ref, "loadStatus", "none");
    }
    return;
  }

  if (!img) {
    img = doc.createElement("img");
    img.dataset.rsgPosterImg = "";
    img.alt = "";
    img.draggable = false;
    Object.assign(img.style, {
      display: "block",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      borderRadius: "inherit",
    });
    img.addEventListener("load", () => {
      if (img!.naturalWidth > 0) {
        dispatchFieldChange(node.ref, "bitmapWidth", img!.naturalWidth);
      }
      if (img!.naturalHeight > 0) {
        dispatchFieldChange(node.ref, "bitmapHeight", img!.naturalHeight);
      }
      dispatchFieldChange(node.ref, "loadStatus", "ready");
      onIntrinsicSizeChange?.(node.ref);
    });
    img.addEventListener("error", () => {
      dispatchFieldChange(node.ref, "loadStatus", "failed");
      const currentUri =
        rawUriByNode.get(node.ref) ?? (typeof node.props.uri === "string" ? node.props.uri : "");
      const currentResolvedUrl = loadedUriByNode.get(node.ref) ?? "";
      assetErrorHandlerByNode.get(node.ref)?.({
        nodeRef: node.ref,
        uri: currentUri,
        resolvedUrl: currentResolvedUrl,
      });
    });
    el.insertBefore(img, el.firstChild);
  }

  img.style.objectFit = mapObjectFit(displayMode);
  img.style.width = width > 0 ? "100%" : "auto";
  img.style.height = height > 0 ? "100%" : "auto";

  rawUriByNode.set(node.ref, rawUri);
  const prevUrl = loadedUriByNode.get(node.ref);
  if (prevUrl !== resolvedUrl) {
    loadedUriByNode.set(node.ref, resolvedUrl);
    dispatchFieldChange(node.ref, "loadStatus", "loading");
    img.src = resolvedUrl;
  }

  if (useTintMask) {
    img.style.opacity = "0";
    if (!tint) {
      tint = doc.createElement("div");
      tint.dataset.rsgPosterTint = "";
      Object.assign(tint.style, {
        position: "absolute",
        inset: "0",
        pointerEvents: "none",
      });
      el.appendChild(tint);
    }
    const maskUrl = `url(${JSON.stringify(resolvedUrl)})`;
    const maskSize = mapMaskSize(displayMode);
    tint.style.backgroundColor = blendCss!;
    tint.style.maskImage = maskUrl;
    tint.style.webkitMaskImage = maskUrl;
    tint.style.maskRepeat = "no-repeat";
    tint.style.webkitMaskRepeat = "no-repeat";
    tint.style.maskPosition = "center";
    tint.style.webkitMaskPosition = "center";
    tint.style.maskSize = maskSize;
    tint.style.webkitMaskSize = maskSize;
  } else {
    img.style.opacity = "1";
    tint?.remove();
  }
}
