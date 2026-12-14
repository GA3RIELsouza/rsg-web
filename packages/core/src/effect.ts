import { parseRsgColor } from "./color.js";

export interface EffectProps {
  borderRadius?: number | number[];
  borderWidth?: number;
  borderPadding?: number;
  borderColor?: string | number;
  gradientStyle?: "none" | "linear" | "radial";
  gradientColors?: Array<string | number>;
  gradientStops?: number[];
  gradientAngle?: number;
  gradientCentre?: [number, number];
  gradientRadius?: [number, number];
  gradientFillContent?: boolean;
}

function parseRadii(raw: unknown): [number, number, number, number] | null {
  if (typeof raw === "number") {
    const r = Math.max(0, raw);
    return [r, r, r, r];
  }
  if (Array.isArray(raw)) {
    if (raw.length === 1 && typeof raw[0] === "number") {
      const r = Math.max(0, raw[0]);
      return [r, r, r, r];
    }
    if (raw.length >= 4 && raw.every((v) => typeof v === "number")) {
      return [
        Math.max(0, raw[0] as number),
        Math.max(0, raw[1] as number),
        Math.max(0, raw[2] as number),
        Math.max(0, raw[3] as number),
      ];
    }
  }
  return null;
}

function formatRadii(radii: [number, number, number, number], expand = 0): string {
  const [tl, tr, br, bl] = radii.map((r) => (r > 0 ? `${r + expand}px` : "0px"));
  return `${tl} ${tr} ${br} ${bl}`;
}

function buildGradient(props: EffectProps): string | null {
  const style = props.gradientStyle;
  if (!style || style === "none") {
    return null;
  }
  const colors = Array.isArray(props.gradientColors)
    ? props.gradientColors
        .map((c) => parseRsgColor(c))
        .filter((c): c is string => Boolean(c))
    : [];
  if (colors.length < 2) {
    return null;
  }

  const stops =
    Array.isArray(props.gradientStops) && props.gradientStops.length === colors.length
      ? props.gradientStops
      : null;

  const stopStrings = colors.map((color, i) => {
    if (!stops) {
      return color;
    }
    return `${color} ${(stops[i] * 100).toFixed(2)}%`;
  });

  if (style === "linear") {
    const angle = typeof props.gradientAngle === "number" ? props.gradientAngle : 0;
    return `linear-gradient(${angle}deg, ${stopStrings.join(", ")})`;
  }

  if (style === "radial") {
    const cx = Array.isArray(props.gradientCentre) ? props.gradientCentre[0] * 100 : 50;
    const cy = Array.isArray(props.gradientCentre) ? props.gradientCentre[1] * 100 : 50;
    const rx = Array.isArray(props.gradientRadius) ? props.gradientRadius[0] * 100 : 50;
    const ry = Array.isArray(props.gradientRadius) ? props.gradientRadius[1] * 100 : 50;
    return `radial-gradient(${rx}% ${ry}% at ${cx}% ${cy}%, ${stopStrings.join(", ")})`;
  }

  return null;
}

function getOrRemoveOuterBorder(
  el: HTMLElement,
  needed: boolean,
  doc: Document
): HTMLDivElement | null {
  let frame = el.querySelector<HTMLDivElement>(":scope > [data-rsg-effect-border]");
  if (!needed) {
    frame?.remove();
    return null;
  }
  if (!frame) {
    frame = doc.createElement("div");
    frame.dataset.rsgEffectBorder = "";
    Object.assign(frame.style, {
      position: "absolute",
      pointerEvents: "none",
      boxSizing: "border-box",
    });
    el.appendChild(frame);
  }
  return frame;
}

export function applyEffectStyles(
  el: HTMLElement,
  effectNode: { props: Record<string, unknown> } | null | undefined,
  doc: Document
): void {
  if (!effectNode) {
    el.style.borderRadius = "";
    el.style.boxShadow = "";
    el.style.backgroundImage = "";
    getOrRemoveOuterBorder(el, false, doc);
    return;
  }

  const props = effectNode.props as EffectProps;
  const radii = parseRadii(props.borderRadius);
  el.style.borderRadius = radii ? formatRadii(radii) : "";

  const borderWidth = typeof props.borderWidth === "number" && props.borderWidth > 0 ? props.borderWidth : 0;
  const borderPadding =
    typeof props.borderPadding === "number" && props.borderPadding > 0 ? props.borderPadding : 0;
  const borderColor = parseRsgColor(props.borderColor) ?? "#FFFFFFFF";

  if (borderWidth > 0 && borderPadding === 0) {
    // box-shadow draws outside the content box, follows border-radius, and never clips child nodes.
    el.style.boxShadow = `0 0 0 ${borderWidth}px ${borderColor}`;
    getOrRemoveOuterBorder(el, false, doc);
  } else if (borderWidth > 0 && borderPadding > 0) {
    el.style.boxShadow = "";
    const frame = getOrRemoveOuterBorder(el, true, doc)!;
    const offset = borderPadding + borderWidth;
    frame.style.inset = `-${offset}px`;
    frame.style.border = `${borderWidth}px solid ${borderColor}`;
    frame.style.borderRadius = radii ? formatRadii(radii, offset) : "";
  } else {
    el.style.boxShadow = "";
    getOrRemoveOuterBorder(el, false, doc);
  }

  if (props.gradientFillContent !== false) {
    const gradient = buildGradient(props);
    el.style.backgroundImage = gradient ?? "";
  } else {
    el.style.backgroundImage = "";
  }
}
