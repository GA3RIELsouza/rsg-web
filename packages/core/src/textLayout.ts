import {
  defaultLineSpacing,
  drawnLines,
  layoutLabel,
  lineHeightFromExtents,
  scalesFor,
  type LabelLayout,
  type LabelProps,
  type UiResolution,
} from "@roku-sdk/text-layout";

import { DEFAULT_SYSTEM_FONT_FAMILY, type ResolvedFontStyle } from "./fonts.js";
import type { HostNode, HostPropValue } from "./nodes.js";
import type { PosterFieldDispatcher } from "./poster.js";

export interface TextMeasurer {
  measureWidth: (text: string) => number;
  lineHeight: number;
}

export interface LabelLayoutResult {
  lines: string[];
  drawnLines: string[];
  numLines: number | null;
  isTextEllipsized: boolean;
  width: number;
  height: number;
  lineHeight: number;
  lineSpacing: number;
  renderedText: string;
}

interface LabelEventState {
  isTextEllipsized?: boolean;
  wrappedLines?: number;
}

const canvasContexts = new WeakMap<Document, CanvasRenderingContext2D | null>();
const labelEventStates = new WeakMap<object, LabelEventState>();

const PUA_GLYPH_FALLBACKS: Record<string, string> = {
  "\uE000": "*",
  "\uE001": "OK",
  "\uE002": "*",
  "\uE004": "▶",
  "\uE005": "▶",
  "\uE006": "•",
  "\uE010": "↺",
  "\uE013": "»",
  "\uE014": "«",
  "\uE017": "CC",
  "\uE021": "←",
  "\uE024": "↓",
  "\uE025": "‹",
  "\uE026": "›",
  "\uE028": "↑",
};

const PUA_GLYPH_RE = /[\uE000-\uE031]/g;

/** Replaces private-use button glyph codepoints with clean-room Unicode equivalents when rendered in web fonts. */
export function normalizePuaGlyphs(text: string): string {
  if (!PUA_GLYPH_RE.test(text)) {
    return text;
  }
  PUA_GLYPH_RE.lastIndex = 0;
  return text.replace(PUA_GLYPH_RE, (ch) => PUA_GLYPH_FALLBACKS[ch] ?? ch);
}

const DEFAULT_FONT_STYLE: ResolvedFontStyle = {
  fontFamily: DEFAULT_SYSTEM_FONT_FAMILY,
  fontSize: 28,
  fontWeight: "400",
};

const NARROW_CHARS = new Set([
  " ",
  "i",
  "l",
  "I",
  "t",
  "f",
  "r",
  "j",
  ".",
  ",",
  ":",
  ";",
  "'",
  "|",
  "!",
  "(",
  ")",
  "[",
  "]",
]);

const WIDE_CHARS = new Set(["m", "w", "M", "W", "@", "%", "&"]);

function isBoldWeight(weight?: string): boolean {
  if (!weight) {
    return false;
  }
  if (weight === "bold") {
    return true;
  }
  const numeric = Number(weight);
  return Number.isFinite(numeric) && numeric >= 600;
}

export function estimateTextWidth(text: string, fontSize: number, fontWeight?: string): number {
  if (text.length === 0 || fontSize <= 0) {
    return 0;
  }
  const weightScale = isBoldWeight(fontWeight) ? 1.05 : 1;
  let units = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code > 0x2e80) {
      units += 1.0;
    } else if (NARROW_CHARS.has(ch)) {
      units += 0.32;
    } else if (WIDE_CHARS.has(ch)) {
      units += 0.85;
    } else if ((code >= 65 && code <= 90) || (code >= 48 && code <= 57)) {
      units += 0.62;
    } else {
      units += 0.55;
    }
  }
  return Math.ceil(units * fontSize * weightScale);
}

function getCanvasContext(doc: Document): CanvasRenderingContext2D | null {
  if (canvasContexts.has(doc)) {
    return canvasContexts.get(doc) ?? null;
  }
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    const canvas = doc.createElement("canvas");
    if (typeof canvas.getContext === "function") {
      ctx = canvas.getContext("2d");
    }
  } catch {
    ctx = null;
  }
  canvasContexts.set(doc, ctx);
  return ctx;
}

