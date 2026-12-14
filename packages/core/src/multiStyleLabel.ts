import { defaultLineSpacing } from "@roku-sdk/text-layout";

import { parseRsgColor } from "./color.js";
import {
  DEFAULT_SYSTEM_FONT_FAMILY,
  resolveFontProp,
  resolveSimpleLabelFont,
  type FontLoadErrorHandler,
  type ResolvedFontStyle,
} from "./fonts.js";
import type { HostNode, HostPropValue } from "./nodes.js";
import type { PosterFieldDispatcher } from "./poster.js";
import {
  createTextMeasurer,
  normalizeEllipsizeOnBoundary,
  normalizePuaGlyphs,
  type TextMeasurer,
} from "./textLayout.js";

export interface MultiStyleDrawingStyle {
  fontSize?: number;
  fontUri?: string;
  color?: string;
}

export interface ParsedStyleSegment {
  text: string;
  styleChain: string[];
}

export interface StyledTextRun {
  text: string;
  styleName: string | null;
  font: ResolvedFontStyle;
  color: string;
}

export interface MultiStyleLine {
  runs: StyledTextRun[];
  width: number;
  height: number;
}

export interface MultiStyleLayoutResult {
  lines: MultiStyleLine[];
  drawnLines: MultiStyleLine[];
  isTextEllipsized: boolean;
  width: number;
  height: number;
  lineHeight: number;
  lineSpacing: number;
}

interface MultiStyleEventState {
  isTextEllipsized?: boolean;
}

interface MarkupTextNode {
  kind: "text";
  value: string;
}

interface MarkupStyledNode {
  kind: "styled";
  tag: string;
  children: MarkupNode[];
}

type MarkupNode = MarkupTextNode | MarkupStyledNode;

interface MeasuredRun extends StyledTextRun {
  measurer: TextMeasurer;
}

interface WordCluster {
  pieces: MeasuredRun[];
  width: number;
  isWhitespace: boolean;
  breakAfter: boolean;
}

const multiStyleEventStates = new WeakMap<object, MultiStyleEventState>();

function hasOwnStyle(
  drawingStyles: Record<string, MultiStyleDrawingStyle> | undefined,
  name: string
): boolean {
  return Boolean(
    drawingStyles &&
      typeof drawingStyles === "object" &&
      Object.prototype.hasOwnProperty.call(drawingStyles, name)
  );
}

function sameStyleChain(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Parses RSG MultiStyleLabel inline tags matching keys in `drawingStyles`.
 * Unknown tags, stray closing tags, and unclosed opening tags are preserved verbatim as plain text.
 */
export function parseMultiStyleMarkup(
  text: string,
  drawingStyles?: Record<string, MultiStyleDrawingStyle>
): ParsedStyleSegment[] {
  if (!text) {
    return [];
  }
  if (!drawingStyles || Object.keys(drawingStyles).length === 0) {
    return [{ text, styleChain: [] }];
  }

  interface Frame {
    tag: string | null;
    rawOpen: string;
    children: MarkupNode[];
  }

  const stack: Frame[] = [{ tag: null, rawOpen: "", children: [] }];
  const tagRegex = /<(\/?)([^<>\s/]+)>/g;
  let lastIndex = 0;

  const pushText = (value: string) => {
    if (!value) {
      return;
    }
    stack[stack.length - 1].children.push({ kind: "text", value });
  };

  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(text)) !== null) {
    const fullMatch = match[0];
    const isClosing = match[1] === "/";
    const tagName = match[2];

    if (!hasOwnStyle(drawingStyles, tagName)) {
      continue;
    }

    if (match.index > lastIndex) {
      pushText(text.slice(lastIndex, match.index));
    }
    lastIndex = match.index + fullMatch.length;

    if (!isClosing) {
      stack.push({ tag: tagName, rawOpen: fullMatch, children: [] });
    } else {
      let matchIdx = -1;
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === tagName) {
          matchIdx = i;
          break;
        }
      }

      if (matchIdx === -1) {
        // Stray closing tag without matching open frame: preserve literally.
        pushText(fullMatch);
      } else {
        // Flatten any unclosed inner tags back into literal text before closing the matched tag.
        while (stack.length - 1 > matchIdx) {
          const unclosed = stack.pop()!;
          const parent = stack[stack.length - 1];
          parent.children.push({ kind: "text", value: unclosed.rawOpen });
          parent.children.push(...unclosed.children);
        }
        const closed = stack.pop()!;
        stack[stack.length - 1].children.push({
          kind: "styled",
          tag: closed.tag!,
          children: closed.children,
        });
      }
    }
  }

  if (lastIndex < text.length) {
    pushText(text.slice(lastIndex));
  }

  while (stack.length > 1) {
    const unclosed = stack.pop()!;
    const parent = stack[stack.length - 1];
    parent.children.push({ kind: "text", value: unclosed.rawOpen });
    parent.children.push(...unclosed.children);
  }

  const segments: ParsedStyleSegment[] = [];
  const flatten = (nodes: MarkupNode[], chain: string[]) => {
    for (const node of nodes) {
      if (node.kind === "text") {
        if (!node.value) {
          continue;
        }
        const prev = segments[segments.length - 1];
        if (prev && sameStyleChain(prev.styleChain, chain)) {
          prev.text += node.value;
        } else {
          segments.push({ text: node.value, styleChain: [...chain] });
        }
      } else {
        flatten(node.children, [...chain, node.tag]);
      }
    }
  };

  flatten(stack[0].children, []);
  return segments;
}

