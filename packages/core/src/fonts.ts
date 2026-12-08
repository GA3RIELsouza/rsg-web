import { resolveAssetUrl } from "./assets";

export interface ResolvedFontStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight?: string;
}

const SYSTEM_FONT_FAMILY =
  "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

const SYSTEM_FONTS: Record<string, ResolvedFontStyle> = {
  "font:SmallestSystemFont": { fontFamily: SYSTEM_FONT_FAMILY, fontSize: 18, fontWeight: "400" },
  "font:SmallestBoldSystemFont": { fontFamily: SYSTEM_FONT_FAMILY, fontSize: 18, fontWeight: "700" },
  "font:SmallSystemFont": { fontFamily: SYSTEM_FONT_FAMILY, fontSize: 22, fontWeight: "400" },
  "font:SmallBoldSystemFont": { fontFamily: SYSTEM_FONT_FAMILY, fontSize: 22, fontWeight: "700" },
  "font:MediumSystemFont": { fontFamily: SYSTEM_FONT_FAMILY, fontSize: 28, fontWeight: "400" },
  "font:MediumBoldSystemFont": { fontFamily: SYSTEM_FONT_FAMILY, fontSize: 28, fontWeight: "700" },
  "font:LargeSystemFont": { fontFamily: SYSTEM_FONT_FAMILY, fontSize: 36, fontWeight: "400" },
  "font:LargeBoldSystemFont": { fontFamily: SYSTEM_FONT_FAMILY, fontSize: 36, fontWeight: "700" },
};

const docRegistries = new WeakMap<
  Document,
  {
    styleEl: HTMLStyleElement | null;
    uriToFamily: Map<string, string>;
    counter: number;
  }
>();

function getDocRegistry(doc: Document) {
  let reg = docRegistries.get(doc);
  if (!reg) {
    reg = { styleEl: null, uriToFamily: new Map(), counter: 0 };
    docRegistries.set(doc, reg);
  }
  return reg;
}

function appendFontFaceRule(doc: Document, reg: ReturnType<typeof getDocRegistry>, family: string, url: string) {
  if (!reg.styleEl) {
    const styleEl = doc.createElement("style");
    styleEl.dataset.rsgFonts = "";
    (doc.head ?? doc.documentElement).appendChild(styleEl);
    reg.styleEl = styleEl;
  }
  const rule = `@font-face { font-family: "${family}"; src: url(${JSON.stringify(url)}); font-display: swap; }\n`;
  reg.styleEl.appendChild(doc.createTextNode(rule));
}

export function registerFontFace(uri: string, doc: Document, pkgBaseUrl = ""): string {
  const url = resolveAssetUrl(uri, pkgBaseUrl);
  const reg = getDocRegistry(doc);
  const existing = reg.uriToFamily.get(url);
  if (existing) {
    return existing;
  }

  const family = `rsg-font-${reg.counter++}`;
  reg.uriToFamily.set(url, family);

  let registeredViaApi = false;
  if (typeof FontFace !== "undefined" && doc.fonts) {
    try {
      const face = new FontFace(family, `url(${JSON.stringify(url)})`);
      doc.fonts.add(face);
      void face.load().catch(() => {});
      registeredViaApi = true;
    } catch {
      registeredViaApi = false;
    }
  }

  if (!registeredViaApi) {
    appendFontFaceRule(doc, reg, family, url);
  }

  return family;
}

export function resolveFontProp(
  fontProp: unknown,
  doc: Document,
  pkgBaseUrl = ""
): ResolvedFontStyle | null {
  if (!fontProp) {
    return null;
  }

  if (typeof fontProp === "string") {
    const preset = SYSTEM_FONTS[fontProp];
    if (preset) {
      return preset;
    }
    if (fontProp.startsWith("font:")) {
      return {
        fontFamily: SYSTEM_FONT_FAMILY,
        fontSize: 28,
        fontWeight: fontProp.toLowerCase().includes("bold") ? "700" : "400",
      };
    }
    const family = registerFontFace(fontProp, doc, pkgBaseUrl);
    return { fontFamily: `"${family}", ${SYSTEM_FONT_FAMILY}`, fontSize: 28 };
  }

  if (typeof fontProp === "object" && "props" in fontProp) {
    const fontNode = fontProp as { props: Record<string, unknown> };
    const uri = typeof fontNode.props.uri === "string" ? fontNode.props.uri : "";
    // SceneGraph truncates fractional Font.size values to integer pixels.
    const rawSize = typeof fontNode.props.size === "number" && fontNode.props.size > 0 ? fontNode.props.size : 28;
    const size = Math.max(1, Math.trunc(rawSize));

    if (!uri) {
      return { fontFamily: SYSTEM_FONT_FAMILY, fontSize: size, fontWeight: "400" };
    }
    if (uri.startsWith("font:")) {
      const preset = SYSTEM_FONTS[uri];
      return {
        fontFamily: SYSTEM_FONT_FAMILY,
        fontSize: size,
        fontWeight: preset?.fontWeight ?? (uri.toLowerCase().includes("bold") ? "700" : "400"),
      };
    }

    const family = registerFontFace(uri, doc, pkgBaseUrl);
    return {
      fontFamily: `"${family}", ${SYSTEM_FONT_FAMILY}`,
      fontSize: size,
      fontWeight: "normal",
    };
  }

  return null;
}