export function createTextMeasurer(
  font: ResolvedFontStyle | null,
  doc?: Document,
  defaultFontFamily = DEFAULT_SYSTEM_FONT_FAMILY
): TextMeasurer {
  const resolved = font ?? { ...DEFAULT_FONT_STYLE, fontFamily: defaultFontFamily };
  const fontSize = Math.max(1, Math.trunc(resolved.fontSize || 28));
  const fontWeight = resolved.fontWeight ?? "400";
  const fontFamily = resolved.fontFamily || defaultFontFamily;
  const fallbackLineHeight = Math.ceil(fontSize * 1.2);

  const ctx = doc ? getCanvasContext(doc) : null;
  if (ctx) {
    const cssFont = `${fontWeight} ${fontSize}px ${fontFamily}`;
    ctx.font = cssFont;
    const sample = ctx.measureText("Hg");
    const ascent = sample.fontBoundingBoxAscent;
    const descent = sample.fontBoundingBoxDescent;
    const lineHeight =
      typeof ascent === "number" &&
      typeof descent === "number" &&
      Number.isFinite(ascent) &&
      Number.isFinite(descent) &&
      ascent + descent > 0
        ? lineHeightFromExtents(ascent, descent)
        : fallbackLineHeight;

    return {
      measureWidth: (text: string) => {
        if (text.length === 0) {
          return 0;
        }
        ctx.font = cssFont;
        return Math.ceil(ctx.measureText(text).width);
      },
      lineHeight,
    };
  }

  return {
    measureWidth: (text: string) => estimateTextWidth(text, fontSize, fontWeight),
    lineHeight: fallbackLineHeight,
  };
}

export function normalizeEllipsizeOnBoundary(value: unknown): boolean {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    return value.trim().toLowerCase() === "word";
  }
  return false;
}

export function computeLabelLayout(
  props: Record<string, HostPropValue>,
  font: ResolvedFontStyle | null,
  doc?: Document,
  options: {
    measurer?: TextMeasurer;
    resolution?: UiResolution;
    defaultFontFamily?: string;
  } = {}
): LabelLayoutResult {
  const resolution = options.resolution ?? "fhd";
  const measurer =
    options.measurer ?? createTextMeasurer(font, doc, options.defaultFontFamily);

  const rawText = typeof props.text === "string" ? props.text : "";
  const text = normalizePuaGlyphs(rawText);
  const explicitWidth = typeof props.width === "number" && props.width > 0 ? props.width : 0;
  const explicitHeight = typeof props.height === "number" && props.height > 0 ? props.height : 0;
  const wrap = props.wrap === true;
  const numLines = typeof props.numLines === "number" && props.numLines > 0 ? Math.trunc(props.numLines) : 0;
  const maxLines = typeof props.maxLines === "number" && props.maxLines > 0 ? Math.trunc(props.maxLines) : 0;
  const lineSpacing = typeof props.lineSpacing === "number" ? props.lineSpacing : undefined;
  const wordBreakChars = typeof props.wordBreakChars === "string" ? props.wordBreakChars : undefined;
  const ellipsisText = typeof props.ellipsisText === "string" && props.ellipsisText.length > 0
    ? props.ellipsisText
    : undefined;
  const ellipsizeOnBoundary = normalizeEllipsizeOnBoundary(props.ellipsizeOnBoundary);
  const truncateOnDelimiter =
    typeof props.truncateOnDelimiter === "string" ? props.truncateOnDelimiter : undefined;
  const displayPartialLines = props.displayPartialLines === true;
  const leadingEllipsis = props.leadingEllipsis === true;

  const labelProps: LabelProps = {
    text,
    width: explicitWidth,
    wrap,
    height: explicitHeight,
    numLines,
    maxLines,
    lineSpacing,
    wordBreakChars,
    ellipsisText,
    ellipsizeOnBoundary,
    truncateOnDelimiter,
    displayPartialLines,
    leadingEllipsis,
  };

  let layout: LabelLayout;
  try {
    layout = layoutLabel(
      labelProps,
      {
        width: measurer.measureWidth,
        lineHeight: measurer.lineHeight,
        defaultLineSpacing: defaultLineSpacing(resolution),
      },
      scalesFor(resolution, resolution)
    );
  } catch {
    const fallbackLines = text.length > 0 ? [text] : [];
    layout = {
      numLines: wrap ? fallbackLines.length : null,
      isTextEllipsized: false,
      lines: fallbackLines,
      height: explicitHeight > 0 ? explicitHeight : measurer.lineHeight,
      lineHeight: measurer.lineHeight,
      lineSpacing: lineSpacing ?? defaultLineSpacing(resolution),
    };
  }

  const visibleLines = drawnLines(layout, labelProps);
  const measuredLineWidth =
    visibleLines.length > 0
      ? Math.max(...visibleLines.map((line) => measurer.measureWidth(line)))
      : 0;
  const computedWidth = explicitWidth > 0 ? explicitWidth : measuredLineWidth;
  const computedHeight =
    explicitHeight > 0
      ? explicitHeight
      : layout.height > 0
        ? layout.height
        : visibleLines.length > 0
          ? visibleLines.length * layout.lineHeight +
            Math.max(0, visibleLines.length - 1) * layout.lineSpacing
          : 0;

  return {
    lines: layout.lines,
    drawnLines: visibleLines,
    numLines: layout.numLines,
    isTextEllipsized: layout.isTextEllipsized,
    width: computedWidth,
    height: computedHeight,
    lineHeight: layout.lineHeight,
    lineSpacing: layout.lineSpacing,
    renderedText: visibleLines.join("\n"),
  };
}