function applyDrawingStyle(
  baseFont: ResolvedFontStyle,
  baseColor: string,
  style: MultiStyleDrawingStyle | undefined,
  doc: Document | undefined,
  pkgBaseUrl: string,
  onFontLoaded: (() => void) | undefined,
  defaultFontFamily: string,
  onFontError?: FontLoadErrorHandler
): { font: ResolvedFontStyle; color: string } {
  if (!style || typeof style !== "object") {
    return { font: baseFont, color: baseColor };
  }

  let font = baseFont;
  if (typeof style.fontUri === "string" && style.fontUri.length > 0) {
    const targetSize =
      typeof style.fontSize === "number" && style.fontSize > 0
        ? Math.max(1, Math.trunc(style.fontSize))
        : baseFont.fontSize;
    font = doc
      ? resolveSimpleLabelFont(
          style.fontUri,
          targetSize,
          doc,
          pkgBaseUrl,
          onFontLoaded,
          defaultFontFamily,
          onFontError
        )
      : {
          fontFamily: defaultFontFamily,
          fontSize: targetSize,
          fontWeight: style.fontUri.toLowerCase().includes("bold") ? "700" : "400",
        };
  } else if (typeof style.fontSize === "number" && style.fontSize > 0) {
    font = {
      ...baseFont,
      fontSize: Math.max(1, Math.trunc(style.fontSize)),
    };
  }

  const parsedColor =
    style.color !== undefined ? parseRsgColor(style.color as string | number | null) : undefined;
  const color = parsedColor ?? baseColor;

  return { font, color };
}

function extractDrawingStyles(
  raw: HostPropValue
): Record<string, MultiStyleDrawingStyle> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  return raw as Record<string, MultiStyleDrawingStyle>;
}

function mergeLineRuns(runs: MeasuredRun[]): StyledTextRun[] {
  const merged: StyledTextRun[] = [];
  for (const run of runs) {
    if (!run.text) {
      continue;
    }
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.styleName === run.styleName &&
      prev.color === run.color &&
      prev.font.fontFamily === run.font.fontFamily &&
      prev.font.fontSize === run.font.fontSize &&
      prev.font.fontWeight === run.font.fontWeight
    ) {
      prev.text += run.text;
    } else {
      merged.push({
        text: run.text,
        styleName: run.styleName,
        font: run.font,
        color: run.color,
      });
    }
  }
  return merged;
}

function measureRunsWidth(runs: MeasuredRun[]): number {
  let total = 0;
  for (const r of runs) {
    total += r.measurer.measureWidth(r.text);
  }
  return total;
}

