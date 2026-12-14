import { syncBusySpinnerNode } from "./busySpinner.js";
import { parseRsgColor } from "./color.js";
import { applyEffectStyles } from "./effect.js";
import {
  DEFAULT_SYSTEM_FONT_FAMILY,
  resolveFontProp,
  resolveSimpleLabelFont,
  type FontLoadErrorHandler,
  type ResolvedFontStyle,
} from "./fonts.js";
import { cleanupMultiStyleLabelState, syncMultiStyleLabelDom } from "./multiStyleLabel.js";
import {
  syncPosterNode,
  type PosterAssetErrorHandler,
  type PosterFieldDispatcher,
} from "./poster.js";
import { cleanupScrollableTextNode, syncScrollableTextNode } from "./scrollableText.js";
import { stopScrollingLabel, syncScrollingLabel } from "./scrollingLabel.js";
import { cleanupLabelState, createTextMeasurer, syncLabelLayoutDom } from "./textLayout.js";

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
  "gridTween",
  "floatTween",
  "tweenFloat",
  "gridEngineScaleTween",
  "slideshowTween",
  "rsgPalette",
  "audio",
  "soundEffect",
  "targetSet",
  "modal",
  "modal-dialog",
  "dialog",
  "standardDialog",
  "standardDialogExt",
  "standardMessageDialog",
  "standardMessageDialogExt",
  "standardKeyboardDialog",
  "standardKeyboardDialogExt",
  "standardPinPadDialog",
  "standardPinPadDialogExt",
  "standardProgressDialog",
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
  "channelStoreExt",
  "channelStore",
  "ChannelStore",
]);

export const KNOWN_VISUAL_NODE_TAGS = new Set<string>([
  "anchor",
  "group",
  "scene",
  "rectangle",
  "label",
  "simpleLabel",
  "multiStyleLabel",
  "scrollingLabel",
  "scrollableText",
  "poster",
  "layoutGroup",
  "maskGroup",
  "bounding-tracker",
  "boundingTracker",
  "busySpinner",
  "blendedBusySpinner",
  "video",
  "focusBoundary",
  "focusBoundaryBaseShim",
  "focus-boundary-base-shim",
  "focusable",
  "focusable-group",
  "focusableGroup",
  "key-handler",
  "keyHandler",
  "rowList",
  "zoomRowList",
  "markupList",
  "markupGrid",
  "posterGrid",
  "labelList",
  "checkList",
  "radioButtonList",
  "timeGrid",
  "targetGroup",
  "targetList",
  "button",
  "buttonGroup",
  "overhang",
  "panelSet",
  "panel",
  "listPanel",
  "managedListPanel",
  "animatedImage",
  "bifDisplay",
  "trickPlayBar",
  "progressBar",
  "dynamicKeyboard",
  "keyboardExt",
  "dynamicMiniKeyboard",
  "miniKeyboardExt",
  "dynamicPinPad",
  "pinPadExt",
  "dynamicKeyGrid",
  "keyGridExt",
  "customKeyboard",
  "voiceTextEditBox",
]);

export const KNOWN_NODE_TAGS = new Set<string>([
  ...KNOWN_VISUAL_NODE_TAGS,
  ...METADATA_NODE_TAGS,
]);

export function isKnownNodeTag(tag: string): boolean {
  return KNOWN_NODE_TAGS.has(tag);
}

export type HostPropValue = unknown;

export interface HostNode {
  ref: object;
  tag: string;
  isMetadata: boolean;
  element: HTMLElement | null;
  props: Record<string, HostPropValue>;
  runtimeFields?: Record<string, HostPropValue>;
  parent: HostNode | null;
  children: HostNode[];
  focused: boolean;
  layoutTranslation?: [number, number] | null;
  layoutBounds?: { x: number; y: number; width: number; height: number };
  measuredTextBounds?: { width: number; height: number };
}

export interface SyncNodeContext {
  pkgBaseUrl: string;
  defaultFontFamily?: string;
  stageWidth?: number;
  stageHeight?: number;
  dispatchFieldChange: PosterFieldDispatcher;
  onIntrinsicSizeChange?: (nodeRef: object) => void;
  onFontLoaded?: () => void;
  onPosterError?: PosterAssetErrorHandler;
  onFontError?: (node: HostNode, uri: string, resolvedUrl: string, error: unknown) => void;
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

