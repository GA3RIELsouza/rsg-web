import { parseRsgColor } from "./color.js";
import type { EffectProps } from "./effect.js";
import { parseMultiStyleMarkup } from "./multiStyleLabel.js";
import type { HostNode } from "./nodes.js";
import { getScrollableTextState } from "./scrollableText.js";
import { DEFAULT_STAGE_HEIGHT, DEFAULT_STAGE_WIDTH, type StageHandle } from "./stage.js";
import type { DomTreeHost } from "./treeApi.js";

export type StageScreenshotFormat = "png" | "svg";

export interface StageScreenshotOptions {
  /** Preferred output format (default: "png", falling back cleanly to "svg" when Canvas 2D is unavailable). */
  format?: StageScreenshotFormat;
  /** Override stage background color (defaults to stage backgroundColor or "#000000"). */
  backgroundColor?: string;
}

export interface StageScreenshotResult {
  dataUrl: string;
  mimeType: "image/png" | "image/svg+xml";
  width: number;
  height: number;
  format: StageScreenshotFormat;
  svg: string;
}

export interface StageScreenshotDownloadOptions extends StageScreenshotOptions {
  /** Custom download filename (defaults to `rsg-stage-<WxH>-<timestamp>.<ext>`). */
  fileName?: string;
}

export interface StageScreenshotDownloadResult extends StageScreenshotResult {
  fileName: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function toCssRgba(raw: unknown): string | null {
  const hex = parseRsgColor(raw as string | number | null | undefined);
  if (!hex) {
    return null;
  }
  const match = hex.match(/^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/);
  if (!match) {
    return hex;
  }
  const rgb = match[1];
  const alphaHex = match[2];
  if (!alphaHex || alphaHex.toLowerCase() === "ff") {
    return `#${rgb}`;
  }
  const r = parseInt(rgb.slice(0, 2), 16);
  const g = parseInt(rgb.slice(2, 4), 16);
  const b = parseInt(rgb.slice(4, 6), 16);
  const a = Math.round((parseInt(alphaHex, 16) / 255) * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function asTuple2(value: unknown): [number, number] | null {
  if (
    Array.isArray(value) &&
    value.length >= 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  ) {
    return [value[0], value[1]];
  }
  return null;
}

function asQuad4(value: unknown): [number, number, number, number] | null {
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
  return null;
}

function parseEffectRadii(raw: unknown): [number, number, number, number] | null {
  if (typeof raw === "number") {
    const r = Math.max(0, raw);
    return r > 0 ? [r, r, r, r] : null;
  }
  if (Array.isArray(raw)) {
    if (raw.length === 1 && typeof raw[0] === "number") {
      const r = Math.max(0, raw[0]);
      return r > 0 ? [r, r, r, r] : null;
    }
    if (raw.length >= 4 && raw.every((v) => typeof v === "number")) {
      const radii: [number, number, number, number] = [
        Math.max(0, raw[0] as number),
        Math.max(0, raw[1] as number),
        Math.max(0, raw[2] as number),
        Math.max(0, raw[3] as number),
      ];
      return radii.some((v) => v > 0) ? radii : null;
    }
  }
  return null;
}

function getEffectProps(node: HostNode): EffectProps | null {
  const effect = node.props.effect;
  if (effect && typeof effect === "object" && "props" in effect) {
    return (effect as { props: EffectProps }).props;
  }
  return null;
}

function resolveNodeDimensions(node: HostNode): { width: number; height: number } {
  const explicitW = typeof node.props.width === "number" && node.props.width > 0 ? node.props.width : 0;
  const explicitH =
    typeof node.props.height === "number" && node.props.height > 0 ? node.props.height : 0;
  const bitmapW =
    typeof node.runtimeFields?.bitmapWidth === "number" ? node.runtimeFields.bitmapWidth : 0;
  const bitmapH =
    typeof node.runtimeFields?.bitmapHeight === "number" ? node.runtimeFields.bitmapHeight : 0;

  return {
    width: explicitW || node.measuredTextBounds?.width || node.layoutBounds?.width || bitmapW || 0,
    height: explicitH || node.measuredTextBounds?.height || node.layoutBounds?.height || bitmapH || 0,
  };
}

function resolveFontInfo(
  node: HostNode,
  defaultFontFamily: string
): { fontSize: number; fontFamily: string; fontWeight: string } {
  let fontSize = 28;
  const fontProp = node.props.font;
  if (fontProp && typeof fontProp === "object" && "props" in fontProp) {
    const size = (fontProp as { props: Record<string, unknown> }).props.size;
    if (typeof size === "number" && size > 0) {
      fontSize = Math.floor(size);
    }
  } else if (typeof node.props.fontSize === "number" && node.props.fontSize > 0) {
    fontSize = Math.floor(node.props.fontSize);
  } else if (node.element?.style.fontSize) {
    const parsed = parseFloat(node.element.style.fontSize);
    if (Number.isFinite(parsed) && parsed > 0) {
      fontSize = Math.floor(parsed);
    }
  }

  const fontFamily = node.element?.style.fontFamily || defaultFontFamily || "sans-serif";
  const fontWeight = node.element?.style.fontWeight || "normal";
  return { fontSize, fontFamily, fontWeight };
}

function resolveLabelLines(node: HostNode): string[] {
  const rawText = typeof node.props.text === "string" ? node.props.text : "";
  if (!rawText) {
    return [];
  }
  if (node.tag === "multiStyleLabel") {
    const plain = parseMultiStyleMarkup(rawText)
      .map((seg) => seg.text)
      .join("");
    return plain ? plain.split(/\r?\n/) : [];
  }
  if (node.tag === "simpleLabel") {
    const idx = rawText.search(/[\r\n]/);
    return [idx >= 0 ? rawText.slice(0, idx) : rawText];
  }
  return rawText.split(/\r?\n/);
}

function buildRoundedRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  radii: [number, number, number, number]
): string {
  const maxR = Math.min(w / 2, h / 2);
  const [tl, tr, br, bl] = radii.map((r) => Math.min(Math.max(0, r), maxR));
  return [
    `M ${x + tl} ${y}`,
    `H ${x + w - tr}`,
    tr > 0 ? `A ${tr} ${tr} 0 0 1 ${x + w} ${y + tr}` : "",
    `V ${y + h - br}`,
    br > 0 ? `A ${br} ${br} 0 0 1 ${x + w - br} ${y + h}` : "",
    `H ${x + bl}`,
    bl > 0 ? `A ${bl} ${bl} 0 0 1 ${x} ${y + h - bl}` : "",
    `V ${y + tl}`,
    tl > 0 ? `A ${tl} ${tl} 0 0 1 ${x + tl} ${y}` : "",
    "Z",
  ]
    .filter(Boolean)
    .join(" ");
}

function buildSvgTransform(node: HostNode): string {
  if (node.tag === "anchor") {
    return "";
  }
  const parts: string[] = [];
  const translation = node.layoutTranslation ?? asTuple2(node.props.translation);
  if (translation && (translation[0] !== 0 || translation[1] !== 0)) {
    parts.push(`translate(${translation[0]} ${translation[1]})`);
  }
  const scale = asTuple2(node.props.scale);
  const rotation = typeof node.props.rotation === "number" ? node.props.rotation : 0;
  const center = asTuple2(node.props.scaleRotateCenter);
  const hasScale = Boolean(scale && (scale[0] !== 1 || scale[1] !== 1));
  const hasRotation = rotation !== 0;

  if (hasScale || hasRotation) {
    if (center && (center[0] !== 0 || center[1] !== 0)) {
      parts.push(`translate(${center[0]} ${center[1]})`);
    }
    if (hasScale && scale) {
      parts.push(`scale(${scale[0]} ${scale[1]})`);
    }
    if (hasRotation) {
      // SceneGraph rotation is counter-clockwise radians; SVG rotate is clockwise degrees.
      const deg = (-rotation * 180) / Math.PI;
      parts.push(`rotate(${Math.round(deg * 1000) / 1000})`);
    }
    if (center && (center[0] !== 0 || center[1] !== 0)) {
      parts.push(`translate(${-center[0]} ${-center[1]})`);
    }
  }

  return parts.join(" ");
}

function mapPosterPreserveAspectRatio(mode: unknown): string {
  switch (mode) {
    case "scaleToFit":
      return "xMidYMid meet";
    case "scaleToZoom":
      return "xMidYMid slice";
    default:
      return "none";
  }
}

function buildStageSvg(
  host: DomTreeHost,
  stage: StageHandle,
  backgroundColor: string
): string {
  const width = stage.width || DEFAULT_STAGE_WIDTH;
  const height = stage.height || DEFAULT_STAGE_HEIGHT;
  const defs: string[] = [];
  const body: string[] = [];
  let defSeq = 0;

  const registerGradient = (effect: EffectProps | null): string | null => {
    if (!effect || effect.gradientFillContent === false) {
      return null;
    }
    const style = effect.gradientStyle;
    if (!style || style === "none") {
      return null;
    }
    const colors = Array.isArray(effect.gradientColors)
      ? effect.gradientColors
          .map((c) => toCssRgba(c))
          .filter((c): c is string => Boolean(c))
      : [];
    if (colors.length < 2) {
      return null;
    }
    const stops =
      Array.isArray(effect.gradientStops) && effect.gradientStops.length === colors.length
        ? effect.gradientStops
        : colors.map((_, i) => i / (colors.length - 1));
    const id = `rsg-grad-${++defSeq}`;
    const stopMarkup = colors
      .map((color, i) => `<stop offset="${Math.round(stops[i] * 10000) / 100}%" stop-color="${escapeXml(color)}" />`)
      .join("");

    if (style === "linear") {
      const angle = typeof effect.gradientAngle === "number" ? effect.gradientAngle : 0;
      const rad = ((angle - 90) * Math.PI) / 180;
      const x1 = 50 - Math.cos(rad) * 50;
      const y1 = 50 - Math.sin(rad) * 50;
      const x2 = 50 + Math.cos(rad) * 50;
      const y2 = 50 + Math.sin(rad) * 50;
      defs.push(
        `<linearGradient id="${id}" x1="${x1.toFixed(1)}%" y1="${y1.toFixed(1)}%" x2="${x2.toFixed(1)}%" y2="${y2.toFixed(1)}%">${stopMarkup}</linearGradient>`
      );
      return `url(#${id})`;
    }

    if (style === "radial") {
      const cx = Array.isArray(effect.gradientCentre) ? effect.gradientCentre[0] * 100 : 50;
      const cy = Array.isArray(effect.gradientCentre) ? effect.gradientCentre[1] * 100 : 50;
      const r = Array.isArray(effect.gradientRadius)
        ? Math.max(effect.gradientRadius[0], effect.gradientRadius[1]) * 100
        : 50;
      defs.push(
        `<radialGradient id="${id}" cx="${cx.toFixed(1)}%" cy="${cy.toFixed(1)}%" r="${r.toFixed(1)}%">${stopMarkup}</radialGradient>`
      );
      return `url(#${id})`;
    }
    return null;
  };

  const renderShapeSvg = (
    x: number,
    y: number,
    w: number,
    h: number,
    radii: [number, number, number, number] | null,
    attrs: string
  ): string => {
    if (!radii) {
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${attrs} />`;
    }
    const uniform =
      radii[0] === radii[1] && radii[1] === radii[2] && radii[2] === radii[3];
    if (uniform) {
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radii[0]}" ry="${radii[0]}" ${attrs} />`;
    }
    return `<path d="${buildRoundedRectPath(x, y, w, h, radii)}" ${attrs} />`;
  };

  const renderEffectBorderSvg = (
    effect: EffectProps | null,
    w: number,
    h: number,
    radii: [number, number, number, number] | null
  ): string | null => {
    if (!effect || w <= 0 || h <= 0) {
      return null;
    }
    const borderWidth =
      typeof effect.borderWidth === "number" && effect.borderWidth > 0 ? effect.borderWidth : 0;
    if (borderWidth <= 0) {
      return null;
    }
    const borderPadding =
      typeof effect.borderPadding === "number" && effect.borderPadding > 0
        ? effect.borderPadding
        : 0;
    const borderColor = toCssRgba(effect.borderColor) ?? "#ffffff";
    const expand = borderPadding + borderWidth / 2;
    const expandedRadii: [number, number, number, number] | null = radii
      ? [
          radii[0] > 0 ? radii[0] + expand : 0,
          radii[1] > 0 ? radii[1] + expand : 0,
          radii[2] > 0 ? radii[2] + expand : 0,
          radii[3] > 0 ? radii[3] + expand : 0,
        ]
      : null;

    return renderShapeSvg(
      -expand,
      -expand,
      w + expand * 2,
      h + expand * 2,
      expandedRadii,
      `fill="none" stroke="${escapeXml(borderColor)}" stroke-width="${borderWidth}"`
    );
  };

  const visit = (node: HostNode): void => {
    if (node.isMetadata || node.props.visible === false) {
      return;
    }

    const attrs: string[] = [];
    const transform = buildSvgTransform(node);
    if (transform) {
      attrs.push(`transform="${escapeXml(transform)}"`);
    }
    if (typeof node.props.opacity === "number" && node.props.opacity < 1) {
      attrs.push(`opacity="${Math.max(0, node.props.opacity)}"`);
    }

    const clip = asQuad4(node.props.clippingRect);
    if (clip && (clip[2] > 0 || clip[3] > 0)) {
      const clipId = `rsg-clip-${++defSeq}`;
      defs.push(
        `<clipPath id="${clipId}"><rect x="${clip[0]}" y="${clip[1]}" width="${clip[2]}" height="${clip[3]}" /></clipPath>`
      );
      attrs.push(`clip-path="url(#${clipId})"`);
    }

    const wrapOpen = attrs.length > 0 ? `<g ${attrs.join(" ")}>` : "<g>";
    body.push(wrapOpen);

    const { width: w, height: h } = resolveNodeDimensions(node);
    const effect = getEffectProps(node);
    const radii = parseEffectRadii(effect?.borderRadius);

    if (node.tag === "rectangle" && w > 0 && h > 0) {
      const gradFill = registerGradient(effect);
      const fill = gradFill ?? toCssRgba(node.props.color) ?? "#ffffff";
      body.push(renderShapeSvg(0, 0, w, h, radii, `fill="${escapeXml(fill)}"`));
      const border = renderEffectBorderSvg(effect, w, h, radii);
      if (border) {
        body.push(border);
      }
    } else if (node.tag === "poster" && w > 0 && h > 0) {
      const imgEl = node.element?.querySelector<HTMLImageElement>(":scope > [data-rsg-poster-img]");
      const href = imgEl?.getAttribute("src") || (typeof node.props.uri === "string" ? node.props.uri : "");
      if (href) {
        let clipAttr = "";
        if (radii) {
          const clipId = `rsg-poster-clip-${++defSeq}`;
          defs.push(`<clipPath id="${clipId}">${renderShapeSvg(0, 0, w, h, radii, "")}</clipPath>`);
          clipAttr = ` clip-path="url(#${clipId})"`;
        }
        const par = mapPosterPreserveAspectRatio(node.props.loadDisplayMode);
        body.push(
          `<image href="${escapeXml(href)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="${par}"${clipAttr} />`
        );
      }
      const border = renderEffectBorderSvg(effect, w, h, radii);
      if (border) {
        body.push(border);
      }
    } else if (
      node.tag === "label" ||
      node.tag === "simpleLabel" ||
      node.tag === "multiStyleLabel" ||
      node.tag === "scrollingLabel" ||
      node.tag === "scrollableText"
    ) {
      const lines = resolveLabelLines(node);
      if (lines.length > 0) {
        const fill = toCssRgba(node.props.color) ?? "#ffffff";
        const { fontSize, fontFamily, fontWeight } = resolveFontInfo(node, stage.fontFamily);
        const lineHeight = Math.round(fontSize * 1.2);
        const horizAlign = typeof node.props.horizAlign === "string" ? node.props.horizAlign : "left";
        const vertAlign = typeof node.props.vertAlign === "string" ? node.props.vertAlign : "top";
        const anchor =
          horizAlign === "center" ? "middle" : horizAlign === "right" ? "end" : "start";
        let textX = 0;
        if (w > 0) {
          if (horizAlign === "center") textX = w / 2;
          else if (horizAlign === "right") textX = w;
        }
        const totalTextH = lines.length * lineHeight;
        let baseY = fontSize;
        if (h > 0) {
          if (vertAlign === "center") {
            baseY = Math.max(fontSize, (h - totalTextH) / 2 + fontSize);
          } else if (vertAlign === "bottom") {
            baseY = Math.max(fontSize, h - totalTextH + fontSize);
          }
        }
        if (node.tag === "scrollableText") {
          const scrollState = getScrollableTextState(node);
          if (scrollState && scrollState.scrollOffset > 0) {
            baseY -= scrollState.scrollOffset;
          }
        }

        let extraClipOpen = "";
        let extraClipClose = "";
        if (node.tag === "scrollableText" && w > 0 && h > 0) {
          const clipId = `rsg-scroll-clip-${++defSeq}`;
          defs.push(`<clipPath id="${clipId}"><rect x="0" y="0" width="${w}" height="${h}" /></clipPath>`);
          extraClipOpen = `<g clip-path="url(#${clipId})">`;
          extraClipClose = "</g>";
        }

        const tspans = lines
          .map(
            (line, idx) =>
              `<tspan x="${textX}" y="${Math.round(baseY + idx * lineHeight)}">${escapeXml(line)}</tspan>`
          )
          .join("");
        body.push(
          `${extraClipOpen}<text fill="${escapeXml(fill)}" font-size="${fontSize}" font-family="${escapeXml(fontFamily)}" font-weight="${escapeXml(fontWeight)}" text-anchor="${anchor}">${tspans}</text>${extraClipClose}`
        );
      }
      const border = renderEffectBorderSvg(effect, w, h, radii);
      if (border) {
        body.push(border);
      }
    } else if (node.tag === "video" && w > 0 && h > 0) {
      body.push(
        `<rect x="0" y="0" width="${w}" height="${h}" fill="#0f172a" stroke="#334155" stroke-width="2" />`
      );
      const stateText =
        typeof node.runtimeFields?.state === "string" ? node.runtimeFields.state : "video";
      body.push(
        `<text x="${Math.round(w / 2)}" y="${Math.round(h / 2)}" fill="#94a3b8" font-size="24" font-family="sans-serif" text-anchor="middle">${escapeXml(stateText)}</text>`
      );
      const border = renderEffectBorderSvg(effect, w, h, radii);
      if (border) {
        body.push(border);
      }
    } else if ((node.tag === "busySpinner" || node.tag === "blendedBusySpinner") && w > 0 && h > 0) {
      const r = Math.max(4, Math.min(w, h) / 2 - 4);
      const cx = w / 2;
      const cy = h / 2;
      const color = toCssRgba(node.props.color) ?? "#38bdf8";
      body.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${escapeXml(color)}" stroke-width="4" stroke-dasharray="${Math.round(r * 4)} ${Math.round(r * 2)}" />`
      );
    } else if (effect && w > 0 && h > 0) {
      const border = renderEffectBorderSvg(effect, w, h, radii);
      if (border) {
        body.push(border);
      }
    }

    for (const child of node.children) {
      visit(child);
    }
    body.push("</g>");
  };

  visit(host.rootNode);

  const defsMarkup = defs.length > 0 ? `<defs>${defs.join("")}</defs>` : "";
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    defsMarkup,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${escapeXml(backgroundColor)}" />`,
    ...body,
    "</svg>",
  ]
    .filter(Boolean)
    .join("\n");
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radii: [number, number, number, number]
): void {
  const maxR = Math.min(w / 2, h / 2);
  const [tl, tr, br, bl] = radii.map((r) => Math.min(Math.max(0, r), maxR));
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  if (br > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  if (bl > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  if (tl > 0) ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

function createCanvasGradient(
  ctx: CanvasRenderingContext2D,
  effect: EffectProps | null,
  w: number,
  h: number
): CanvasGradient | null {
  if (!effect || effect.gradientFillContent === false) {
    return null;
  }
  const style = effect.gradientStyle;
  if (!style || style === "none") {
    return null;
  }
  const colors = Array.isArray(effect.gradientColors)
    ? effect.gradientColors
        .map((c) => toCssRgba(c))
        .filter((c): c is string => Boolean(c))
    : [];
  if (colors.length < 2) {
    return null;
  }
  const stops =
    Array.isArray(effect.gradientStops) && effect.gradientStops.length === colors.length
      ? effect.gradientStops
      : colors.map((_, i) => i / (colors.length - 1));

  if (style === "linear" && typeof ctx.createLinearGradient === "function") {
    const angle = typeof effect.gradientAngle === "number" ? effect.gradientAngle : 0;
    const rad = ((angle - 90) * Math.PI) / 180;
    const dx = Math.cos(rad) * (w / 2);
    const dy = Math.sin(rad) * (h / 2);
    const grad = ctx.createLinearGradient(w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy);
    colors.forEach((c, i) => grad.addColorStop(Math.max(0, Math.min(1, stops[i])), c));
    return grad;
  }

  if (style === "radial" && typeof ctx.createRadialGradient === "function") {
    const cx = Array.isArray(effect.gradientCentre) ? effect.gradientCentre[0] * w : w / 2;
    const cy = Array.isArray(effect.gradientCentre) ? effect.gradientCentre[1] * h : h / 2;
    const r = Array.isArray(effect.gradientRadius)
      ? Math.max(effect.gradientRadius[0] * w, effect.gradientRadius[1] * h)
      : Math.max(w, h) / 2;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, r));
    colors.forEach((c, i) => grad.addColorStop(Math.max(0, Math.min(1, stops[i])), c));
    return grad;
  }

  return null;
}

function drawTreeToCanvas(
  ctx: CanvasRenderingContext2D,
  host: DomTreeHost,
  stage: StageHandle,
  backgroundColor: string,
  skipImages: boolean
): void {
  const width = stage.width || DEFAULT_STAGE_WIDTH;
  const height = stage.height || DEFAULT_STAGE_HEIGHT;
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, width, height);

  const canTransform =
    typeof ctx.save === "function" &&
    typeof ctx.restore === "function" &&
    typeof ctx.translate === "function";

  const drawEffectBorder = (
    effect: EffectProps | null,
    w: number,
    h: number,
    radii: [number, number, number, number] | null
  ) => {
    if (!effect || w <= 0 || h <= 0 || typeof ctx.stroke !== "function") {
      return;
    }
    const borderWidth =
      typeof effect.borderWidth === "number" && effect.borderWidth > 0 ? effect.borderWidth : 0;
    if (borderWidth <= 0) {
      return;
    }
    const borderPadding =
      typeof effect.borderPadding === "number" && effect.borderPadding > 0
        ? effect.borderPadding
        : 0;
    const expand = borderPadding + borderWidth / 2;
    ctx.strokeStyle = toCssRgba(effect.borderColor) ?? "#ffffff";
    ctx.lineWidth = borderWidth;
    if (radii && typeof ctx.beginPath === "function" && typeof ctx.quadraticCurveTo === "function") {
      const expandedRadii: [number, number, number, number] = [
        radii[0] > 0 ? radii[0] + expand : 0,
        radii[1] > 0 ? radii[1] + expand : 0,
        radii[2] > 0 ? radii[2] + expand : 0,
        radii[3] > 0 ? radii[3] + expand : 0,
      ];
      traceRoundedRect(ctx, -expand, -expand, w + expand * 2, h + expand * 2, expandedRadii);
      ctx.stroke();
    } else if (typeof ctx.strokeRect === "function") {
      ctx.strokeRect(-expand, -expand, w + expand * 2, h + expand * 2);
    }
  };

  const visit = (node: HostNode, parentAlpha: number): void => {
    if (node.isMetadata || node.props.visible === false) {
      return;
    }

    const opacity = typeof node.props.opacity === "number" ? node.props.opacity : 1;
    const alpha = parentAlpha * Math.max(0, Math.min(1, opacity));

    if (canTransform) {
      ctx.save();
    }

    if (node.tag !== "anchor" && canTransform) {
      const translation = node.layoutTranslation ?? asTuple2(node.props.translation);
      if (translation && (translation[0] !== 0 || translation[1] !== 0)) {
        ctx.translate(translation[0], translation[1]);
      }
      const scale = asTuple2(node.props.scale);
      const rotation = typeof node.props.rotation === "number" ? node.props.rotation : 0;
      const center = asTuple2(node.props.scaleRotateCenter);
      const hasScale = Boolean(scale && (scale[0] !== 1 || scale[1] !== 1));
      const hasRotation = rotation !== 0;

      if (hasScale || hasRotation) {
        if (center && (center[0] !== 0 || center[1] !== 0)) {
          ctx.translate(center[0], center[1]);
        }
        if (hasScale && scale && typeof ctx.scale === "function") {
          ctx.scale(scale[0], scale[1]);
        }
        if (hasRotation && typeof ctx.rotate === "function") {
          ctx.rotate(-rotation);
        }
        if (center && (center[0] !== 0 || center[1] !== 0)) {
          ctx.translate(-center[0], -center[1]);
        }
      }
    }

    const clip = asQuad4(node.props.clippingRect);
    if (
      clip &&
      (clip[2] > 0 || clip[3] > 0) &&
      typeof ctx.beginPath === "function" &&
      typeof ctx.rect === "function" &&
      typeof ctx.clip === "function"
    ) {
      ctx.beginPath();
      ctx.rect(clip[0], clip[1], clip[2], clip[3]);
      ctx.clip();
    }

    ctx.globalAlpha = alpha;
    const { width: w, height: h } = resolveNodeDimensions(node);
    const effect = getEffectProps(node);
    const radii = parseEffectRadii(effect?.borderRadius);

    if (node.tag === "rectangle" && w > 0 && h > 0) {
      const grad = createCanvasGradient(ctx, effect, w, h);
      ctx.fillStyle = grad ?? toCssRgba(node.props.color) ?? "#ffffff";
      if (
        radii &&
        typeof ctx.beginPath === "function" &&
        typeof ctx.quadraticCurveTo === "function" &&
        typeof ctx.fill === "function"
      ) {
        traceRoundedRect(ctx, 0, 0, w, h, radii);
        ctx.fill();
      } else {
        ctx.fillRect(0, 0, w, h);
      }
      drawEffectBorder(effect, w, h, radii);
    } else if (node.tag === "poster" && w > 0 && h > 0) {
      const imgEl = node.element?.querySelector<HTMLImageElement>(":scope > [data-rsg-poster-img]");
      if (
        !skipImages &&
        imgEl &&
        imgEl.complete &&
        imgEl.naturalWidth > 0 &&
        typeof ctx.drawImage === "function"
      ) {
        try {
          if (
            radii &&
            canTransform &&
            typeof ctx.beginPath === "function" &&
            typeof ctx.quadraticCurveTo === "function" &&
            typeof ctx.clip === "function"
          ) {
            ctx.save();
            traceRoundedRect(ctx, 0, 0, w, h, radii);
            ctx.clip();
            ctx.drawImage(imgEl, 0, 0, w, h);
            ctx.restore();
          } else {
            ctx.drawImage(imgEl, 0, 0, w, h);
          }
        } catch {
          // Skip unreadable or broken bitmap frames cleanly.
        }
      }
      drawEffectBorder(effect, w, h, radii);
    } else if (
      (node.tag === "label" ||
        node.tag === "simpleLabel" ||
        node.tag === "multiStyleLabel" ||
        node.tag === "scrollingLabel" ||
        node.tag === "scrollableText") &&
      typeof ctx.fillText === "function"
    ) {
      const lines = resolveLabelLines(node);
      if (lines.length > 0) {
        const { fontSize, fontFamily, fontWeight } = resolveFontInfo(node, stage.fontFamily);
        const lineHeight = Math.round(fontSize * 1.2);
        const horizAlign = typeof node.props.horizAlign === "string" ? node.props.horizAlign : "left";
        const vertAlign = typeof node.props.vertAlign === "string" ? node.props.vertAlign : "top";
        ctx.fillStyle = toCssRgba(node.props.color) ?? "#ffffff";
        ctx.font = `${fontWeight === "normal" ? "" : `${fontWeight} `}${fontSize}px ${fontFamily}`;
        ctx.textAlign =
          horizAlign === "center" ? "center" : horizAlign === "right" ? "right" : "left";

        let textX = 0;
        if (w > 0) {
          if (horizAlign === "center") textX = w / 2;
          else if (horizAlign === "right") textX = w;
        }
        const totalTextH = lines.length * lineHeight;
        let baseY = fontSize;
        if (h > 0) {
          if (vertAlign === "center") {
            baseY = Math.max(fontSize, (h - totalTextH) / 2 + fontSize);
          } else if (vertAlign === "bottom") {
            baseY = Math.max(fontSize, h - totalTextH + fontSize);
          }
        }
        if (node.tag === "scrollableText") {
          const scrollState = getScrollableTextState(node);
          if (scrollState && scrollState.scrollOffset > 0) {
            baseY -= scrollState.scrollOffset;
          }
        }
        lines.forEach((line, idx) => {
          ctx.fillText(line, textX, Math.round(baseY + idx * lineHeight));
        });
      }
      drawEffectBorder(effect, w, h, radii);
    } else if (node.tag === "video" && w > 0 && h > 0) {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, w, h);
      if (typeof ctx.fillText === "function") {
        const stateText =
          typeof node.runtimeFields?.state === "string" ? node.runtimeFields.state : "video";
        ctx.fillStyle = "#94a3b8";
        ctx.font = "24px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(stateText, Math.round(w / 2), Math.round(h / 2));
      }
      drawEffectBorder(effect, w, h, radii);
    } else if (
      (node.tag === "busySpinner" || node.tag === "blendedBusySpinner") &&
      w > 0 &&
      h > 0 &&
      typeof ctx.beginPath === "function" &&
      typeof ctx.arc === "function" &&
      typeof ctx.stroke === "function"
    ) {
      const r = Math.max(4, Math.min(w, h) / 2 - 4);
      ctx.strokeStyle = toCssRgba(node.props.color) ?? "#38bdf8";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 1.4);
      ctx.stroke();
    } else if (effect && w > 0 && h > 0) {
      drawEffectBorder(effect, w, h, radii);
    }

    for (const child of node.children) {
      visit(child, alpha);
    }

    if (canTransform) {
      ctx.restore();
    }
  };

  visit(host.rootNode, 1);
}