function measureRunsHeight(runs: MeasuredRun[], fallbackLineHeight: number): number {
  if (runs.length === 0) {
    return fallbackLineHeight;
  }
  let max = fallbackLineHeight;
  for (const r of runs) {
    if (r.measurer.lineHeight > max) {
      max = r.measurer.lineHeight;
    }
  }
  return max;
}

function splitParagraphIntoClusters(
  runs: MeasuredRun[],
  breakChars: Set<string>
): WordCluster[] {
  const clusters: WordCluster[] = [];
  let currentPieces: MeasuredRun[] = [];
  let currentIsWs: boolean | null = null;

  const flush = (breakAfter = false) => {
    if (currentPieces.length === 0) {
      return;
    }
    clusters.push({
      pieces: currentPieces,
      width: measureRunsWidth(currentPieces),
      isWhitespace: currentIsWs === true,
      breakAfter,
    });
    currentPieces = [];
    currentIsWs = null;
  };

  for (const run of runs) {
    let buf = "";
    const pushBuf = (isWs: boolean, forceBreakAfter = false) => {
      if (!buf) {
        return;
      }
      if (currentIsWs !== null && currentIsWs !== isWs) {
        flush(false);
      }
      currentIsWs = isWs;
      currentPieces.push({ ...run, text: buf });
      buf = "";
      if (forceBreakAfter) {
        flush(true);
      }
    };

    for (const ch of run.text) {
      const isWs = /\s/.test(ch);
      if (isWs) {
        if (buf && currentIsWs === false) {
          pushBuf(false);
        }
        if (currentIsWs === false) {
          flush(false);
        }
        buf += ch;
        currentIsWs = true;
      } else {
        if (buf && currentIsWs === true) {
          pushBuf(true);
        }
        if (currentIsWs === true) {
          flush(false);
        }
        buf += ch;
        currentIsWs = false;
        if (breakChars.has(ch)) {
          pushBuf(false, true);
        }
      }
    }

    if (buf) {
      pushBuf(currentIsWs === true);
    }
  }

  flush(false);
  return clusters;
}

function trimTrailingWhitespaceRuns(runs: MeasuredRun[]): MeasuredRun[] {
  const copy = runs.map((r) => ({ ...r }));
  while (copy.length > 0) {
    const last = copy[copy.length - 1];
    const trimmed = last.text.replace(/\s+$/, "");
    if (trimmed.length === 0) {
      copy.pop();
    } else {
      last.text = trimmed;
      break;
    }
  }
  return copy;
}

function wrapParagraph(
  runs: MeasuredRun[],
  maxWidth: number,
  breakChars: Set<string>,
  fallbackLineHeight: number
): MeasuredRun[][] {
  if (runs.length === 0) {
    return [[]];
  }

  const clusters = splitParagraphIntoClusters(runs, breakChars);
  const lines: MeasuredRun[][] = [];
  let lineRuns: MeasuredRun[] = [];
  let lineWidth = 0;

  const pushLine = () => {
    lines.push(trimTrailingWhitespaceRuns(lineRuns));
    lineRuns = [];
    lineWidth = 0;
  };

  for (const cluster of clusters) {
    if (cluster.isWhitespace) {
      if (lineRuns.length === 0 && lines.length > 0) {
        // Drop whitespace immediately following a soft wrap.
        continue;
      }
      if (lineWidth + cluster.width <= maxWidth) {
        lineRuns.push(...cluster.pieces);
        lineWidth += cluster.width;
      } else if (lineRuns.length > 0) {
        pushLine();
      }
      continue;
    }

    if (lineWidth + cluster.width <= maxWidth) {
      lineRuns.push(...cluster.pieces);
      lineWidth += cluster.width;
      continue;
    }

    if (lineRuns.length > 0) {
      pushLine();
      if (cluster.width <= maxWidth) {
        lineRuns.push(...cluster.pieces);
        lineWidth += cluster.width;
        continue;
      }
    }

    // Break an oversized single word across character boundaries.
    for (const piece of cluster.pieces) {
      let chunk = "";
      let chunkWidth = 0;
      for (const ch of piece.text) {
        const chW = piece.measurer.measureWidth(ch);
        if (lineWidth + chunkWidth + chW > maxWidth && (lineRuns.length > 0 || chunk.length > 0)) {
          if (chunk.length > 0) {
            lineRuns.push({ ...piece, text: chunk });
            chunk = "";
            chunkWidth = 0;
          }
          pushLine();
        }
        chunk += ch;
        chunkWidth += chW;
      }
      if (chunk.length > 0) {
        lineRuns.push({ ...piece, text: chunk });
        lineWidth += chunkWidth;
      }
    }
  }

  if (lineRuns.length > 0 || lines.length === 0) {
    lines.push(lineRuns);
  }

  void fallbackLineHeight;
  return lines;
}

