import type { FontMeasureApi, TmNodeRef } from "@roku-sdk/interfaces";
import { lineHeightFromExtents } from "@roku-sdk/text-layout";

import {
  DEFAULT_SYSTEM_FONT_FAMILY,
  resolveFontProp,
  waitForFontReady,
  type ResolvedFontStyle,
} from "../fonts.js";
import type { HostNode } from "../nodes.js";
import { estimateTextWidth, normalizePuaGlyphs } from "../textLayout.js";

export interface FontMeasureHostContext {
  resolveFontNode: (ref: TmNodeRef) => HostNode | undefined;
  getDocument: () => Document | null;
  getPkgBaseUrl: () => string;
  getDefaultFontFamily: () => string;
}

const hostContextStack: FontMeasureHostContext[] = [];
const canvasContexts = new WeakMap<Document, CanvasRenderingContext2D | null>();

export function registerFontMeasureHost(context: FontMeasureHostContext | null): () => void {
  if (!context) {
    return () => {};
  }
  hostContextStack.push(context);
  let active = true;
  return () => {
    if (!active) {
      return;
    }
    active = false;
    const idx = hostContextStack.lastIndexOf(context);
    if (idx !== -1) {
      hostContextStack.splice(idx, 1);
    }
  };
}

function getActiveContext(): FontMeasureHostContext | null {
  return hostContextStack.length > 0 ? hostContextStack[hostContextStack.length - 1] : null;
}

function resolveFontNodeFromAnyHost(ref: TmNodeRef): {
  node: HostNode | undefined;
  context: FontMeasureHostContext | null;
} {
  for (let i = hostContextStack.length - 1; i >= 0; i--) {
    const ctx = hostContextStack[i];
    const node = ctx.resolveFontNode(ref);
    if (node) {
      return { node, context: ctx };
    }
  }
  return { node: undefined, context: getActiveContext() };
}

function getCanvasContext(doc: Document | null): CanvasRenderingContext2D | null {
  if (!doc) {
    return null;
  }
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

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

interface ComputedFontMetrics {
  style: ResolvedFontStyle;
  oneLineHeight: number;
  ascent: number;
  descent: number;
  maxAdvance: number;
  underlinePosition: number;
  underlineThickness: number;
  ctx: CanvasRenderingContext2D | null;
  cssFont: string;
}

function resolveFontMetrics(fontRef: TmNodeRef): ComputedFontMetrics {
  const { node, context } = resolveFontNodeFromAnyHost(fontRef);
  const doc = context?.getDocument() ?? (typeof document !== "undefined" ? document : null);
  const pkgBaseUrl = context?.getPkgBaseUrl() ?? "";
  const defaultFontFamily = context?.getDefaultFontFamily() ?? DEFAULT_SYSTEM_FONT_FAMILY;

  let style: ResolvedFontStyle | null = null;
  if (node && doc) {
    style = resolveFontProp(node, doc, pkgBaseUrl, undefined, defaultFontFamily);
  } else if (node) {
    const rawSize = typeof node.props.size === "number" && node.props.size > 0 ? node.props.size : 28;
    const size = Math.max(1, Math.trunc(rawSize));
    const uri = typeof node.props.uri === "string" ? node.props.uri : "";
    const fontWeight = uri.toLowerCase().includes("bold") ? "700" : "400";
    style = { fontFamily: defaultFontFamily, fontSize: size, fontWeight };
  }

  const resolved: ResolvedFontStyle = style ?? {
    fontFamily: defaultFontFamily,
    fontSize: 28,
    fontWeight: "400",
  };

  const fontSize = Math.max(1, Math.trunc(resolved.fontSize || 28));
  const fontWeight = resolved.fontWeight ?? "400";
  const fontFamily = resolved.fontFamily || defaultFontFamily;
  const cssFont = `${fontWeight} ${fontSize}px ${fontFamily}`;

  const ctx = getCanvasContext(doc);
  let ascent = roundHalf(fontSize * 0.91);
  let descent = roundHalf(fontSize * 0.27);
  let oneLineHeight = lineHeightFromExtents(ascent, descent);
  let maxAdvance = Math.round(fontSize * 2);

  if (ctx) {
    ctx.font = cssFont;
    const sample = ctx.measureText("Hg");
    const boxAscent = sample.fontBoundingBoxAscent;
    const boxDescent = sample.fontBoundingBoxDescent;
    if (
      typeof boxAscent === "number" &&
      typeof boxDescent === "number" &&
      Number.isFinite(boxAscent) &&
      Number.isFinite(boxDescent) &&
      boxAscent > 0 &&
      boxDescent >= 0
    ) {
      ascent = boxAscent;
      descent = boxDescent;
      oneLineHeight = lineHeightFromExtents(ascent, descent);
    }
    const wideWidth = ctx.measureText("W").width;
    if (Number.isFinite(wideWidth) && wideWidth > 0) {
      maxAdvance = Math.ceil(Math.max(wideWidth * 1.5, fontSize * 1.5));
    }
  }

  // Verified on Roku OS 16.0.4: underlinePosition is negative (below baseline), underlineThickness >= 0.
  const underlineThickness = Math.max(1, roundHalf(fontSize * 0.055));
  const underlinePosition = -underlineThickness;

  return {
    style: { ...resolved, fontSize, fontWeight, fontFamily },
    oneLineHeight,
    ascent,
    descent,
    maxAdvance,
    underlinePosition,
    underlineThickness,
    ctx,
    cssFont,
  };
}

export function createFontMeasureApiShim(): FontMeasureApi {
  return {
    getOneLineWidth: (font: TmNodeRef, text: string, maxWidth: number): number => {
      if (!text || text.length === 0) {
        return 0;
      }
      const metrics = resolveFontMetrics(font);
      const normalized = normalizePuaGlyphs(text);
      let measured: number;
      if (metrics.ctx) {
        metrics.ctx.font = metrics.cssFont;
        measured = metrics.ctx.measureText(normalized).width;
      } else {
        measured = estimateTextWidth(normalized, metrics.style.fontSize, metrics.style.fontWeight);
      }
      // Verified on Roku OS 16.0.4: getOneLineWidth strictly clamps to maxWidth (including 0 and negative values).
      if (typeof maxWidth === "number" && Number.isFinite(maxWidth)) {
        return Math.min(measured, maxWidth);
      }
      return measured;
    },
    getOneLineHeight: (font: TmNodeRef): number => resolveFontMetrics(font).oneLineHeight,
    getAscent: (font: TmNodeRef): number => resolveFontMetrics(font).ascent,
    getDescent: (font: TmNodeRef): number => resolveFontMetrics(font).descent,
    getMaxAdvance: (font: TmNodeRef): number => resolveFontMetrics(font).maxAdvance,
    getUnderlinePosition: (font: TmNodeRef): number => resolveFontMetrics(font).underlinePosition,
    getUnderlineThickness: (font: TmNodeRef): number => resolveFontMetrics(font).underlineThickness,
    whenReady: async (font: TmNodeRef): Promise<void> => {
      const { node, context } = resolveFontNodeFromAnyHost(font);
      const doc = context?.getDocument() ?? (typeof document !== "undefined" ? document : null);
      const pkgBaseUrl = context?.getPkgBaseUrl() ?? "";
      if (!node || !doc) {
        return;
      }
      await waitForFontReady(node, doc, pkgBaseUrl);
    },
  };
}