    if (
      tag === "label" ||
      tag === "simpleLabel" ||
      tag === "multiStyleLabel" ||
      tag === "scrollingLabel" ||
      tag === "scrollableText"
    ) {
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
  if (node.tag === "label" || node.tag === "simpleLabel") {
    cleanupLabelState(node);
  }
  if (node.tag === "multiStyleLabel") {
    cleanupMultiStyleLabelState(node);
  }
  if (node.tag === "scrollableText") {
    cleanupScrollableTextNode(node);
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

function applyResolvedFontStyle(
  el: HTMLElement,
  font: ResolvedFontStyle | null,
  color: HostPropValue
): void {
  if (font) {
    el.style.fontFamily = font.fontFamily;
    el.style.fontSize = `${font.fontSize}px`;
    el.style.fontWeight = font.fontWeight ?? "normal";
  } else {
    el.style.fontFamily = "";
    el.style.fontSize = "28px";
    el.style.fontWeight = "normal";
  }

  const cssColor = parseRsgColor(color as string | number | null | undefined);
  el.style.color = cssColor ?? "#ffffff";
}

function syncTextTypography(
  el: HTMLElement,
  props: Record<string, HostPropValue>,
  pkgBaseUrl: string,
  onFontLoaded?: () => void,
  defaultFontFamily?: string,
  onFontError?: FontLoadErrorHandler
): ResolvedFontStyle | null {
  const font = resolveFontProp(
    props.font,
    el.ownerDocument,
    pkgBaseUrl,
    onFontLoaded,
    defaultFontFamily ?? DEFAULT_SYSTEM_FONT_FAMILY,
    onFontError
  );
  applyResolvedFontStyle(el, font, props.color);
  return font;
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
  if (node.tag === "simpleLabel") {
    const horizOrigin = typeof props.horizOrigin === "string" ? props.horizOrigin : "left";
    const vertOrigin = typeof props.vertOrigin === "string" ? props.vertOrigin : "top";
    const ox = horizOrigin === "center" ? "-50%" : horizOrigin === "right" ? "-100%" : "0%";
    const oy =
      vertOrigin === "center"
        ? "-50%"
        : vertOrigin === "bottom"
          ? "-100%"
          : vertOrigin === "baseline"
            ? "-80%"
            : "0%";
    if (ox !== "0%" || oy !== "0%") {
      transforms.push(`translate(${ox}, ${oy})`);
    }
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
  const isLabel = tag === "label" || tag === "simpleLabel" || tag === "multiStyleLabel";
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

  const nodeFontError: FontLoadErrorHandler | undefined = context.onFontError
    ? (uri, resolvedUrl, error) => context.onFontError!(node, uri, resolvedUrl, error)
    : undefined;

  if (tag === "rectangle") {
    const cssColor = parseRsgColor(props.color as string | number | null | undefined);
    el.style.backgroundColor = cssColor ?? "#ffffff";
    applyEffectStyles(el, effectProp, el.ownerDocument);
  } else if (tag === "poster") {
    syncPosterNode(
      node,
      context.pkgBaseUrl,
      context.dispatchFieldChange,
      context.onIntrinsicSizeChange,
      context.onPosterError
    );
    applyEffectStyles(el, effectProp, el.ownerDocument);
  } else if (tag === "label") {
    const font = syncTextTypography(
      el,
      props,
      context.pkgBaseUrl,
      context.onFontLoaded,
      context.defaultFontFamily,
      nodeFontError
    );
    syncLabelAlignment(el, props);
    const span = getOrCreateLabelSpan(el);
    syncLabelLayoutDom(
      node,
      el,
      span,
      font,
      context.dispatchFieldChange,
      context.defaultFontFamily
    );
  } else if (tag === "multiStyleLabel") {
    syncTextTypography(
      el,
      props,
      context.pkgBaseUrl,
      context.onFontLoaded,
      context.defaultFontFamily,
      nodeFontError
    );
    syncLabelAlignment(el, props);
    const span = getOrCreateLabelSpan(el);
    syncMultiStyleLabelDom(node, el, span, {
      pkgBaseUrl: context.pkgBaseUrl,
      defaultFontFamily: context.defaultFontFamily,
      onFontLoaded: context.onFontLoaded,
      onFontError: nodeFontError,
      dispatchFieldChange: context.dispatchFieldChange,
    });
  } else if (tag === "simpleLabel") {
    const font = resolveSimpleLabelFont(
      props.fontUri ?? props.font,
      props.fontSize,
      el.ownerDocument,
      context.pkgBaseUrl,
      context.onFontLoaded,
      context.defaultFontFamily,
      nodeFontError
    );
    applyResolvedFontStyle(el, font, props.color);
    syncLabelAlignment(el, props);
    const span = getOrCreateLabelSpan(el);
    const rawText = typeof props.text === "string" ? props.text : "";
    const firstLineBreak = rawText.search(/[\r\n]/);
    const singleLine = firstLineBreak >= 0 ? rawText.slice(0, firstLineBreak) : rawText;
    const measurer = createTextMeasurer(font, el.ownerDocument, context.defaultFontFamily);
    node.measuredTextBounds = {
      width: measurer.measureWidth(singleLine),
      height: measurer.lineHeight,
    };
    el.style.lineHeight = `${measurer.lineHeight}px`;
    span.style.display = "block";
    span.style.whiteSpace = "pre";
    span.style.overflow = "visible";
    span.style.maxWidth = "none";
    span.textContent = singleLine;
  } else if (isScrollingLabel) {
    syncTextTypography(
      el,
      props,
      context.pkgBaseUrl,
      context.onFontLoaded,
      context.defaultFontFamily,
      nodeFontError
    );
    syncLabelAlignment(el, props);
    const span = getOrCreateLabelSpan(el);
    span.textContent = typeof props.text === "string" ? props.text : "";
    syncScrollingLabel(el, span, props);
  } else if (tag === "busySpinner" || tag === "blendedBusySpinner") {
    syncBusySpinnerNode(node, context.pkgBaseUrl);
    if (effectProp) {
      applyEffectStyles(el, effectProp, el.ownerDocument);
    }
  } else if (tag === "scrollableText") {
    syncScrollableTextNode(node, {
      pkgBaseUrl: context.pkgBaseUrl,
      defaultFontFamily: context.defaultFontFamily,
      onFontLoaded: context.onFontLoaded,
      onFontError: nodeFontError,
    });
    if (effectProp) {
      applyEffectStyles(el, effectProp, el.ownerDocument);
    }
  } else if (effectProp) {
    applyEffectStyles(el, effectProp, el.ownerDocument);
  }
}