function ellipsizeLine(
  runs: MeasuredRun[],
  maxWidth: number,
  ellipsisText: string,
  wordBoundary: boolean,
  baseRunTemplate: MeasuredRun
): MeasuredRun[] {
  const ellipsisTemplate = runs.length > 0 ? runs[runs.length - 1] : baseRunTemplate;
  const ellipsisWidth = ellipsisTemplate.measurer.measureWidth(ellipsisText);
  const budget = Math.max(0, maxWidth - ellipsisWidth);

  const kept: MeasuredRun[] = [];
  let usedWidth = 0;

  for (const run of runs) {
    const runWidth = run.measurer.measureWidth(run.text);
    if (usedWidth + runWidth <= budget) {
      kept.push({ ...run });
      usedWidth += runWidth;
      continue;
    }

    let partial = "";
    let partialW = 0;
    for (const ch of run.text) {
      const next = partial + ch;
      const nextW = run.measurer.measureWidth(next);
      if (usedWidth + nextW > budget) {
        break;
      }
      partial = next;
      partialW = nextW;
    }
    if (partial.length > 0) {
      kept.push({ ...run, text: partial });
      usedWidth += partialW;
    }
    break;
  }

  let finalRuns = trimTrailingWhitespaceRuns(kept);

  if (wordBoundary && finalRuns.length > 0) {
    const fullStr = finalRuns.map((r) => r.text).join("");
    const origStr = runs.map((r) => r.text).join("");
    const nextChar = origStr[fullStr.length];
    const cutMidWord = nextChar !== undefined && !/\s/.test(nextChar);
    if (cutMidWord) {
      const lastSpace = fullStr.search(/\s+\S*$/);
      if (lastSpace > 0) {
        const targetLen = lastSpace;
        const trimmed: MeasuredRun[] = [];
        let remaining = targetLen;
        for (const r of finalRuns) {
          if (remaining <= 0) {
            break;
          }
          if (r.text.length <= remaining) {
            trimmed.push(r);
            remaining -= r.text.length;
          } else {
            trimmed.push({ ...r, text: r.text.slice(0, remaining) });
            remaining = 0;
          }
        }
        finalRuns = trimTrailingWhitespaceRuns(trimmed);
      }
    }
  }

  const styleTarget = finalRuns.length > 0 ? finalRuns[finalRuns.length - 1] : ellipsisTemplate;
  finalRuns.push({
    ...styleTarget,
    text: ellipsisText,
  });

  return finalRuns;
}