function tryRasterizePng(
  host: DomTreeHost,
  stage: StageHandle,
  backgroundColor: string
): string | null {
  const doc = stage.stage.ownerDocument;
  if (!doc || typeof doc.createElement !== "function") {
    return null;
  }

  const attempt = (skipImages: boolean): string | null => {
    const canvas = doc.createElement("canvas");
    canvas.width = stage.width || DEFAULT_STAGE_WIDTH;
    canvas.height = stage.height || DEFAULT_STAGE_HEIGHT;
    const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    if (!ctx || typeof ctx.fillRect !== "function" || typeof canvas.toDataURL !== "function") {
      return null;
    }
    drawTreeToCanvas(ctx, host, stage, backgroundColor, skipImages);
    const dataUrl = canvas.toDataURL("image/png");
    return typeof dataUrl === "string" && dataUrl.startsWith("data:image/png") ? dataUrl : null;
  };

  try {
    return attempt(false);
  } catch {
    // Retry without external image bitmaps if a cross-origin poster tainted the canvas.
    try {
      return attempt(true);
    } catch {
      return null;
    }
  }
}

export function captureStageScreenshot(
  host: DomTreeHost,
  stage: StageHandle,
  options: StageScreenshotOptions = {}
): StageScreenshotResult {
  const width = stage.width || DEFAULT_STAGE_WIDTH;
  const height = stage.height || DEFAULT_STAGE_HEIGHT;
  const backgroundColor = options.backgroundColor ?? (stage.stage.style.backgroundColor || "#000000");
  const svg = buildStageSvg(host, stage, backgroundColor);

  if (options.format !== "svg") {
    const pngDataUrl = tryRasterizePng(host, stage, backgroundColor);
    if (pngDataUrl) {
      return {
        dataUrl: pngDataUrl,
        mimeType: "image/png",
        width,
        height,
        format: "png",
        svg,
      };
    }
  }

  return {
    dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    mimeType: "image/svg+xml",
    width,
    height,
    format: "svg",
    svg,
  };
}

function formatScreenshotTimestamp(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

export function downloadStageScreenshot(
  host: DomTreeHost,
  stage: StageHandle,
  options: StageScreenshotDownloadOptions = {}
): StageScreenshotDownloadResult {
  const result = captureStageScreenshot(host, stage, options);
  const ext = result.format === "png" ? "png" : "svg";
  const fileName =
    options.fileName ??
    `rsg-stage-${result.width}x${result.height}-${formatScreenshotTimestamp(new Date())}.${ext}`;

  const doc = stage.wrapper.ownerDocument;
  const anchor = doc.createElement("a");
  anchor.dataset.rsgScreenshotDownload = "";
  anchor.href = result.dataUrl;
  anchor.download = fileName;
  anchor.style.display = "none";

  const mountTarget = doc.body ?? stage.wrapper;
  mountTarget.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
  }

  return {
    ...result,
    fileName,
  };
}
