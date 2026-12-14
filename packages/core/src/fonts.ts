import { resolveAssetUrl } from "./assets.js";

export interface ResolvedFontStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight?: string;
}

export type FontLoadErrorHandler = (uri: string, resolvedUrl: string, error: unknown) => void;

export const DEFAULT_SYSTEM_FONT_FAMILY =
  "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

const SYSTEM_FONT_PRESETS: Record<string, { fontSize: number; fontWeight: string }> = {
  "font:SmallestSystemFont": { fontSize: 18, fontWeight: "400" },
  "font:SmallestBoldSystemFont": { fontSize: 18, fontWeight: "700" },
  "font:SmallSystemFont": { fontSize: 22, fontWeight: "400" },
  "font:SmallBoldSystemFont": { fontSize: 22, fontWeight: "700" },
  "font:MediumSystemFont": { fontSize: 28, fontWeight: "400" },
  "font:MediumBoldSystemFont": { fontSize: 28, fontWeight: "700" },
  "font:LargeSystemFont": { fontSize: 36, fontWeight: "400" },
  "font:LargeBoldSystemFont": { fontSize: 36, fontWeight: "700" },
  "font:ExtraLargeSystemFont": { fontSize: 48, fontWeight: "400" },
  "font:ExtraLargeBoldSystemFont": { fontSize: 48, fontWeight: "700" },
  "font:CaptionFont": { fontSize: 24, fontWeight: "400" },
  "font:ClosedCaptionFont": { fontSize: 24, fontWeight: "400" },
  "font:ThemeFont": { fontSize: 28, fontWeight: "400" },
};

const VARIABLE_SYSTEM_FONTS: Record<string, string> = {
  "font:SystemFontFile": "400",
  "font:BoldSystemFontFile": "700",
};

const docRegistries = new WeakMap<
  Document,
  {
    styleEl: HTMLStyleElement | null;
    uriToFamily: Map<string, string>;
    failedUrls: Map<string, unknown>;
    loadPromises: Map<string, Promise<void>>;
    counter: number;
  }
>();