export function computeMultiStyleLayout(
  props: Record<string, HostPropValue>,
  doc?: Document,
  options: {
    pkgBaseUrl?: string;
    onFontLoaded?: () => void;
    onFontError?: FontLoadErrorHandler;
    defaultFontFamily?: string;
    measurerFactory?: (font: ResolvedFontStyle) => TextMeasurer;
  } = {}
): MultiStyleLayoutResult {
  const pkgBaseUrl = options.pkgBaseUrl ?? "";
  const defaultFontFamily = options.defaultFontFamily ?? DEFAULT_SYSTEM_FONT_FAMILY;
  const makeMeasurer =
    options.measurerFactory ?? ((font: ResolvedFontStyle) => createTextMeasurer(font, doc));

  const drawingStyles = extractDrawingStyles(props.drawingStyles);
  let propFont: ResolvedFontStyle | null = null;
  if (doc) {
    propFont = resolveFontProp(
      props.font,
      doc,
      pkgBaseUrl,
      options.onFontLoaded,
      defaultFontFamily,
      options.onFontError
    );
  } else if (props.font && typeof props.font === "object" && "props" in props.font) {
    const fontProps = (props.font as { props?: Record<string, unknown> }).props;
    const rawSize =
      typeof fontProps?.size === "number" && fontProps.size > 0 ? fontProps.size : 28;
    const uri = typeof fontProps?.uri === "string" ? fontProps.uri : "";
    propFont = {
      fontFamily: defaultFontFamily,
      fontSize: Math.max(1, Math.trunc(rawSize)),
      fontWeight: uri.toLowerCase().includes("bold") ? "700" : "400",
    };
  }
  const initialFont: ResolvedFontStyle = propFont ?? {
    fontFamily: defaultFontFamily,
    fontSize: 28,
    fontWeight: "400",
  };
  const initialColor =
    parseRsgColor(props.color as string | number | null | undefined) ?? "#ffffff";

  const baseStyle = drawingStyles?.default
    ? applyDrawingStyle(
        initialFont,
        initialColor,
        drawingStyles.default,
        doc,
        pkgBaseUrl,
        options.onFontLoaded,
        defaultFontFamily,
        options.onFontError
      )
    : { font: initialFont, color: initialColor };

  const baseMeasurer = makeMeasurer(baseStyle.font);
  const baseTemplate: MeasuredRun = {
    text: "",
    styleName: null,
    font: baseStyle.font,
    color: baseStyle.color,
    measurer: baseMeasurer,
  };

  const rawText = typeof props.text === "string" ? normalizePuaGlyphs(props.text) : "";
  const explicitWidth = typeof props.width === "number" && props.width > 0 ? props.width : 0;
  const explicitHeight = typeof props.height === "number" && props.height > 0 ? props.height : 0;
  const wrap = props.wrap === true;
  const numLines =
    typeof props.numLines === "number" && props.numLines > 0 ? Math.trunc(props.numLines) : 0;
  const maxLines =
    typeof props.maxLines === "number" && props.maxLines > 0 ? Math.trunc(props.maxLines) : 0;
  const lineSpacing =
    typeof props.lineSpacing === "number" ? props.lineSpacing : defaultLineSpacing("fhd");
  const displayPartialLines = props.displayPartialLines === true;
  const wordBoundary = normalizeEllipsizeOnBoundary(props.ellipsizeOnBoundary);
  const ellipsisText =
    typeof props.ellipsisText === "string" && props.ellipsisText.length > 0
      ? props.ellipsisText
      : "...";
  const breakChars = new Set<string>(["-"]);
  if (typeof props.wordBreakChars === "string") {
    for (const ch of props.wordBreakChars) {
      breakChars.add(ch);
    }
  }

  const parsedSegments = parseMultiStyleMarkup(rawText, drawingStyles);

  // Split parsed segments across explicit newline boundaries into paragraphs.
  const paragraphs: MeasuredRun[][] = [[]];
  for (const segment of parsedSegments) {
    let resolved = baseStyle;
    for (const styleName of segment.styleChain) {
      resolved = applyDrawingStyle(
        resolved.font,
        resolved.color,
        drawingStyles?.[styleName],
        doc,
        pkgBaseUrl,
        options.onFontLoaded,
        defaultFontFamily,
        options.onFontError
      );
    }
    const measurer = makeMeasurer(resolved.font);
    const styleName =
      segment.styleChain.length > 0 ? segment.styleChain[segment.styleChain.length - 1] : null;

    const parts = segment.text.split(/\r?\n/);
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) {
        paragraphs.push([]);
      }
      if (parts[i].length > 0) {
        paragraphs[paragraphs.length - 1].push({
          text: parts[i],
          styleName,
          font: resolved.font,
          color: resolved.color,
          measurer,
        });
      }
    }
  }

  let allMeasuredLines: MeasuredRun[][];
  if (wrap && explicitWidth > 0) {
    allMeasuredLines = [];
    for (const para of paragraphs) {
      allMeasuredLines.push(...wrapParagraph(para, explicitWidth, breakChars, baseMeasurer.lineHeight));
    }
  } else {
    allMeasuredLines = rawText.length > 0 ? [paragraphs[0] ?? []] : [];
  }

  // Determine how many lines are visible given explicitHeight / numLines / maxLines.
  let maxVisibleLines = allMeasuredLines.length;
  if (!wrap) {
    maxVisibleLines = Math.min(allMeasuredLines.length, 1);
  } else if (explicitHeight > 0) {
    let usedH = 0;
    let count = 0;
    for (let i = 0; i < allMeasuredLines.length; i++) {
      const lh = measureRunsHeight(allMeasuredLines[i], baseMeasurer.lineHeight);
      const nextH = count === 0 ? lh : usedH + lineSpacing + lh;
      if (nextH <= explicitHeight) {
        usedH = nextH;
        count++;
      } else if (displayPartialLines && (count === 0 || usedH + lineSpacing < explicitHeight)) {
        count++;
        break;
      } else {
        break;
      }
    }
    maxVisibleLines = count;
  } else if (numLines > 0) {
    maxVisibleLines = Math.min(allMeasuredLines.length, numLines);
  } else if (maxLines > 0) {
    maxVisibleLines = Math.min(allMeasuredLines.length, maxLines);
  }

  let isTextEllipsized = false;
  const drawnMeasuredLines: MeasuredRun[][] = [];

  if (!wrap) {
    const single = allMeasuredLines[0];
    if (single) {
      const singleWidth = measureRunsWidth(single);
      if (explicitWidth > 0 && (singleWidth > explicitWidth || paragraphs.length > 1)) {
        isTextEllipsized = true;
        drawnMeasuredLines.push(
          ellipsizeLine(single, explicitWidth, ellipsisText, wordBoundary, baseTemplate)
        );
      } else {
        drawnMeasuredLines.push(single);
      }
    }
  } else {
    const truncated = allMeasuredLines.length > maxVisibleLines;
    for (let i = 0; i < maxVisibleLines; i++) {
      if (truncated && i === maxVisibleLines - 1 && explicitWidth > 0) {
        isTextEllipsized = true;
        drawnMeasuredLines.push(
          ellipsizeLine(
            allMeasuredLines[i],
            explicitWidth,
            ellipsisText,
            wordBoundary,
            baseTemplate
          )
        );
      } else {
        drawnMeasuredLines.push(allMeasuredLines[i]);
      }
    }
    if (truncated && maxVisibleLines === 0) {
      isTextEllipsized = true;
    }
  }

  const toPublicLine = (runs: MeasuredRun[]): MultiStyleLine => ({
    runs: mergeLineRuns(runs),
    width: measureRunsWidth(runs),
    height: measureRunsHeight(runs, baseMeasurer.lineHeight),
  });

  const publicAllLines = allMeasuredLines.map(toPublicLine);
  const publicDrawnLines = drawnMeasuredLines.map(toPublicLine);

  const maxLineWidth =
    publicDrawnLines.length > 0 ? Math.max(...publicDrawnLines.map((l) => l.width)) : 0;
  const drawnTotalHeight =
    publicDrawnLines.length > 0
      ? publicDrawnLines.reduce((sum, l) => sum + l.height, 0) +
        Math.max(0, publicDrawnLines.length - 1) * lineSpacing
      : 0;

  let computedHeight: number;
  if (explicitHeight > 0) {
    computedHeight = explicitHeight;
  } else if (wrap && numLines > 0) {
    const extraLines = Math.max(0, numLines - publicDrawnLines.length);
    const reservedHeight =
      drawnTotalHeight +
      extraLines * baseMeasurer.lineHeight +
      (publicDrawnLines.length > 0 ? extraLines : Math.max(0, extraLines - 1)) * lineSpacing;
    computedHeight = Math.max(drawnTotalHeight, reservedHeight);
  } else {
    computedHeight = drawnTotalHeight;
  }

  return {
    lines: publicAllLines,
    drawnLines: publicDrawnLines,
    isTextEllipsized,
    width: explicitWidth > 0 ? explicitWidth : maxLineWidth,
    height: computedHeight,
    lineHeight: baseMeasurer.lineHeight,
    lineSpacing,
  };
}

