import type { RemoteKeyName, VoiceInputParams } from "@roku-sdk/interfaces";

import { resolveAssetUrl } from "./assets.js";
import { parseRsgColor } from "./color.js";
import { DEFAULT_SYSTEM_FONT_FAMILY } from "./fonts.js";
import type { HostNode, HostPropValue } from "./nodes.js";
import { getRuntimeFileSystem, subscribeRuntimeVoiceInput } from "./runtime/shims.js";
import { DEFAULT_STAGE_WIDTH } from "./stage.js";

export const KEYBOARD_VISUAL_TAGS = new Set<string>([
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

export const KEY_GRID_ONLY_TAGS = new Set<string>(["dynamicKeyGrid", "keyGridExt"]);
export const FULL_KEYBOARD_TAGS = new Set<string>(["dynamicKeyboard", "keyboardExt"]);
export const MINI_KEYBOARD_TAGS = new Set<string>(["dynamicMiniKeyboard", "miniKeyboardExt"]);
export const PINPAD_TAGS = new Set<string>(["dynamicPinPad", "pinPadExt"]);
export const CUSTOM_KEYBOARD_TAGS = new Set<string>(["customKeyboard"]);
export const VOICE_TEXT_EDIT_BOX_TAGS = new Set<string>(["voiceTextEditBox"]);

export function isKeyboardTag(tag: string): boolean {
  return KEYBOARD_VISUAL_TAGS.has(tag);
}

export function isKeyGridTag(tag: string): boolean {
  return KEY_GRID_ONLY_TAGS.has(tag);
}

export function isVoiceTextEditBoxTag(tag: string): boolean {
  return VOICE_TEXT_EDIT_BOX_TAGS.has(tag);
}

export function isTextInputKeyboardTag(tag: string): boolean {
  return KEYBOARD_VISUAL_TAGS.has(tag) && !KEY_GRID_ONLY_TAGS.has(tag);
}

// ─── KDF (Key Definition File) Types & Registry ─────────────────────────────

export interface KdfKeySpec {
  label?: string;
  icon?: string;
  focusIcon?: string;
  strOut?: string;
  width?: number;
  widthFHD?: number;
  widthHD?: number;
  autoRepeat?: number;
  disabled?: boolean;
  mode?: string;
}

export interface KdfRowSpec {
  keys: KdfKeySpec[];
}

export interface KdfGridSpec {
  modes?: string | string[];
  rows: KdfRowSpec[];
}

export interface KdfSectionSpec {
  sectionWidthFHD?: number;
  sectionWidthHD?: number;
  grids: KdfGridSpec[];
}

export interface KeyboardDefinition {
  keyboardWidthFHD?: number;
  keyboardHeightFHD?: number;
  keyboardWidthHD?: number;
  keyboardHeightHD?: number;
  sections: KdfSectionSpec[];
}

export interface ResolvedGridKey {
  index: number;
  sectionIndex: number;
  row: number;
  col: number;
  value: string;
  displayLabel: string;
  x: number;
  y: number;
  width: number;
  height: number;
  disabled: boolean;
  isControl: boolean;
}

export interface ResolvedKeyGridLayout {
  width: number;
  height: number;
  keys: ResolvedGridKey[];
  rows: ResolvedGridKey[][];
}

export interface KeyboardPaletteColors {
  keyboardColor: string;
  primaryTextColor: string;
  secondaryItemColor: string;
  focusColor: string;
  focusItemColor: string;
}

const DEFAULT_KEYBOARD_PALETTE: KeyboardPaletteColors = {
  keyboardColor: "#262833",
  primaryTextColor: "#FEFEFE",
  secondaryItemColor: "#9EA3B5",
  focusColor: "#F5F7FA",
  focusItemColor: "#14161F",
};

const localKdfRegistry = new Map<string, KeyboardDefinition>();
const fetchedKdfCache = new Map<string, KeyboardDefinition>();
const pendingKdfFetches = new Set<string>();

function getGlobalKdfMap(): Record<string, KeyboardDefinition> | undefined {
  const g = globalThis as unknown as { __rsgWebKdfs?: Record<string, KeyboardDefinition> };
  return g.__rsgWebKdfs;
}

export function registerKeyboardDefinition(uri: string, definition: KeyboardDefinition): void {
  localKdfRegistry.set(uri, definition);
}

export function getRegisteredKeyboardDefinition(uri: string): KeyboardDefinition | undefined {
  const direct = localKdfRegistry.get(uri) ?? fetchedKdfCache.get(uri);
  if (direct) {
    return direct;
  }
  const globalMap = getGlobalKdfMap();
  if (globalMap && uri in globalMap) {
    return globalMap[uri];
  }
  return undefined;
}

export function resolveKeyboardDefinition(
  uriOrDef: unknown,
  pkgBaseUrl = "",
  onAsyncLoaded?: () => void
): KeyboardDefinition | null {
  if (!uriOrDef) {
    return null;
  }
  if (typeof uriOrDef === "object" && "sections" in uriOrDef && Array.isArray((uriOrDef as KeyboardDefinition).sections)) {
    return uriOrDef as KeyboardDefinition;
  }
  if (typeof uriOrDef !== "string") {
    return null;
  }
  const registered = getRegisteredKeyboardDefinition(uriOrDef);
  if (registered) {
    return registered;
  }

  // Check virtual FileSystem if seeded in tests or preview runtime.
  const vfs = getRuntimeFileSystem();
  if (vfs) {
    try {
      const content = vfs.readFile(uriOrDef);
      if (typeof content === "string") {
        const parsed = JSON.parse(content) as KeyboardDefinition;
        if (parsed && Array.isArray(parsed.sections)) {
          fetchedKdfCache.set(uriOrDef, parsed);
          return parsed;
        }
      }
    } catch {
      // Ignore parse/read errors and fall through to fetch.
    }
  }

  // Async fetch fallback in browser preview for pkg:/ or HTTP KDF URIs.
  if (typeof fetch === "function" && !pendingKdfFetches.has(uriOrDef)) {
    const url = resolveAssetUrl(uriOrDef, pkgBaseUrl);
    if (url && (url.startsWith("/") || /^https?:\/\//i.test(url) || url.startsWith("data:"))) {
      pendingKdfFetches.add(uriOrDef);
      void fetch(url)
        .then(async (res) => {
          if (!res.ok) {
            return;
          }
          const parsed = (await res.json()) as KeyboardDefinition;
          if (parsed && Array.isArray(parsed.sections)) {
            fetchedKdfCache.set(uriOrDef, parsed);
            onAsyncLoaded?.();
          }
        })
        .catch(() => {
          // Ignore network errors for optional external KDFs.
        })
        .finally(() => {
          pendingKdfFetches.delete(uriOrDef);
        });
    }
  }

  return null;
}

// ─── Clean-Room Built-In KDFs (Geometry verified on Roku OS 16.0.4) ─────────

const CONTROL_KEY_LABELS: Record<string, string> = {
  shift: "⇧",
  space: "␣",
  backspace: "⌫",
  left: "←",
  right: "→",
  clear: "Clear",
  capslock: "⇪",
  capsLock: "⇪",
  abc123: "abc123",
  symbols: "#$%",
  accents: "áéí",
  ChangeCase: "⇧",
  Next: "Next",
  Prev: "Prev",
  ToggleLang: "🌐",
};

const CONTROL_STR_OUTS = new Set<string>([
  "shift",
  "space",
  "backspace",
  "left",
  "right",
  "clear",
  "capslock",
  "abc123",
  "symbols",
  "accents",
  "changecase",
  "next",
  "prev",
  "togglelang",
]);

function makeRow(chars: string[]): KdfRowSpec {
  return { keys: chars.map((label) => ({ label })) };
}

export const BUILTIN_FULL_KEYBOARD_KDF: KeyboardDefinition = {
  keyboardWidthFHD: 1368,
  keyboardHeightFHD: 336,
  keyboardWidthHD: 912,
  keyboardHeightHD: 224,
  sections: [
    {
      sectionWidthFHD: 180,
      sectionWidthHD: 120,
      grids: [
        {
          rows: [
            { keys: [{ strOut: "shift" }] },
            { keys: [{ strOut: "space" }] },
            { keys: [{ strOut: "backspace", autoRepeat: 1 }] },
            { keys: [{ strOut: "left" }, { strOut: "right" }] },
          ],
        },
      ],
    },
    {
      sectionWidthFHD: 630,
      sectionWidthHD: 420,
      grids: [
        {
          modes: "ABC123Lower",
          rows: [
            makeRow(["a", "b", "c", "d", "e", "f", "g"]),
            makeRow(["h", "i", "j", "k", "l", "m", "n"]),
            makeRow(["o", "p", "q", "r", "s", "t", "u"]),
            makeRow(["v", "w", "x", "y", "z", "-", "_"]),
          ],
        },
        {
          modes: "ABC123Upper",
          rows: [
            makeRow(["A", "B", "C", "D", "E", "F", "G"]),
            makeRow(["H", "I", "J", "K", "L", "M", "N"]),
            makeRow(["O", "P", "Q", "R", "S", "T", "U"]),
            makeRow(["V", "W", "X", "Y", "Z", "-", "_"]),
          ],
        },
        {
          modes: "symbols",
          rows: [
            makeRow(["!", "@", "#", "$", "%", "^", "&"]),
            makeRow(["*", "(", ")", "-", "_", "=", "+"]),
            makeRow(["[", "]", "{", "}", "\\", "|", ";"]),
            makeRow([":", "'", '"', ",", ".", "/", "?"]),
          ],
        },
        {
          modes: "accents",
          rows: [
            makeRow(["á", "à", "â", "ä", "ã", "å", "æ"]),
            makeRow(["é", "è", "ê", "ë", "í", "ì", "î"]),
            makeRow(["ï", "ó", "ò", "ô", "ö", "õ", "ø"]),
            makeRow(["ú", "ù", "û", "ü", "ñ", "ç", "ß"]),
          ],
        },
      ],
    },
    {
      sectionWidthFHD: 270,
      sectionWidthHD: 180,
      grids: [
        {
          rows: [
            makeRow(["1", "2", "3"]),
            makeRow(["4", "5", "6"]),
            makeRow(["7", "8", "9"]),
            makeRow(["@", ".", "0"]),
          ],
        },
      ],
    },
    {
      sectionWidthFHD: 180,
      sectionWidthHD: 120,
      grids: [
        {
          rows: [
            { keys: [{ strOut: "capslock" }] },
            { keys: [{ strOut: "abc123" }] },
            { keys: [{ strOut: "symbols" }] },
            { keys: [{ strOut: "accents" }] },
          ],
        },
      ],
    },
  ],
};

export const BUILTIN_MINI_KEYBOARD_KDF: KeyboardDefinition = {
  keyboardWidthFHD: 576,
  keyboardHeightFHD: 630,
  keyboardWidthHD: 384,
  keyboardHeightHD: 420,
  sections: [
    {
      sectionWidthFHD: 576,
      sectionWidthHD: 384,
      grids: [
        {
          rows: [
            makeRow(["a", "b", "c", "d", "e", "f"]),
            makeRow(["g", "h", "i", "j", "k", "l"]),
            makeRow(["m", "n", "o", "p", "q", "r"]),
            makeRow(["s", "t", "u", "v", "w", "x"]),
            makeRow(["y", "z", "1", "2", "3", "4"]),
            makeRow(["5", "6", "7", "8", "9", "0"]),
            {
              keys: [
                { strOut: "clear" },
                { strOut: "space" },
                { strOut: "backspace", autoRepeat: 1 },
              ],
            },
          ],
        },
      ],
    },
  ],
};

export const BUILTIN_PINPAD_KDF: KeyboardDefinition = {
  keyboardWidthFHD: 495,
  keyboardHeightFHD: 300,
  keyboardWidthHD: 330,
  keyboardHeightHD: 200,
  sections: [
    {
      sectionWidthFHD: 495,
      sectionWidthHD: 330,
      grids: [
        {
          rows: [
            makeRow(["1", "2", "3"]),
            makeRow(["4", "5", "6"]),
            makeRow(["7", "8", "9"]),
            {
              keys: [
                { strOut: "clear" },
                { label: "0" },
                { strOut: "backspace", autoRepeat: 1 },
              ],
            },
          ],
        },
      ],
    },
  ],
};

// ─── Layout Computation & Navigation ────────────────────────────────────────

function matchesMode(gridModes: string | string[] | undefined, activeMode: string): boolean {
  if (!gridModes) {
    return true;
  }
  const normalizedTarget = activeMode.trim().toLowerCase();
  if (!normalizedTarget) {
    return false;
  }
  const rawList = Array.isArray(gridModes) ? gridModes : [gridModes];
  const tokens = rawList
    .flatMap((entry) => (typeof entry === "string" ? entry.split(/[,\s]+/) : []))
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  return tokens.includes(normalizedTarget);
}

function selectGridForSection(section: KdfSectionSpec, activeMode: string): KdfGridSpec | null {
  if (!section.grids || section.grids.length === 0) {
    return null;
  }
  const exact = section.grids.find((g) => g.modes && matchesMode(g.modes, activeMode));
  if (exact) {
    return exact;
  }
  const universal = section.grids.find((g) => !g.modes);
  if (universal) {
    return universal;
  }
  return section.grids[0] ?? null;
}

function formatKeyDisplayLabel(key: KdfKeySpec, shiftActive: boolean): string {
  if (typeof key.label === "string" && key.label.length > 0) {
    if (shiftActive && key.label.length === 1 && /^[a-z]$/.test(key.label)) {
      return key.label.toUpperCase();
    }
    return key.label;
  }
  if (typeof key.strOut === "string" && key.strOut.length > 0) {
    return CONTROL_KEY_LABELS[key.strOut] ?? key.strOut;
  }
  return "";
}

export function buildKeyGridLayout(
  kdf: KeyboardDefinition,
  activeMode: string,
  isHd: boolean,
  disabledKeys: Set<string>,
  shiftActive = false
): ResolvedKeyGridLayout {
  const totalWidth = isHd
    ? (kdf.keyboardWidthHD ?? Math.round((kdf.keyboardWidthFHD ?? 495) * (2 / 3)))
    : (kdf.keyboardWidthFHD ?? Math.round((kdf.keyboardWidthHD ?? 330) * 1.5));
  const totalHeight = isHd
    ? (kdf.keyboardHeightHD ?? Math.round((kdf.keyboardHeightFHD ?? 300) * (2 / 3)))
    : (kdf.keyboardHeightFHD ?? Math.round((kdf.keyboardHeightHD ?? 200) * 1.5));

  const sections = kdf.sections ?? [];
  const sectionCount = sections.length;
  const specifiedWidths = sections.map((s) =>
    isHd
      ? (s.sectionWidthHD ?? (s.sectionWidthFHD !== undefined ? Math.round(s.sectionWidthFHD * (2 / 3)) : undefined))
      : (s.sectionWidthFHD ?? (s.sectionWidthHD !== undefined ? Math.round(s.sectionWidthHD * 1.5) : undefined))
  );

  const knownWidthSum = specifiedWidths.reduce<number>((sum, w) => sum + (w ?? 0), 0);
  const unspecifiedCount = specifiedWidths.filter((w) => w === undefined).length;
  const gap =
    sectionCount > 1 && unspecifiedCount === 0 && totalWidth > knownWidthSum
      ? (totalWidth - knownWidthSum) / (sectionCount - 1)
      : sectionCount > 1
        ? (isHd ? 24 : 36)
        : 0;
  const remainingWidth = Math.max(0, totalWidth - knownWidthSum - gap * Math.max(0, sectionCount - 1));
  const fallbackSectionWidth = unspecifiedCount > 0 ? remainingWidth / unspecifiedCount : totalWidth;

  const keys: ResolvedGridKey[] = [];
  const rowMap = new Map<number, ResolvedGridKey[]>();
  let cursorX = 0;
  let globalIndex = 0;

  for (let sIdx = 0; sIdx < sectionCount; sIdx++) {
    const section = sections[sIdx]!;
    const secWidth = specifiedWidths[sIdx] ?? fallbackSectionWidth;
    const grid = selectGridForSection(section, activeMode);
    if (grid && Array.isArray(grid.rows) && grid.rows.length > 0) {
      const rowHeight = totalHeight / grid.rows.length;
      for (let rIdx = 0; rIdx < grid.rows.length; rIdx++) {
        const rowSpec = grid.rows[rIdx]!;
        const rowKeys = rowSpec.keys ?? [];
        if (rowKeys.length === 0) {
          continue;
        }
        const rawKeyWidths = rowKeys.map((k) =>
          isHd
            ? (k.widthHD ?? k.width)
            : (k.widthFHD ?? k.width)
        );
        const explicitSum = rawKeyWidths.reduce<number>((sum, w) => sum + (w ?? 0), 0);
        const autoCount = rawKeyWidths.filter((w) => w === undefined).length;
        const autoWidth = autoCount > 0 ? Math.max(0, secWidth - explicitSum) / autoCount : 0;

        let kx = cursorX;
        for (let kIdx = 0; kIdx < rowKeys.length; kIdx++) {
          const kSpec = rowKeys[kIdx]!;
          const kw = rawKeyWidths[kIdx] ?? autoWidth;
          const rawValue = kSpec.strOut ?? kSpec.label ?? "";
          const value =
            shiftActive && rawValue.length === 1 && /^[a-z]$/.test(rawValue)
              ? rawValue.toUpperCase()
              : rawValue;
          const displayLabel = formatKeyDisplayLabel(kSpec, shiftActive);
          const isControl = Boolean(
            kSpec.strOut && CONTROL_STR_OUTS.has(kSpec.strOut.toLowerCase())
          );
          const disabled = Boolean(kSpec.disabled) || disabledKeys.has(rawValue) || disabledKeys.has(value);
          const resolved: ResolvedGridKey = {
            index: globalIndex++,
            sectionIndex: sIdx,
            row: rIdx,
            col: 0,
            value,
            displayLabel,
            x: Math.round(kx),
            y: Math.round(rIdx * rowHeight),
            width: Math.round(kw),
            height: Math.round(rowHeight),
            disabled,
            isControl,
          };
          keys.push(resolved);
          let bucket = rowMap.get(rIdx);
          if (!bucket) {
            bucket = [];
            rowMap.set(rIdx, bucket);
          }
          bucket.push(resolved);
          kx += kw;
        }
      }
    }
    cursorX += secWidth + gap;
  }

  const sortedRowIndices = Array.from(rowMap.keys()).sort((a, b) => a - b);
  const rows: ResolvedGridKey[][] = sortedRowIndices.map((rIdx) => {
    const row = rowMap.get(rIdx)!;
    row.sort((a, b) => a.x - b.x);
    row.forEach((k, colIdx) => {
      k.col = colIdx;
    });
    return row;
  });

  return { width: totalWidth, height: totalHeight, keys, rows };
}

export function findKeyAtRowCol(
  layout: ResolvedKeyGridLayout,
  row: number,
  col: number
): ResolvedGridKey | null {
  const rowKeys = layout.rows[row];
  if (!rowKeys || rowKeys.length === 0) {
    return layout.keys[0] ?? null;
  }
  const clampedCol = Math.max(0, Math.min(col, rowKeys.length - 1));
  return rowKeys[clampedCol] ?? null;
}

export function navigateKeyGrid(
  layout: ResolvedKeyGridLayout,
  currentRow: number,
  currentCol: number,
  direction: "up" | "down" | "left" | "right",
  horizWrap: boolean,
  vertWrap: boolean
): { row: number; col: number; moved: boolean } {
  if (layout.rows.length === 0) {
    return { row: 0, col: 0, moved: false };
  }
  const safeRow = Math.max(0, Math.min(currentRow, layout.rows.length - 1));
  const rowKeys = layout.rows[safeRow]!;
  const safeCol = Math.max(0, Math.min(currentCol, rowKeys.length - 1));
  const currentKey = rowKeys[safeCol]!;

  if (direction === "left" || direction === "right") {
    const delta = direction === "left" ? -1 : 1;
    let nextCol = safeCol + delta;
    let attempts = 0;
    while (attempts < rowKeys.length) {
      if (nextCol < 0 || nextCol >= rowKeys.length) {
        if (!horizWrap) {
          return { row: safeRow, col: safeCol, moved: false };
        }
        nextCol = (nextCol + rowKeys.length) % rowKeys.length;
      }
      if (!rowKeys[nextCol]!.disabled) {
        return { row: safeRow, col: nextCol, moved: nextCol !== safeCol };
      }
      nextCol += delta;
      attempts++;
    }
    return { row: safeRow, col: safeCol, moved: false };
  }

  // Up / Down: find key in target row whose horizontal center is closest to current key's center.
  const delta = direction === "up" ? -1 : 1;
  const centerX = currentKey.x + currentKey.width / 2;
  let nextRow = safeRow + delta;
  let attempts = 0;
  while (attempts < layout.rows.length) {
    if (nextRow < 0 || nextRow >= layout.rows.length) {
      if (!vertWrap) {
        return { row: safeRow, col: safeCol, moved: false };
      }
      nextRow = (nextRow + layout.rows.length) % layout.rows.length;
    }
    const candidateRow = layout.rows[nextRow]!;
    let bestCol = -1;
    let bestDist = Infinity;
    for (let c = 0; c < candidateRow.length; c++) {
      const k = candidateRow[c]!;
      if (k.disabled) {
        continue;
      }
      const dist = Math.abs(k.x + k.width / 2 - centerX);
      if (dist < bestDist) {
        bestDist = dist;
        bestCol = c;
      }
    }
    if (bestCol !== -1) {
      return {
        row: nextRow,
        col: bestCol,
        moved: nextRow !== safeRow || bestCol !== safeCol,
      };
    }
    nextRow += delta;
    attempts++;
  }
  return { row: safeRow, col: safeCol, moved: false };
}

// ─── Text Editing Helpers ───────────────────────────────────────────────────

export function extractLiteralChar(key: RemoteKeyName): string | null {
  if (typeof key !== "string") {
    return null;
  }
  if (key.startsWith("Lit_")) {
    const raw = key.slice(4);
    try {
      const decoded = decodeURIComponent(raw);
      return decoded.length > 0 ? decoded : null;
    } catch {
      return raw.length > 0 ? raw : null;
    }
  }
  return null;
}

export function isBackspaceRemoteKey(key: RemoteKeyName): boolean {
  return key === "Backspace" || key === "backspace";
}

export function applyVoiceRegexFilter(text: string, filterPattern: unknown): string {
  if (typeof filterPattern !== "string" || filterPattern.length === 0) {
    return text;
  }
  try {
    const regex = new RegExp(filterPattern);
    let filtered = "";
    for (const ch of text) {
      if (regex.test(ch)) {
        filtered += ch;
      }
    }
    return filtered;
  } catch {
    return text;
  }
}

export function readKeyboardPalette(paletteProp: unknown): KeyboardPaletteColors {
  if (paletteProp && typeof paletteProp === "object" && "props" in paletteProp) {
    const node = paletteProp as HostNode;
    const colors = node.props.colors as Record<string, unknown> | undefined;
    if (colors) {
      return {
        keyboardColor:
          parseRsgColor(colors.keyboardColor as string) ??
          parseRsgColor(colors.dialogKeyboardColor as string) ??
          DEFAULT_KEYBOARD_PALETTE.keyboardColor,
        primaryTextColor:
          parseRsgColor(colors.primaryTextColor as string) ??
          parseRsgColor(colors.dialogTextColor as string) ??
          DEFAULT_KEYBOARD_PALETTE.primaryTextColor,
        secondaryItemColor:
          parseRsgColor(colors.secondaryItemColor as string) ??
          parseRsgColor(colors.dialogSecondaryItemColor as string) ??
          DEFAULT_KEYBOARD_PALETTE.secondaryItemColor,
        focusColor:
          parseRsgColor(colors.focusColor as string) ??
          parseRsgColor(colors.dialogFocusColor as string) ??
          DEFAULT_KEYBOARD_PALETTE.focusColor,
        focusItemColor:
          parseRsgColor(colors.focusItemColor as string) ??
          parseRsgColor(colors.dialogFocusItemColor as string) ??
          DEFAULT_KEYBOARD_PALETTE.focusItemColor,
      };
    }
  }
  return DEFAULT_KEYBOARD_PALETTE;
}

// ─── Shared Clean-Room DOM Renderers (also used by dialog.ts) ───────────────

export interface TextEditBoxRenderOptions {
  doc: Document;
  width: number;
  height: number;
  text: string;
  hintText: string;
  cursorPosition: number;
  maxTextLength: number;
  secureMode: boolean;
  showUnderscores: boolean;
  centerUnderscores: boolean;
  active: boolean;
  voiceEnabled: boolean;
  isDictating: boolean;
  leadingEllipsis: boolean;
  textColor?: string;
  hintTextColor?: string;
  backgroundColor?: string;
  defaultFontFamily?: string;
}

export function renderCleanRoomTextEditBox(opts: TextEditBoxRenderOptions): HTMLElement {
  const {
    doc,
    width,
    height,
    text,
    hintText,
    cursorPosition,
    maxTextLength,
    secureMode,
    showUnderscores,
    centerUnderscores,
    active,
    voiceEnabled,
    isDictating,
    leadingEllipsis,
    textColor = "#FEFEFE",
    hintTextColor = "#9EA3B5",
    backgroundColor = "#1B1D27",
    defaultFontFamily = DEFAULT_SYSTEM_FONT_FAMILY,
  } = opts;

  const box = doc.createElement("div");
  box.dataset.rsgTextEditBox = "";
  box.dataset.rsgTextboxText = text;
  box.dataset.rsgTextboxCursor = String(cursorPosition);
  box.dataset.rsgTextboxSecure = String(secureMode);
  box.dataset.rsgTextboxDictating = String(isDictating);
  if (showUnderscores) {
    box.dataset.rsgTextboxUnderscores = "true";
  }

  const fontSize = Math.max(18, Math.round(height * 0.42));
  Object.assign(box.style, {
    position: "relative",
    width: `${width}px`,
    height: `${height}px`,
    backgroundColor,
    border: isDictating
      ? "2px solid #5B9CFF"
      : active
        ? "2px solid rgba(245, 247, 250, 0.85)"
        : "2px solid rgba(255, 255, 255, 0.22)",
    borderRadius: "8px",
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    padding: voiceEnabled ? "0 64px 0 24px" : "0 24px",
    overflow: "hidden",
    fontFamily: defaultFontFamily,
    fontSize: `${fontSize}px`,
    color: text.length > 0 ? textColor : hintTextColor,
  });

  if (showUnderscores && maxTextLength > 0 && maxTextLength <= 16) {
    const slots = doc.createElement("div");
    slots.dataset.rsgUnderscores = "";
    Object.assign(slots.style, {
      display: "flex",
      alignItems: "center",
      justifyContent: centerUnderscores ? "center" : "flex-start",
      gap: "12px",
      width: "100%",
    });
    for (let i = 0; i < maxTextLength; i++) {
      const slot = doc.createElement("span");
      const ch = text[i];
      slot.textContent = ch !== undefined ? (secureMode ? "•" : ch) : "";
      Object.assign(slot.style, {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "32px",
        height: `${Math.round(height * 0.6)}px`,
        borderBottom: `3px solid ${i === cursorPosition && active ? "#FFFFFF" : "rgba(255,255,255,0.45)"}`,
        color: textColor,
        fontWeight: "600",
      });
      slots.appendChild(slot);
    }
    box.appendChild(slots);
  } else {
    const displayText =
      text.length > 0 ? (secureMode ? "•".repeat(text.length) : text) : hintText;
    const textSpan = doc.createElement("span");
    textSpan.dataset.rsgTextboxDisplay = "";
    Object.assign(textSpan.style, {
      display: "inline-block",
      whiteSpace: "pre",
      overflow: "hidden",
      textOverflow: "ellipsis",
      maxWidth: "100%",
      direction: leadingEllipsis && text.length > 0 ? "rtl" : "ltr",
      textAlign: "left",
    });

    if (text.length > 0 && active) {
      const safePos = Math.max(0, Math.min(cursorPosition, displayText.length));
      const before = doc.createElement("span");
      before.textContent = displayText.slice(0, safePos);
      const caret = doc.createElement("span");
      caret.dataset.rsgTextboxCaret = "";
      Object.assign(caret.style, {
        display: "inline-block",
        width: "2px",
        height: `${Math.round(fontSize * 1.1)}px`,
        backgroundColor: "#FFFFFF",
        verticalAlign: "text-bottom",
        margin: "0 1px",
      });
      const after = doc.createElement("span");
      after.textContent = displayText.slice(safePos);
      textSpan.appendChild(before);
      textSpan.appendChild(caret);
      textSpan.appendChild(after);
    } else {
      textSpan.textContent = displayText;
    }
    box.appendChild(textSpan);
  }

  if (voiceEnabled) {
    const mic = doc.createElement("span");
    mic.dataset.rsgVoiceMic = isDictating ? "listening" : "ready";
    mic.textContent = isDictating ? "🎙" : "🎤";
    Object.assign(mic.style, {
      position: "absolute",
      right: "16px",
      top: "50%",
      transform: "translateY(-50%)",
      fontSize: `${Math.max(16, Math.round(height * 0.36))}px`,
      opacity: isDictating ? "1" : "0.75",
    });
    box.appendChild(mic);
  }

  return box;
}

export interface KeyGridRenderOptions {
  doc: Document;
  layout: ResolvedKeyGridLayout;
  focusedRow: number;
  focusedCol: number;
  showFocus: boolean;
  palette: KeyboardPaletteColors;
  defaultFontFamily?: string;
  onKeyClick?: (key: ResolvedGridKey) => void;
}

export function renderCleanRoomKeyGrid(opts: KeyGridRenderOptions): HTMLElement {
  const {
    doc,
    layout,
    focusedRow,
    focusedCol,
    showFocus,
    palette,
    defaultFontFamily = DEFAULT_SYSTEM_FONT_FAMILY,
    onKeyClick,
  } = opts;

  const gridEl = doc.createElement("div");
  gridEl.dataset.rsgKeyGrid = "";
  Object.assign(gridEl.style, {
    position: "relative",
    width: `${layout.width}px`,
    height: `${layout.height}px`,
    backgroundColor: palette.keyboardColor,
    borderRadius: "10px",
    boxSizing: "border-box",
    fontFamily: defaultFontFamily,
  });

  for (const key of layout.keys) {
    const isFocused = showFocus && key.row === focusedRow && key.col === focusedCol;
    const keyEl = doc.createElement("button");
    keyEl.type = "button";
    keyEl.dataset.rsgKey = key.value;
    keyEl.dataset.rsgKeyRow = String(key.row);
    keyEl.dataset.rsgKeyCol = String(key.col);
    if (isFocused) {
      keyEl.dataset.rsgKeyFocused = "true";
    }
    if (key.disabled) {
      keyEl.dataset.rsgKeyDisabled = "true";
      keyEl.disabled = true;
    }
    keyEl.textContent = key.displayLabel;

    const pad = 4;
    const fontSize = Math.max(
      16,
      Math.min(32, Math.round(Math.min(key.height * 0.42, key.width * 0.38)))
    );
    Object.assign(keyEl.style, {
      position: "absolute",
      left: `${key.x + pad}px`,
      top: `${key.y + pad}px`,
      width: `${Math.max(12, key.width - pad * 2)}px`,
      height: `${Math.max(12, key.height - pad * 2)}px`,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      borderRadius: "6px",
      border: isFocused ? "2px solid #FFFFFF" : "1px solid rgba(255,255,255,0.12)",
      backgroundColor: isFocused
        ? palette.focusColor
        : key.isControl
          ? "rgba(255,255,255,0.12)"
          : "rgba(255,255,255,0.06)",
      color: isFocused
        ? palette.focusItemColor
        : key.disabled
          ? "rgba(255,255,255,0.28)"
          : palette.primaryTextColor,
      fontFamily: defaultFontFamily,
      fontSize: `${fontSize}px`,
      fontWeight: isFocused ? "700" : "500",
      cursor: key.disabled ? "default" : "pointer",
      outline: "none",
      padding: "0",
      boxSizing: "border-box",
    });

    if (onKeyClick && !key.disabled) {
      keyEl.addEventListener("click", () => onKeyClick(key));
    }
    gridEl.appendChild(keyEl);
  }

  return gridEl;
}

// ─── Keyboards & VoiceTextEditBox Controller ────────────────────────────────

export type KeyboardFieldDispatcher = (
  nodeRef: object,
  fieldName: string,
  value: unknown
) => boolean;

export interface KeyboardsControllerOptions {
  pkgBaseUrl: string;
  stageWidth?: number;
  defaultFontFamily?: string;
  dispatchFieldChange: KeyboardFieldDispatcher;
  markNodeDirty: (node: HostNode) => void;
  getFocusedNode: () => HostNode | null;
}

export interface KeyboardsController {
  syncNode: (node: HostNode) => void;
  notifyPropWritten: (node: HostNode, propName: string, value: HostPropValue) => void;
  handleKeyEvent: (node: HostNode, key: RemoteKeyName, press: boolean) => boolean;
  handleFocusChange: (node: HostNode, focused: boolean) => void;
  applyVoiceInput: (params: VoiceInputParams, targetNode?: HostNode) => boolean;
  removeNode: (node: HostNode) => void;
  setStageSize: (width: number) => void;
  dispose: () => void;
}

interface KeyboardNodeState {
  text: string;
  cursorPosition: number;
  row: number;
  col: number;
  mode: string;
  shiftOnce: boolean;
  capsLock: boolean;
  isDictating: boolean;
  disabledKeys: Set<string>;
  initTextApplied: boolean;
  lastEmittedKeyFocused: string | undefined;
}

function getDefaultMode(tag: string): string {
  if (FULL_KEYBOARD_TAGS.has(tag)) {
    return "ABC123Lower";
  }
  return "";
}

function getDefaultMaxLength(node: HostNode): number {
  const propMax = node.props.maxTextLength;
  if (typeof propMax === "number" && Number.isFinite(propMax) && propMax > 0) {
    return Math.floor(propMax);
  }
  if (PINPAD_TAGS.has(node.tag)) {
    return 4;
  }
  if (VOICE_TEXT_EDIT_BOX_TAGS.has(node.tag)) {
    return 15;
  }
  return 75;
}

function getDefaultHorizWrap(node: HostNode): boolean {
  if (typeof node.props.horizWrap === "boolean") {
    return node.props.horizWrap;
  }
  return FULL_KEYBOARD_TAGS.has(node.tag);
}

function getDefaultVertWrap(node: HostNode): boolean {
  if (typeof node.props.vertWrap === "boolean") {
    return node.props.vertWrap;
  }
  return false;
}

function isCustomModifierKey(key: string): boolean {
  const lk = key.toLowerCase();
  return (
    lk.startsWith("caps") ||
    lk === "abc123" ||
    lk === "symbols" ||
    lk === "accents" ||
    key === "ChangeCase" ||
    key === "Next" ||
    key === "Prev" ||
    key === "ToggleLang"
  );
}

export function createKeyboardsController(
  options: KeyboardsControllerOptions
): KeyboardsController {
  const { pkgBaseUrl, dispatchFieldChange, markNodeDirty, getFocusedNode } = options;
  const defaultFontFamily = options.defaultFontFamily ?? DEFAULT_SYSTEM_FONT_FAMILY;
  let stageWidth = options.stageWidth ?? DEFAULT_STAGE_WIDTH;

  const states = new Map<object, KeyboardNodeState>();
  const activeNodes = new Map<object, HostNode>();

  const isHd = () => stageWidth <= 1280;

  const getOrCreateState = (node: HostNode): KeyboardNodeState => {
    let state = states.get(node.ref);
    if (!state) {
      const initialText =
        typeof node.props.initText === "string"
          ? node.props.initText
          : typeof node.props.text === "string"
            ? node.props.text
            : "";
      const initialCursor =
        typeof node.props.cursorPosition === "number" && Number.isFinite(node.props.cursorPosition)
          ? Math.max(0, Math.min(Math.floor(node.props.cursorPosition), initialText.length))
          : initialText.length;
      state = {
        text: initialText,
        cursorPosition: initialCursor,
        row: 0,
        col: 0,
        mode: typeof node.props.mode === "string" ? node.props.mode : getDefaultMode(node.tag),
        shiftOnce: false,
        capsLock: false,
        isDictating: false,
        disabledKeys: new Set<string>(),
        initTextApplied: typeof node.props.initText === "string",
        lastEmittedKeyFocused: undefined,
      };
      states.set(node.ref, state);
    }
    return state;
  };

  const resolveKdfForNode = (node: HostNode): KeyboardDefinition => {
    if (FULL_KEYBOARD_TAGS.has(node.tag)) {
      return BUILTIN_FULL_KEYBOARD_KDF;
    }
    if (MINI_KEYBOARD_TAGS.has(node.tag)) {
      return BUILTIN_MINI_KEYBOARD_KDF;
    }
    if (PINPAD_TAGS.has(node.tag)) {
      return BUILTIN_PINPAD_KDF;
    }
    const loaded = resolveKeyboardDefinition(node.props.keyDefinitionUri, pkgBaseUrl, () => {
      markNodeDirty(node);
    });
    if (loaded) {
      return loaded;
    }
    return BUILTIN_FULL_KEYBOARD_KDF;
  };

  const getLayoutForNode = (node: HostNode, state: KeyboardNodeState): ResolvedKeyGridLayout => {
    const kdf = resolveKdfForNode(node);
    const activeMode =
      FULL_KEYBOARD_TAGS.has(node.tag) && state.capsLock && state.mode === "ABC123Lower"
        ? "ABC123Upper"
        : state.mode;
    return buildKeyGridLayout(kdf, activeMode, isHd(), state.disabledKeys, state.shiftOnce);
  };

  const emitKeyFocusedIfChanged = (node: HostNode, state: KeyboardNodeState, force = false) => {
    if (VOICE_TEXT_EDIT_BOX_TAGS.has(node.tag)) {
      return;
    }
    const layout = getLayoutForNode(node, state);
    const focusedKey = findKeyAtRowCol(layout, state.row, state.col);
    const keyVal = focusedKey?.value ?? "";
    if (!keyVal) {
      return;
    }
    if (force || state.lastEmittedKeyFocused !== keyVal) {
      state.lastEmittedKeyFocused = keyVal;
      dispatchFieldChange(node.ref, "keyFocused", keyVal);
    }
  };

  const commitTextEdit = (
    node: HostNode,
    state: KeyboardNodeState,
    nextText: string,
    nextCursor: number,
    cursorBeforeText: boolean
  ) => {
    const textChanged = nextText !== state.text;
    const cursorChanged = nextCursor !== state.cursorPosition;
    state.text = nextText;
    state.cursorPosition = nextCursor;
    node.props.text = nextText;
    node.props.cursorPosition = nextCursor;

    if (VOICE_TEXT_EDIT_BOX_TAGS.has(node.tag)) {
      // Hardware-verified event order on Roku OS 16.0.4:
      // Insert: text -> cursorPosition. Backspace / clearOnDownKey: cursorPosition -> text.
      if (cursorBeforeText) {
        if (cursorChanged) {
          dispatchFieldChange(node.ref, "cursorPosition", nextCursor);
        }
        if (textChanged) {
          dispatchFieldChange(node.ref, "text", nextText);
        }
      } else {
        if (textChanged) {
          dispatchFieldChange(node.ref, "text", nextText);
        }
        if (cursorChanged) {
          dispatchFieldChange(node.ref, "cursorPosition", nextCursor);
        }
      }
    } else if (textChanged) {
      dispatchFieldChange(node.ref, "text", nextText);
    }

    syncNode(node);
  };

  const insertStringIntoNode = (node: HostNode, state: KeyboardNodeState, chunk: string): boolean => {
    if (chunk.length === 0) {
      return false;
    }
    const filtered = PINPAD_TAGS.has(node.tag) ? chunk.replace(/[^0-9]/g, "") : chunk;
    if (filtered.length === 0) {
      return false;
    }
    const maxLen = getDefaultMaxLength(node);
    const available = Math.max(0, maxLen - state.text.length);
    if (available <= 0) {
      return true;
    }
    const toInsert = filtered.slice(0, available);
    const pos = Math.max(0, Math.min(state.cursorPosition, state.text.length));
    const nextText = state.text.slice(0, pos) + toInsert + state.text.slice(pos);
    const nextCursor = pos + toInsert.length;
    commitTextEdit(node, state, nextText, nextCursor, false);
    return true;
  };

  const applyBackspace = (node: HostNode, state: KeyboardNodeState): boolean => {
    const pos = Math.max(0, Math.min(state.cursorPosition, state.text.length));
    if (pos === 0 || state.text.length === 0) {
      return true;
    }
    const nextText = state.text.slice(0, pos - 1) + state.text.slice(pos);
    const nextCursor = pos - 1;
    commitTextEdit(node, state, nextText, nextCursor, true);
    return true;
  };

  const applyClear = (node: HostNode, state: KeyboardNodeState): boolean => {
    if (state.text.length === 0 && state.cursorPosition === 0) {
      return true;
    }
    commitTextEdit(node, state, "", 0, true);
    return true;
  };

  const submitGridKey = (node: HostNode, state: KeyboardNodeState, key: ResolvedGridKey): boolean => {
    if (key.disabled) {
      return true;
    }

    if (KEY_GRID_ONLY_TAGS.has(node.tag)) {
      dispatchFieldChange(node.ref, "keySelected", key.value);
      syncNode(node);
      return true;
    }

    const lower = key.value.toLowerCase();

    if (CUSTOM_KEYBOARD_TAGS.has(node.tag)) {
      // Match CustomKeyboard.brs semantics verbatim.
      if (isCustomModifierKey(key.value)) {
        dispatchFieldChange(node.ref, "keySelectedValue", { key: key.value });
        syncNode(node);
        return true;
      }

      if (state.mode === "month" || state.mode === "year") {
        let formatted = key.value;
        commitTextEdit(node, state, formatted, formatted.length, false);
        if (state.mode === "month" && formatted.length === 1) {
          formatted = `0${formatted}`;
          commitTextEdit(node, state, formatted, formatted.length, false);
        } else if (state.mode === "year" && formatted.length === 2) {
          const century = String(new Date().getFullYear()).slice(0, 2);
          if (Number(formatted) !== Number(century)) {
            formatted = `${century}${formatted}`;
            commitTextEdit(node, state, formatted, formatted.length, false);
          }
        }
        dispatchFieldChange(node.ref, "keySelectedValue", { key: key.value });
        syncNode(node);
        return true;
      }

      dispatchFieldChange(node.ref, "keySelectedValue", { key: key.value });

      if (lower === "space") {
        return insertStringIntoNode(node, state, " ");
      }
      if (lower === "backspace") {
        return applyBackspace(node, state);
      }
      if (lower === "clear") {
        return applyClear(node, state);
      }
      if (lower === "left") {
        const nextCursor = Math.max(0, state.cursorPosition - 1);
        if (nextCursor !== state.cursorPosition) {
          state.cursorPosition = nextCursor;
          node.props.cursorPosition = nextCursor;
          dispatchFieldChange(node.ref, "cursorPosition", nextCursor);
          syncNode(node);
        }
        return true;
      }
      if (lower === "right") {
        const nextCursor = Math.min(state.text.length, state.cursorPosition + 1);
        if (nextCursor !== state.cursorPosition) {
          state.cursorPosition = nextCursor;
          node.props.cursorPosition = nextCursor;
          dispatchFieldChange(node.ref, "cursorPosition", nextCursor);
          syncNode(node);
        }
        return true;
      }
      return insertStringIntoNode(node, state, key.value);
    }

    // Built-in DynamicKeyboard / DynamicMiniKeyboard / DynamicPinPad
    if (lower === "shift") {
      state.shiftOnce = !state.shiftOnce;
      syncNode(node);
      return true;
    }
    if (lower === "capslock") {
      state.capsLock = !state.capsLock;
      state.shiftOnce = false;
      state.mode = state.capsLock ? "ABC123Upper" : "ABC123Lower";
      syncNode(node);
      return true;
    }
    if (lower === "abc123") {
      state.mode = state.capsLock ? "ABC123Upper" : "ABC123Lower";
      syncNode(node);
      return true;
    }
    if (lower === "symbols") {
      state.mode = "symbols";
      state.shiftOnce = false;
      syncNode(node);
      return true;
    }
    if (lower === "accents") {
      state.mode = "accents";
      state.shiftOnce = false;
      syncNode(node);
      return true;
    }
    if (lower === "space") {
      return insertStringIntoNode(node, state, " ");
    }
    if (lower === "backspace") {
      return applyBackspace(node, state);
    }
    if (lower === "clear") {
      return applyClear(node, state);
    }
    if (lower === "left") {
      state.cursorPosition = Math.max(0, state.cursorPosition - 1);
      syncNode(node);
      return true;
    }
    if (lower === "right") {
      state.cursorPosition = Math.min(state.text.length, state.cursorPosition + 1);
      syncNode(node);
      return true;
    }

    const wasShiftOnce = state.shiftOnce;
    state.shiftOnce = false;
    const inserted = insertStringIntoNode(node, state, key.value);
    if (wasShiftOnce) {
      syncNode(node);
    }
    return inserted;
  };

  const syncNode = (node: HostNode): void => {
    if (!node.element || !KEYBOARD_VISUAL_TAGS.has(node.tag)) {
      return;
    }
    activeNodes.set(node.ref, node);
    const state = getOrCreateState(node);
    const el = node.element;
    const hd = isHd();
    const scale = hd ? 2 / 3 : 1;

    el.innerHTML = "";

    if (VOICE_TEXT_EDIT_BOX_TAGS.has(node.tag)) {
      const boxWidth =
        typeof node.props.voiceTextBoxWidth === "number" && node.props.voiceTextBoxWidth > 0
          ? node.props.voiceTextBoxWidth
          : typeof node.props.width === "number" && node.props.width > 0
            ? node.props.width
            : Math.round(555 * scale);
      const boxHeight =
        typeof node.props.height === "number" && node.props.height > 0
          ? node.props.height
          : Math.round(79 * scale);

      node.layoutBounds = { x: 0, y: 0, width: boxWidth, height: boxHeight };
      el.style.width = `${boxWidth}px`;
      el.style.height = `${boxHeight}px`;

      const textColor =
        parseRsgColor(node.props.textColor as string | number | undefined) ?? "#FEFEFE";
      const hintTextColor =
        parseRsgColor(node.props.hintTextColor as string | number | undefined) ?? "#9EA3B5";
      const boxEl = renderCleanRoomTextEditBox({
        doc: el.ownerDocument,
        width: boxWidth,
        height: boxHeight,
        text: state.text,
        hintText: typeof node.props.hintText === "string" ? node.props.hintText : "",
        cursorPosition: state.cursorPosition,
        maxTextLength: getDefaultMaxLength(node),
        secureMode: Boolean(node.props.secureMode),
        showUnderscores: Boolean(node.props.showUnderscores),
        centerUnderscores: Boolean(node.props.centerUnderscores),
        active: Boolean(node.props.active) || node.focused,
        voiceEnabled: Boolean(node.props.voiceEnabled),
        isDictating: state.isDictating,
        leadingEllipsis: Boolean(node.props.leadingEllipsis),
        textColor,
        hintTextColor,
        defaultFontFamily,
      });
      el.appendChild(boxEl);
      return;
    }

    const layout = getLayoutForNode(node, state);
    if (layout.rows.length > 0) {
      state.row = Math.max(0, Math.min(state.row, layout.rows.length - 1));
      state.col = Math.max(0, Math.min(state.col, layout.rows[state.row]!.length - 1));
    }

    const palette = readKeyboardPalette(node.props.palette);
    const showTextBox =
      !KEY_GRID_ONLY_TAGS.has(node.tag) &&
      !(CUSTOM_KEYBOARD_TAGS.has(node.tag) && node.props.hideTextBox === true);

    const textBoxHeight = Math.round(79 * scale);
    const gridOffsetY = showTextBox ? Math.round(100 * scale) : 0;
    const totalWidth = layout.width;
    const totalHeight = gridOffsetY + layout.height;

    node.layoutBounds = { x: 0, y: 0, width: totalWidth, height: totalHeight };
    el.style.width = `${totalWidth}px`;
    el.style.height = `${totalHeight}px`;
    el.dataset.rsgKeyboardMode = state.mode;

    const focusedKey = findKeyAtRowCol(layout, state.row, state.col);
    if (focusedKey) {
      el.dataset.rsgFocusedKey = focusedKey.value;
    }

    if (showTextBox) {
      const boxWidth =
        typeof node.props.voiceTextBoxWidth === "number" && node.props.voiceTextBoxWidth > 0
          ? node.props.voiceTextBoxWidth
          : totalWidth;
      const defaultSecure =
        PINPAD_TAGS.has(node.tag)
          ? node.props.secureMode !== false
          : node.props.domain === "password" || Boolean(node.props.secureMode);
      const defaultUnderscores = PINPAD_TAGS.has(node.tag)
        ? node.props.showUnderscores !== false
        : Boolean(node.props.showUnderscores);
      const voiceEnabled = CUSTOM_KEYBOARD_TAGS.has(node.tag)
        ? Boolean(node.props.voiceEnabled)
        : true;
      const textColor =
        parseRsgColor(node.props.textColor as string | number | undefined) ??
        palette.primaryTextColor;
      const hintTextColor =
        parseRsgColor(node.props.hintTextColor as string | number | undefined) ??
        palette.secondaryItemColor;

      const boxEl = renderCleanRoomTextEditBox({
        doc: el.ownerDocument,
        width: boxWidth,
        height: textBoxHeight,
        text: state.text,
        hintText: typeof node.props.hintText === "string" ? node.props.hintText : "",
        cursorPosition: state.cursorPosition,
        maxTextLength: getDefaultMaxLength(node),
        secureMode: defaultSecure,
        showUnderscores: defaultUnderscores,
        centerUnderscores: PINPAD_TAGS.has(node.tag)
          ? node.props.centerUnderscores !== false
          : Boolean(node.props.centerUnderscores),
        active: node.focused || Boolean(node.props.active),
        voiceEnabled,
        isDictating: state.isDictating,
        leadingEllipsis: Boolean(node.props.leadingEllipsis),
        textColor,
        hintTextColor,
        defaultFontFamily,
      });
      el.appendChild(boxEl);
    }

    const focusVisible = node.props.focusVisible !== false;
    const gridEl = renderCleanRoomKeyGrid({
      doc: el.ownerDocument,
      layout,
      focusedRow: state.row,
      focusedCol: state.col,
      showFocus: focusVisible && node.focused,
      palette,
      defaultFontFamily,
      onKeyClick: (clickedKey) => {
        state.row = clickedKey.row;
        state.col = clickedKey.col;
        emitKeyFocusedIfChanged(node, state);
        submitGridKey(node, state, clickedKey);
      },
    });
    if (gridOffsetY > 0) {
      gridEl.style.position = "absolute";
      gridEl.style.top = `${gridOffsetY}px`;
      gridEl.style.left = "0px";
    }
    el.appendChild(gridEl);
  };

  const notifyPropWritten = (node: HostNode, propName: string, value: HostPropValue): void => {
    if (!KEYBOARD_VISUAL_TAGS.has(node.tag)) {
      return;
    }
    const state = getOrCreateState(node);

    if (propName === "text" && typeof value === "string") {
      if (value !== state.text) {
        state.text = value;
        state.cursorPosition = Math.min(state.cursorPosition, value.length);
        if (!VOICE_TEXT_EDIT_BOX_TAGS.has(node.tag)) {
          state.cursorPosition = value.length;
        }
      }
    } else if (propName === "initText" && typeof value === "string") {
      state.text = value;
      state.cursorPosition = value.length;
      state.initTextApplied = true;
      node.props.text = value;
      dispatchFieldChange(node.ref, "text", value);
    } else if (propName === "cursorPosition" && typeof value === "number" && Number.isFinite(value)) {
      state.cursorPosition = Math.max(0, Math.min(Math.floor(value), state.text.length));
    } else if (propName === "mode" && typeof value === "string") {
      state.mode = value;
      state.shiftOnce = false;
    } else if (propName === "disableKey" && typeof value === "string" && value.length > 0) {
      state.disabledKeys.add(value);
    } else if (propName === "enableKey" && typeof value === "string" && value.length > 0) {
      state.disabledKeys.delete(value);
    } else if (
      propName === "jumpToKey" &&
      Array.isArray(value) &&
      value.length >= 2 &&
      typeof value[0] === "number" &&
      typeof value[1] === "number"
    ) {
      const layout = getLayoutForNode(node, state);
      const targetRow = Math.max(0, Math.min(Math.floor(value[0]), Math.max(0, layout.rows.length - 1)));
      const rowLen = layout.rows[targetRow]?.length ?? 1;
      const targetCol = Math.max(0, Math.min(Math.floor(value[1]), Math.max(0, rowLen - 1)));
      state.row = targetRow;
      state.col = targetCol;
      emitKeyFocusedIfChanged(node, state);
    }
  };

  const handleKeyEvent = (node: HostNode, key: RemoteKeyName, press: boolean): boolean => {
    if (!press || !KEYBOARD_VISUAL_TAGS.has(node.tag)) {
      return false;
    }
    const state = getOrCreateState(node);

    // 1. VoiceTextEditBox direct text/cursor/clear handling
    if (VOICE_TEXT_EDIT_BOX_TAGS.has(node.tag)) {
      const lit = extractLiteralChar(key);
      if (lit !== null) {
        return insertStringIntoNode(node, state, lit);
      }
      if (isBackspaceRemoteKey(key)) {
        return applyBackspace(node, state);
      }
      if (key === "left") {
        if (state.cursorPosition > 0) {
          const next = state.cursorPosition - 1;
          state.cursorPosition = next;
          node.props.cursorPosition = next;
          dispatchFieldChange(node.ref, "cursorPosition", next);
          syncNode(node);
          return true;
        }
        return false;
      }
      if (key === "right") {
        if (state.cursorPosition < state.text.length) {
          const next = state.cursorPosition + 1;
          state.cursorPosition = next;
          node.props.cursorPosition = next;
          dispatchFieldChange(node.ref, "cursorPosition", next);
          syncNode(node);
          return true;
        }
        return false;
      }
      if (key === "down" && node.props.clearOnDownKey === true) {
        if (state.text.length > 0 || state.cursorPosition > 0) {
          applyClear(node, state);
          return true;
        }
        return false;
      }
      return false;
    }

    // 2. Literal key & Backspace pass-through on keyboards with text boxes
    if (!KEY_GRID_ONLY_TAGS.has(node.tag)) {
      const lit = extractLiteralChar(key);
      if (lit !== null) {
        return insertStringIntoNode(node, state, lit);
      }
      if (isBackspaceRemoteKey(key)) {
        return applyBackspace(node, state);
      }
    }

    // 3. D-pad key grid navigation & OK submission
    const layout = getLayoutForNode(node, state);
    if (key === "up" || key === "down" || key === "left" || key === "right") {
      const nav = navigateKeyGrid(
        layout,
        state.row,
        state.col,
        key as "up" | "down" | "left" | "right",
        getDefaultHorizWrap(node),
        getDefaultVertWrap(node)
      );
      if (nav.moved) {
        state.row = nav.row;
        state.col = nav.col;
        emitKeyFocusedIfChanged(node, state);
        syncNode(node);
        return true;
      }
      return false;
    }

    if (key === "OK") {
      const currentKey = findKeyAtRowCol(layout, state.row, state.col);
      if (!currentKey) {
        return false;
      }
      return submitGridKey(node, state, currentKey);
    }

    return false;
  };

  const handleFocusChange = (node: HostNode, focused: boolean): void => {
    if (!KEYBOARD_VISUAL_TAGS.has(node.tag)) {
      return;
    }
    const state = getOrCreateState(node);
    if (focused && (KEY_GRID_ONLY_TAGS.has(node.tag) || CUSTOM_KEYBOARD_TAGS.has(node.tag))) {
      emitKeyFocusedIfChanged(node, state, true);
    }
    syncNode(node);
  };

  const findVoiceTargetNode = (explicitTarget?: HostNode): HostNode | null => {
    if (explicitTarget && activeNodes.has(explicitTarget.ref)) {
      return explicitTarget;
    }
    const focused = getFocusedNode();
    if (focused && isTextInputKeyboardTag(focused.tag) && activeNodes.has(focused.ref)) {
      if (VOICE_TEXT_EDIT_BOX_TAGS.has(focused.tag) || CUSTOM_KEYBOARD_TAGS.has(focused.tag)) {
        if (focused.props.voiceEnabled !== false) {
          return focused;
        }
      } else {
        return focused;
      }
    }
    // Fallback: single voice-enabled VoiceTextEditBox or voice-capable keyboard on stage.
    for (const candidate of activeNodes.values()) {
      if (
        (VOICE_TEXT_EDIT_BOX_TAGS.has(candidate.tag) || CUSTOM_KEYBOARD_TAGS.has(candidate.tag)) &&
        candidate.props.voiceEnabled === true
      ) {
        return candidate;
      }
    }
    for (const candidate of activeNodes.values()) {
      if (
        FULL_KEYBOARD_TAGS.has(candidate.tag) ||
        MINI_KEYBOARD_TAGS.has(candidate.tag) ||
        PINPAD_TAGS.has(candidate.tag)
      ) {
        return candidate;
      }
    }
    return null;
  };

  const applyVoiceInput = (params: VoiceInputParams, targetNode?: HostNode): boolean => {
    const node = findVoiceTargetNode(targetNode);
    if (!node) {
      return false;
    }
    const state = getOrCreateState(node);
    const dictationEvent = (params as VoiceInputParams & { dictation_event?: string }).dictation_event;

    const applyDictatedText = (rawText: string) => {
      let processed = applyVoiceRegexFilter(rawText, node.props.voiceInputRegexFilter);
      if (PINPAD_TAGS.has(node.tag) || node.props.domain === "numeric" || node.props.voiceEntryType === "numeric") {
        processed = processed.replace(/[^0-9]/g, "");
      }
      const maxLen = getDefaultMaxLength(node);
      const clamped = processed.slice(0, maxLen);
      commitTextEdit(node, state, clamped, clamped.length, false);
    };

    if (params.command === "dictation" && dictationEvent) {
      if (dictationEvent === "start") {
        if (!state.isDictating) {
          state.isDictating = true;
          dispatchFieldChange(node.ref, "isDictating", true);
          syncNode(node);
        }
        return true;
      }
      if (dictationEvent === "text") {
        if (typeof params.text === "string") {
          applyDictatedText(params.text);
        }
        return true;
      }
      if (dictationEvent === "end") {
        if (state.isDictating) {
          state.isDictating = false;
          dispatchFieldChange(node.ref, "isDictating", false);
          syncNode(node);
        }
        return true;
      }
    }

    if (typeof params.text === "string") {
      state.isDictating = true;
      dispatchFieldChange(node.ref, "isDictating", true);
      applyDictatedText(params.text);
      state.isDictating = false;
      dispatchFieldChange(node.ref, "isDictating", false);
      syncNode(node);
      return true;
    }

    return false;
  };

  const unsubscribeVoice = subscribeRuntimeVoiceInput((params) => applyVoiceInput(params));

  return {
    syncNode,
    notifyPropWritten,
    handleKeyEvent,
    handleFocusChange,
    applyVoiceInput,
    removeNode: (node) => {
      states.delete(node.ref);
      activeNodes.delete(node.ref);
    },
    setStageSize: (width) => {
      stageWidth = width;
      for (const node of activeNodes.values()) {
        syncNode(node);
      }
    },
    dispose: () => {
      unsubscribeVoice();
      states.clear();
      activeNodes.clear();
    },
  };
}