function getDocRegistry(doc: Document) {
  let reg = docRegistries.get(doc);
  if (!reg) {
    reg = {
      styleEl: null,
      uriToFamily: new Map(),
      failedUrls: new Map(),
      loadPromises: new Map(),
      counter: 0,
    };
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

export function registerFontFace(
  uri: string,
  doc: Document,
  pkgBaseUrl = "",
  onFontLoaded?: () => void,
  onFontError?: FontLoadErrorHandler
): string {
  const url = resolveAssetUrl(uri, pkgBaseUrl);
  const reg = getDocRegistry(doc);
  const existing = reg.uriToFamily.get(url);
  if (existing) {
    if (reg.failedUrls.has(url)) {
      onFontError?.(uri, url, reg.failedUrls.get(url));
    }
    return existing;
  }

  const family = `rsg-font-${reg.counter++}`;
  reg.uriToFamily.set(url, family);

  let registeredViaApi = false;
  if (typeof FontFace !== "undefined" && doc.fonts) {
    try {
      const face = new FontFace(family, `url(${JSON.stringify(url)})`);
      doc.fonts.add(face);
      const loadPromise = face
        .load()
        .then(() => {
          onFontLoaded?.();
        })
        .catch((error) => {
          reg.failedUrls.set(url, error);
          onFontError?.(uri, url, error);
        });
      reg.loadPromises.set(url, loadPromise);
      registeredViaApi = true;
    } catch (error) {
      reg.failedUrls.set(url, error);
      onFontError?.(uri, url, error);
      registeredViaApi = false;
    }
  }

  if (!registeredViaApi) {
    appendFontFaceRule(doc, reg, family, url);
  }

  return family;
}

export async function waitForFontReady(
  fontProp: unknown,
  doc: Document | null,
  pkgBaseUrl = ""
): Promise<void> {
  if (!fontProp || !doc) {
    return;
  }

  let uri = "";
  if (typeof fontProp === "string") {
    uri = fontProp;
  } else if (typeof fontProp === "object" && "props" in fontProp) {
    const props = (fontProp as { props: Record<string, unknown> }).props;
    if (typeof props.uri === "string") {
      uri = props.uri;
    }
  }

  if (!uri || uri.startsWith("font:")) {
    return;
  }

  registerFontFace(uri, doc, pkgBaseUrl);
  const url = resolveAssetUrl(uri, pkgBaseUrl);
  const reg = getDocRegistry(doc);
  const pending = reg.loadPromises.get(url);
  if (pending) {
    await pending;
  }
}

export function resolveSimpleLabelFont(
  fontUri: unknown,
  fontSize: unknown,
  doc: Document,
  pkgBaseUrl = "",
  onFontLoaded?: () => void,
  defaultFontFamily = DEFAULT_SYSTEM_FONT_FAMILY,
  onFontError?: FontLoadErrorHandler
): ResolvedFontStyle {
  const uri = typeof fontUri === "string" ? fontUri : "";
  const explicitSize =
    typeof fontSize === "number" && fontSize > 0 ? Math.max(1, Math.trunc(fontSize)) : 28;
  const fallbackFamily = defaultFontFamily || DEFAULT_SYSTEM_FONT_FAMILY;

  if (!uri) {
    return { fontFamily: fallbackFamily, fontSize: explicitSize, fontWeight: "400" };
  }
  const fixedPreset = SYSTEM_FONT_PRESETS[uri];
  if (fixedPreset) {
    // Fixed-size system fonts ignore fontSize in RSG SimpleLabel/MultiStyleLabel.
    return { fontFamily: fallbackFamily, ...fixedPreset };
  }
  const variableWeight = VARIABLE_SYSTEM_FONTS[uri];
  if (variableWeight) {
    return { fontFamily: fallbackFamily, fontSize: explicitSize, fontWeight: variableWeight };
  }
  if (uri.startsWith("font:")) {
    return {
      fontFamily: fallbackFamily,
      fontSize: explicitSize,
      fontWeight: uri.toLowerCase().includes("bold") ? "700" : "400",
    };
  }
  const family = registerFontFace(uri, doc, pkgBaseUrl, onFontLoaded, onFontError);
  return {
    fontFamily: `"${family}", ${fallbackFamily}`,
    fontSize: explicitSize,
    fontWeight: "normal",
  };
}

export function resolveFontProp(
  fontProp: unknown,
  doc: Document,
  pkgBaseUrl = "",
  onFontLoaded?: () => void,
  defaultFontFamily = DEFAULT_SYSTEM_FONT_FAMILY,
  onFontError?: FontLoadErrorHandler
): ResolvedFontStyle | null {
  const fallbackFamily = defaultFontFamily || DEFAULT_SYSTEM_FONT_FAMILY;

  if (!fontProp) {
    return null;
  }

  if (typeof fontProp === "string") {
    const preset = SYSTEM_FONT_PRESETS[fontProp];
    if (preset) {
      return { fontFamily: fallbackFamily, ...preset };
    }
    const variableWeight = VARIABLE_SYSTEM_FONTS[fontProp];
    if (variableWeight) {
      return { fontFamily: fallbackFamily, fontSize: 28, fontWeight: variableWeight };
    }
    if (fontProp.startsWith("font:")) {
      return {
        fontFamily: fallbackFamily,
        fontSize: 28,
        fontWeight: fontProp.toLowerCase().includes("bold") ? "700" : "400",
      };
    }
    const family = registerFontFace(fontProp, doc, pkgBaseUrl, onFontLoaded, onFontError);
    return { fontFamily: `"${family}", ${fallbackFamily}`, fontSize: 28 };
  }

  if (typeof fontProp === "object" && "props" in fontProp) {
    const fontNode = fontProp as { props: Record<string, unknown> };
    const uri = typeof fontNode.props.uri === "string" ? fontNode.props.uri : "";
    // SceneGraph truncates fractional Font.size values to integer pixels.
    const rawSize = typeof fontNode.props.size === "number" && fontNode.props.size > 0 ? fontNode.props.size : 28;
    const size = Math.max(1, Math.trunc(rawSize));

    if (!uri) {
      return { fontFamily: fallbackFamily, fontSize: size, fontWeight: "400" };
    }
    if (uri.startsWith("font:")) {
      const preset = SYSTEM_FONT_PRESETS[uri];
      const variableWeight = VARIABLE_SYSTEM_FONTS[uri];
      return {
        fontFamily: fallbackFamily,
        fontSize: size,
        fontWeight:
          preset?.fontWeight ??
          variableWeight ??
          (uri.toLowerCase().includes("bold") ? "700" : "400"),
      };
    }

    const family = registerFontFace(uri, doc, pkgBaseUrl, onFontLoaded, onFontError);
    return {
      fontFamily: `"${family}", ${fallbackFamily}`,
      fontSize: size,
      fontWeight: "normal",
    };
  }

  return null;
}