export function syncMultiStyleLabelDom(
  node: HostNode,
  el: HTMLElement,
  container: HTMLSpanElement,
  options: {
    pkgBaseUrl: string;
    defaultFontFamily?: string;
    onFontLoaded?: () => void;
    onFontError?: FontLoadErrorHandler;
    dispatchFieldChange: PosterFieldDispatcher;
  }
): MultiStyleLayoutResult {
  const { props } = node;
  const explicitWidth = typeof props.width === "number" && props.width > 0 ? props.width : 0;
  const explicitHeight = typeof props.height === "number" && props.height > 0 ? props.height : 0;
  const wrap = props.wrap === true;
  const numLines =
    typeof props.numLines === "number" && props.numLines > 0 ? Math.trunc(props.numLines) : 0;

  el.style.fontVariantNumeric = props.monospacedDigits === true ? "tabular-nums" : "";

  const layout = computeMultiStyleLayout(props, el.ownerDocument, {
    pkgBaseUrl: options.pkgBaseUrl,
    onFontLoaded: options.onFontLoaded,
    onFontError: options.onFontError,
    defaultFontFamily: options.defaultFontFamily,
  });

  node.measuredTextBounds = { width: layout.width, height: layout.height };
  el.style.lineHeight = `${layout.lineHeight}px`;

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

  container.dataset.rsgEllipsized = layout.isTextEllipsized ? "true" : "false";
  container.dataset.rsgLineCount = String(layout.drawnLines.length);

  const hasExplicitWidth = explicitWidth > 0;
  container.style.width = hasExplicitWidth ? "100%" : "auto";
  container.style.maxWidth = hasExplicitWidth ? "100%" : "none";
  container.style.overflow = hasExplicitWidth || explicitHeight > 0 ? "hidden" : "visible";
  container.textContent = "";

  const doc = el.ownerDocument;
  const appendRunSpans = (parent: HTMLElement, runs: StyledTextRun[]) => {
    for (const run of runs) {
      const span = doc.createElement("span");
      span.dataset.rsgStyleSpan = "";
      if (run.styleName) {
        span.dataset.rsgStyleName = run.styleName;
      }
      span.style.fontFamily = run.font.fontFamily;
      span.style.fontSize = `${run.font.fontSize}px`;
      span.style.fontWeight = run.font.fontWeight ?? "400";
      span.style.color = run.color;
      span.textContent = run.text;
      parent.appendChild(span);
    }
  };

  if (layout.drawnLines.length <= 1) {
    container.style.display = "block";
    container.style.flexDirection = "";
    container.style.gap = "";
    container.style.whiteSpace = "pre";
    const line = layout.drawnLines[0];
    if (line) {
      container.style.lineHeight = `${line.height}px`;
      appendRunSpans(container, line.runs);
    }
  } else {
    container.style.display = "flex";
    container.style.flexDirection = "column";
    container.style.gap = `${layout.lineSpacing}px`;
    container.style.whiteSpace = "normal";
    for (const line of layout.drawnLines) {
      const lineEl = doc.createElement("span");
      lineEl.dataset.rsgLabelLine = "";
      lineEl.style.display = "block";
      lineEl.style.width = "100%";
      lineEl.style.height = `${line.height}px`;
      lineEl.style.lineHeight = `${line.height}px`;
      lineEl.style.whiteSpace = "pre";
      appendRunSpans(lineEl, line.runs);
      container.appendChild(lineEl);
    }
  }

  let eventState = multiStyleEventStates.get(node.ref);
  if (!eventState) {
    eventState = {};
    multiStyleEventStates.set(node.ref, eventState);
  }
  if (eventState.isTextEllipsized !== layout.isTextEllipsized) {
    const dispatched = options.dispatchFieldChange(
      node.ref,
      "isTextEllipsized",
      layout.isTextEllipsized
    );
    if (dispatched) {
      eventState.isTextEllipsized = layout.isTextEllipsized;
    }
  }

  return layout;
}

export function cleanupMultiStyleLabelState(node: HostNode): void {
  multiStyleEventStates.delete(node.ref);
  node.measuredTextBounds = undefined;
}