export function syncLabelLayoutDom(
  node: HostNode,
  el: HTMLElement,
  span: HTMLSpanElement,
  font: ResolvedFontStyle | null,
  dispatchFieldChange: PosterFieldDispatcher,
  defaultFontFamily?: string
): LabelLayoutResult {
  const { props } = node;
  const explicitWidth = typeof props.width === "number" && props.width > 0 ? props.width : 0;
  const explicitHeight = typeof props.height === "number" && props.height > 0 ? props.height : 0;
  const wrap = props.wrap === true;
  const numLines = typeof props.numLines === "number" && props.numLines > 0 ? Math.trunc(props.numLines) : 0;
  const maxLines = typeof props.maxLines === "number" && props.maxLines > 0 ? Math.trunc(props.maxLines) : 0;
  const lineLimit = maxLines > 0 ? maxLines : numLines;

  el.style.fontVariantNumeric = props.monospacedDigits === true ? "tabular-nums" : "";

  const layout = computeLabelLayout(props, font, el.ownerDocument, { defaultFontFamily });
  node.measuredTextBounds = { width: layout.width, height: layout.height };

  el.style.lineHeight = `${layout.lineHeight}px`;

  // When height=0 and numLines>0 on a wrapping label, RSG reserves numLines height for vertAlign.
  if (explicitHeight > 0) {
    el.style.height = `${explicitHeight}px`;
    el.style.overflow = "hidden";
  } else if (wrap && numLines > 0) {
    el.style.height = `${layout.height}px`;
    el.style.overflow = "hidden";
  } else {
    el.style.height = "auto";
    el.style.overflow = "visible";
  }

  span.dataset.rsgEllipsized = layout.isTextEllipsized ? "true" : "false";
  span.dataset.rsgLineCount = String(layout.drawnLines.length);
  if (layout.numLines !== null) {
    span.dataset.rsgWrappedLines = String(layout.numLines);
  } else {
    delete span.dataset.rsgWrappedLines;
  }

  const hasExplicitWidth = explicitWidth > 0;
  const hasExplicitHeight = explicitHeight > 0;

  if (wrap) {
    span.style.whiteSpace = "pre-wrap";
    span.style.overflowWrap = "break-word";
    span.style.width = hasExplicitWidth ? "100%" : "auto";
    span.style.maxWidth = hasExplicitWidth ? "100%" : "none";
    if (lineLimit > 0) {
      span.dataset.rsgMaxLines = String(lineLimit);
      span.style.overflow = "hidden";
    } else {
      delete span.dataset.rsgMaxLines;
      span.style.overflow = hasExplicitHeight ? "hidden" : "visible";
    }
  } else {
    delete span.dataset.rsgMaxLines;
    span.style.whiteSpace = "pre";
    span.style.width = hasExplicitWidth ? "100%" : "auto";
    span.style.maxWidth = hasExplicitWidth ? "100%" : "none";
    span.style.overflow = hasExplicitWidth || hasExplicitHeight ? "hidden" : "visible";
  }

  span.style.removeProperty("-webkit-box-orient");
  span.style.removeProperty("-webkit-line-clamp");
  span.style.textOverflow = "";

  if (layout.drawnLines.length <= 1) {
    span.style.display = "block";
    span.style.flexDirection = "";
    span.style.gap = "";
    span.style.lineHeight = `${layout.lineHeight}px`;
    span.textContent = layout.drawnLines[0] ?? "";
  } else {
    span.style.display = "flex";
    span.style.flexDirection = "column";
    span.style.gap = `${layout.lineSpacing}px`;
    span.style.lineHeight = `${layout.lineHeight}px`;
    span.textContent = "";
    const doc = el.ownerDocument;
    for (const line of layout.drawnLines) {
      const lineEl = doc.createElement("span");
      lineEl.dataset.rsgLabelLine = "";
      lineEl.style.display = "block";
      lineEl.style.width = "100%";
      lineEl.style.height = `${layout.lineHeight}px`;
      lineEl.style.lineHeight = `${layout.lineHeight}px`;
      lineEl.style.whiteSpace = "pre";
      lineEl.textContent = line;
      span.appendChild(lineEl);
    }
  }

  let eventState = labelEventStates.get(node.ref);
  if (!eventState) {
    eventState = {};
    labelEventStates.set(node.ref, eventState);
  }

  if (eventState.isTextEllipsized !== layout.isTextEllipsized) {
    const dispatched = dispatchFieldChange(node.ref, "isTextEllipsized", layout.isTextEllipsized);
    if (dispatched) {
      eventState.isTextEllipsized = layout.isTextEllipsized;
    }
  }

  if (layout.numLines !== null && eventState.wrappedLines !== layout.numLines) {
    const dispatched = dispatchFieldChange(node.ref, "wrappedLines", layout.numLines);
    if (dispatched) {
      eventState.wrappedLines = layout.numLines;
    }
  }

  return layout;
}

export function cleanupLabelState(node: HostNode): void {
  labelEventStates.delete(node.ref);
  node.measuredTextBounds = undefined;
}
