import { parseRsgColor } from "./color";
import { applyEffectStyles } from "./effect";
import { resolveFontProp } from "./fonts";
import { syncPosterNode, type PosterFieldDispatcher } from "./poster";
import { stopScrollingLabel, syncScrollingLabel } from "./scrollingLabel";

export const METADATA_NODE_TAGS = new Set<string>([
  "font",
  "effect",
  "contentNode",
  "animation",
  "sequentialAnimation",
  "parallelAnimation",
  "floatFieldInterpolator",
  "vector2dFieldInterpolator",
  "colorFieldInterpolator",
  "rsgPalette",
  "audio",
  "soundEffect",
  "modal",
  "modal-dialog",
  "standardDialog",
  "standardDialogExt",
  "standardMessageDialogExt",
  "standardKeyboardDialog",
  "standardKeyboardDialogExt",
  "standardPinPadDialogExt",
  "standardProgressDialogExt",
  "stdDlgTitleArea",
  "stdDlgContentArea",
  "stdDlgButtonArea",
  "stdDlgSideCardArea",
  "stdDlgButton",
  "stdDlgItemGroup",
  "stdDlgActionCardItem",
  "stdDlgBulletTextItem",
  "stdDlgDeterminateProgressItem",
  "stdDlgGraphicItem",
  "stdDlgMultiStyleTextItem",
  "stdDlgKeyboardItem",
  "stdDlgProgressItem",
  "stdDlgTextItem",
  "stdDlgCustomItem",
]);

export type HostPropValue = unknown;

export interface HostNode {
  ref: object;
  tag: string;
  isMetadata: boolean;
  element: HTMLElement | null;
  props: Record<string, HostPropValue>;
  parent: HostNode | null;
  children: HostNode[];
  focused: boolean;
  layoutTranslation?: [number, number] | null;
  layoutBounds?: { x: number; y: number; width: number; height: number };
}

export interface SyncNodeContext {
  pkgBaseUrl: string;
  dispatchFieldChange: PosterFieldDispatcher;
  onIntrinsicSizeChange?: (nodeRef: object) => void;
}

const DEFAULT_SYNC_CONTEXT: SyncNodeContext = {
  pkgBaseUrl: "",
  dispatchFieldChange: () => false,
};

export function isMetadataTag(tag: string): boolean {
  return METADATA_NODE_TAGS.has(tag);
}

export function createHostNode(ref: object, tag: string, doc: Document): HostNode {
  const metadata = isMetadataTag(tag);
  let element: HTMLElement | null = null;

  if (!metadata) {
    element = doc.createElement("div");
    element.dataset.rsgNode = tag;
    Object.assign(element.style, {
      position: "absolute",
      left: "0px",
      top: "0px",
      boxSizing: "border-box",
    });

    if (tag === "label" || tag === "simpleLabel" || tag === "scrollingLabel") {
      Object.assign(element.style, {
        lineHeight: "1.2",
        fontSize: "28px",
        color: "#ffffff",
      });
    }
  }

  return {
    ref,
    tag,
    isMetadata: metadata,
    element,
    props: {},
    parent: null,
    children: [],
    focused: false,
  };
}

export function cleanupHostNode(node: HostNode): void {
  if (node.element && node.tag === "scrollingLabel") {
    stopScrollingLabel(node.element);
  }
}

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

function asNumberQuad(value: unknown): [number, number, number, number] | undefined {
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

function getOrCreateLabelSpan(el: HTMLElement): HTMLSpanElement {
  let span = el.querySelector<HTMLSpanElement>(":scope > [data-rsg-label-text]");
  if (!span) {
    span = el.ownerDocument.createElement("span");
    span.dataset.rsgLabelText = "";
    span.style.minWidth = "0";
    el.appendChild(span);
  }
  return span;
}

function syncTextTypography(
  el: HTMLElement,
  props: Record<string, HostPropValue>,
  pkgBaseUrl: string
): void {
  const font = resolveFontProp(props.font, el.ownerDocument, pkgBaseUrl);
  if (font) {
    el.style.fontFamily = font.fontFamily;
    el.style.fontSize = `${font.fontSize}px`;
    el.style.fontWeight = font.fontWeight ?? "normal";
  } else {
    el.style.fontFamily = "";
    el.style.fontSize = "28px";
    el.style.fontWeight = "normal";
  }

  const cssColor = parseRsgColor(props.color as string | number | null | undefined);
  el.style.color = cssColor ?? "#ffffff";
}

function syncLabelAlignment(el: HTMLElement, props: Record<string, HostPropValue>): void {
  const horizAlign = typeof props.horizAlign === "string" ? props.horizAlign : "left";
  const vertAlign = typeof props.vertAlign === "string" ? props.vertAlign : "top";
  el.style.display = "flex";
  el.style.justifyContent =
    horizAlign === "center" ? "center" : horizAlign === "right" ? "flex-end" : "flex-start";
  el.style.alignItems =
    vertAlign === "center" ? "center" : vertAlign === "bottom" ? "flex-end" : "flex-start";
  el.style.textAlign =
    horizAlign === "center" ? "center" : horizAlign === "right" ? "right" : "left";
}

export function syncNodeTransform(node: HostNode): void {
  const el = node.element;
  if (!el) {
    return;
  }
  const { props } = node;
  const transforms: string[] = [];
  const translation = node.layoutTranslation ?? asNumberTuple(props.translation);
  if (translation) {
    transforms.push(`translate(${translation[0]}px, ${translation[1]}px)`);
  }
  const scale = asNumberTuple(props.scale);
  if (scale) {
    transforms.push(`scale(${scale[0]}, ${scale[1]})`);
  }
  if (typeof props.rotation === "number" && props.rotation !== 0) {
    // SceneGraph rotation is counter-clockwise in radians; CSS rotate is clockwise.
    transforms.push(`rotate(${-props.rotation}rad)`);
  }
  el.style.transform = transforms.length > 0 ? transforms.join(" ") : "";

  const center = asNumberTuple(props.scaleRotateCenter);
  el.style.transformOrigin = center ? `${center[0]}px ${center[1]}px` : "0 0";
}

export function syncNodeStyles(
  node: HostNode,
  context: SyncNodeContext = DEFAULT_SYNC_CONTEXT
): void {
  const el = node.element;
  if (!el) {
    return;
  }

  const { props, tag } = node;

  if (typeof props.id === "string" && props.id.length > 0) {
    el.dataset.rsgId = props.id;
  } else {
    delete el.dataset.rsgId;
  }

  if (node.focused) {
    el.dataset.rsgFocused = "true";
  } else {
    delete el.dataset.rsgFocused;
  }

  if (props.visible === false) {
    el.dataset.rsgVisible = "false";
  } else {
    delete el.dataset.rsgVisible;
  }

  const width = typeof props.width === "number" ? props.width : undefined;
  const height = typeof props.height === "number" ? props.height : undefined;
  const isLabel = tag === "label" || tag === "simpleLabel";
  const isScrollingLabel = tag === "scrollingLabel";

  if (!isScrollingLabel && tag !== "poster") {
    if (width !== undefined) {
      el.style.width = isLabel && width === 0 ? "auto" : `${width}px`;
    } else if (isLabel) {
      el.style.width = "auto";
    }
    if (height !== undefined) {
      el.style.height = isLabel && height === 0 ? "auto" : `${height}px`;
    } else if (isLabel) {
      el.style.height = "auto";
    }
  } else if (isScrollingLabel) {
    el.style.height = height !== undefined && height > 0 ? `${height}px` : "auto";
  }

  syncNodeTransform(node);

  if (typeof props.opacity === "number") {
    el.style.opacity = String(props.opacity);
  } else {
    el.style.opacity = "";
  }

  const clip = asNumberQuad(props.clippingRect);
  if (clip && (clip[2] > 0 || clip[3] > 0)) {
    const [cx, cy, cw, ch] = clip;
    el.style.clipPath = `inset(${cy}px calc(100% - ${cx + cw}px) calc(100% - ${cy + ch}px) ${cx}px)`;
  } else {
    el.style.clipPath = "";
  }

  const effectProp =
    props.effect && typeof props.effect === "object" && "props" in props.effect
      ? (props.effect as HostNode)
      : null;

  if (tag === "rectangle") {
    const cssColor = parseRsgColor(props.color as string | number | null | undefined);
    el.style.backgroundColor = cssColor ?? "#ffffff";
    applyEffectStyles(el, effectProp, el.ownerDocument);
  } else if (tag === "poster") {
    syncPosterNode(
      node,
      context.pkgBaseUrl,
      context.dispatchFieldChange,
      context.onIntrinsicSizeChange
    );
    applyEffectStyles(el, effectProp, el.ownerDocument);
  } else if (isLabel) {
    syncTextTypography(el, props, context.pkgBaseUrl);
    syncLabelAlignment(el, props);
    const span = getOrCreateLabelSpan(el);
    span.textContent = typeof props.text === "string" ? props.text : "";

    const hasExplicitWidth = typeof width === "number" && width > 0;
    const wrap = props.wrap === true;
    const lineLimit =
      typeof props.maxLines === "number" && props.maxLines > 0
        ? props.maxLines
        : typeof props.numLines === "number" && props.numLines > 0
          ? props.numLines
          : 0;

    if (wrap) {
      span.style.whiteSpace = "pre-wrap";
      span.style.overflowWrap = "break-word";
      span.style.width = hasExplicitWidth ? "100%" : "auto";
      span.style.maxWidth = hasExplicitWidth ? "100%" : "none";
      if (lineLimit > 0) {
        span.dataset.rsgMaxLines = String(lineLimit);
        span.style.display = "-webkit-box";
        span.style.setProperty("-webkit-box-orient", "vertical");
        span.style.setProperty("-webkit-line-clamp", String(lineLimit));
        span.style.overflow = "hidden";
        span.style.textOverflow = "ellipsis";
      } else {
        delete span.dataset.rsgMaxLines;
        span.style.display = "block";
        span.style.removeProperty("-webkit-box-orient");
        span.style.removeProperty("-webkit-line-clamp");
        span.style.overflow = height && height > 0 ? "hidden" : "visible";
        span.style.textOverflow = "";
      }
    } else {
      delete span.dataset.rsgMaxLines;
      span.style.display = "block";
      span.style.whiteSpace = "pre";
      span.style.removeProperty("-webkit-box-orient");
      span.style.removeProperty("-webkit-line-clamp");
      if (hasExplicitWidth) {
        span.style.maxWidth = "100%";
        span.style.overflow = "hidden";
        span.style.textOverflow = "ellipsis";
      } else {
        span.style.maxWidth = "none";
        span.style.overflow = "visible";
        span.style.textOverflow = "";
      }
    }
  } else if (isScrollingLabel) {
    syncTextTypography(el, props, context.pkgBaseUrl);
    syncLabelAlignment(el, props);
    const span = getOrCreateLabelSpan(el);
    span.textContent = typeof props.text === "string" ? props.text : "";
    syncScrollingLabel(el, span, props);
  } else if (effectProp) {
    applyEffectStyles(el, effectProp, el.ownerDocument);
  }
}
