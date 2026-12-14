import type { RemoteKeyName } from "@roku-sdk/interfaces";

import { resolveAssetUrl } from "./assets.js";
import { parseRsgColor } from "./color.js";
import { DEFAULT_SYSTEM_FONT_FAMILY, resolveFontProp } from "./fonts.js";
import { isArrayGridTag } from "./listsAndGrids.js";
import { syncNodeTransform, type HostNode, type HostPropValue } from "./nodes.js";
import { DEFAULT_STAGE_HEIGHT, DEFAULT_STAGE_WIDTH } from "./stage.js";

export const CONTROL_AND_PANEL_VISUAL_TAGS = new Set<string>([
  "button",
  "buttonGroup",
  "overhang",
  "panelSet",
  "panel",
  "listPanel",
  "managedListPanel",
  "animatedImage",
]);

export const PANEL_TAGS = new Set<string>(["panel", "listPanel", "managedListPanel"]);
export const LIST_PANEL_TAGS = new Set<string>(["listPanel", "managedListPanel"]);

export function isControlOrPanelTag(tag: string): boolean {
  return CONTROL_AND_PANEL_VISUAL_TAGS.has(tag);
}

export function isPanelTag(tag: string): boolean {
  return PANEL_TAGS.has(tag);
}

export type ControlPanelFieldDispatcher = (
  nodeRef: object,
  fieldName: string,
  value: unknown
) => boolean;

export interface ControlsAndPanelsControllerOptions {
  pkgBaseUrl: string;
  stageWidth?: number;
  stageHeight?: number;
  defaultFontFamily?: string;
  dispatchFieldChange: ControlPanelFieldDispatcher;
  markNodeDirty: (node: HostNode) => void;
  setFocus: (node: HostNode, focus: boolean) => void;
  isInFocusChain: (node: HostNode) => boolean;
}

export interface ControlsAndPanelsController {
  syncNode: (node: HostNode) => void;
  handleKeyEvent: (node: HostNode, key: RemoteKeyName, press: boolean) => boolean;
  handleFocusChange: (node: HostNode, focused: boolean) => void;
  notifyListEvent: (listNode: HostNode, field: "itemFocused" | "itemSelected", value: number) => void;
  notifyPropWritten: (node: HostNode, propName: string, value: HostPropValue) => void;
  removeNode: (node: HostNode) => void;
  setStageSize: (width: number, height: number) => void;
  dispose: () => void;
}

const VALID_ANIMATED_IMAGE_MIMES = new Set<string>([
  "video/mp4",
  "video/webp",
  "image/webp",
  "video/lottie+json",
]);

interface PanelPreset {
  width: number;
  leftPosition: number;
}

// Measured on Roku OS 16.0.4 (FHD 1920x1080; HD 1280x720 is 2/3 scale).
const FHD_PANEL_PRESETS: Record<string, PanelPreset> = {
  narrow: { width: 582, leftPosition: 156 },
  medium: { width: 780, leftPosition: 157 },
  wide: { width: 967, leftPosition: 168 },
  full: { width: 1410, leftPosition: 255 },
};

const HD_PANEL_PRESETS: Record<string, PanelPreset> = {
  narrow: { width: 388, leftPosition: 104 },
  medium: { width: 520, leftPosition: 105 },
  wide: { width: 645, leftPosition: 112 },
  full: { width: 940, leftPosition: 170 },
};

interface ButtonGroupState {
  focusedIndex: number;
  lastFocusButtonProp: number | undefined;
}

interface PanelRuntimeState {
  isOffscreenLeft: boolean | undefined;
  leftOrientation: boolean | undefined;
  lastCreateNextPanelIndex: number | undefined;
  pendingSelectForward: boolean;
  lastNextPanelRef: HostNode | null;
}

interface PanelSetRuntimeState {
  activeIndex: number;
  lastNumPanels: number | undefined;
  isGoingBack: boolean;
  promotedPanels: HostNode[];
}

interface AnimatedImageState {
  state: string;
  error: string;
  lastUri: string;
  lastMimeType: string;
  lastControl: string;
  mediaWidth: number;
  mediaHeight: number;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asPositiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function asHostNode(value: unknown): HostNode | null {
  if (value && typeof value === "object" && "ref" in value && "tag" in value && "props" in value) {
    return value as HostNode;
  }
  return null;
}

function colorOr(value: unknown, fallback: string): string {
  const parsed = parseRsgColor(value as string | number | null | undefined);
  return parsed ?? fallback;
}

function isDescendantOrSelf(ancestor: HostNode, candidate: HostNode | null): boolean {
  let curr = candidate;
  while (curr) {
    if (curr === ancestor) {
      return true;
    }
    curr = curr.parent;
  }
  return false;
}

function getOrCreateControlRoot(el: HTMLElement): HTMLDivElement {
  let root = el.querySelector<HTMLDivElement>(":scope > [data-rsg-control-root]");
  if (!root) {
    root = el.ownerDocument.createElement("div");
    root.dataset.rsgControlRoot = "";
    Object.assign(root.style, {
      position: "relative",
      width: "100%",
      height: "100%",
      boxSizing: "border-box",
    });
    el.insertBefore(root, el.firstChild);
  }
  return root;
}

function getOrCreateBackdropEl(el: HTMLElement): HTMLDivElement {
  let root = el.querySelector<HTMLDivElement>(":scope > [data-rsg-panel-chrome]");
  if (!root) {
    root = el.ownerDocument.createElement("div");
    root.dataset.rsgPanelChrome = "";
    Object.assign(root.style, {
      position: "absolute",
      left: "0px",
      top: "0px",
      width: "100%",
      height: "100%",
      boxSizing: "border-box",
      pointerEvents: "none",
    });
    el.insertBefore(root, el.firstChild);
  }
  return root;
}

function formatClockFallback(): string {
  const now = new Date();
  let hours = now.getHours();
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const suffix = hours >= 12 ? "pm" : "am";
  hours = hours % 12;
  if (hours === 0) {
    hours = 12;
  }
  return `${hours}:${minutes} ${suffix}`;
}

export function createControlsAndPanelsController(
  options: ControlsAndPanelsControllerOptions
): ControlsAndPanelsController {
  const {
    pkgBaseUrl,
    dispatchFieldChange,
    markNodeDirty,
    setFocus,
    isInFocusChain,
  } = options;
  let stageWidth = options.stageWidth ?? DEFAULT_STAGE_WIDTH;
  let stageHeight = options.stageHeight ?? DEFAULT_STAGE_HEIGHT;
  const defaultFontFamily = options.defaultFontFamily ?? DEFAULT_SYSTEM_FONT_FAMILY;

  const buttonGroupStates = new Map<object, ButtonGroupState>();
  const panelStates = new Map<object, PanelRuntimeState>();
  const panelSetStates = new Map<object, PanelSetRuntimeState>();
  const animatedImageStates = new Map<object, AnimatedImageState>();
  const delegatingFocus = new Set<object>();

  const isHd = () => stageWidth <= 1280;

  const getPanelPreset = (panelSize: unknown): PanelPreset => {
    const key = typeof panelSize === "string" ? panelSize.toLowerCase() : "narrow";
    const table = isHd() ? HD_PANEL_PRESETS : FHD_PANEL_PRESETS;
    return table[key] ?? table.narrow;
  };

  const getDefaultPanelSetSize = (): { width: number; height: number } => {
    return isHd() ? { width: stageWidth, height: 605 } : { width: stageWidth, height: 907 };
  };

  const getOrCreateButtonGroupState = (node: HostNode): ButtonGroupState => {
    let state = buttonGroupStates.get(node.ref);
    if (!state) {
      state = { focusedIndex: 0, lastFocusButtonProp: undefined };
      buttonGroupStates.set(node.ref, state);
    }
    return state;
  };

  const getOrCreatePanelState = (node: HostNode): PanelRuntimeState => {
    let state = panelStates.get(node.ref);
    if (!state) {
      state = {
        isOffscreenLeft: undefined,
        leftOrientation: undefined,
        lastCreateNextPanelIndex: undefined,
        pendingSelectForward: false,
        lastNextPanelRef: null,
      };
      panelStates.set(node.ref, state);
    }
    return state;
  };

  const getOrCreatePanelSetState = (node: HostNode): PanelSetRuntimeState => {
    let state = panelSetStates.get(node.ref);
    if (!state) {
      state = {
        activeIndex: 0,
        lastNumPanels: undefined,
        isGoingBack: false,
        promotedPanels: [],
      };
      panelSetStates.set(node.ref, state);
    }
    return state;
  };

  const getOrCreateAnimatedImageState = (node: HostNode): AnimatedImageState => {
    let state = animatedImageStates.get(node.ref);
    if (!state) {
      state = {
        state: "stop",
        error: "",
        lastUri: "",
        lastMimeType: "",
        lastControl: "",
        mediaWidth: 0,
        mediaHeight: 0,
      };
      animatedImageStates.set(node.ref, state);
    }
    return state;
  };

  const resolveListPanelInnerList = (panelNode: HostNode): HostNode | null => {
    const explicit = asHostNode(panelNode.props.list);
    if (explicit) {
      return explicit;
    }
    if (panelNode.tag === "managedListPanel" || panelNode.tag === "listPanel") {
      for (const child of panelNode.children) {
        if (isArrayGridTag(child.tag)) {
          return child;
        }
      }
    }
    return null;
  };

  const resolveListPanelNextPanel = (panelNode: HostNode): HostNode | null => {
    const explicit = asHostNode(panelNode.props.nextPanel);
    if (explicit) {
      return explicit;
    }
    if (panelNode.tag === "managedListPanel") {
      for (const child of panelNode.children) {
        if (isPanelTag(child.tag)) {
          return child;
        }
      }
    }
    return null;
  };

  const findAncestorPanel = (node: HostNode): HostNode | null => {
    let curr = node.parent;
    while (curr) {
      if (isPanelTag(curr.tag)) {
        return curr;
      }
      curr = curr.parent;
    }
    return null;
  };

  const findAncestorPanelSet = (node: HostNode): HostNode | null => {
    let curr = node.parent;
    while (curr) {
      if (curr.tag === "panelSet") {
        return curr;
      }
      curr = curr.parent;
    }
    return null;
  };

  const getPanelSetStack = (panelSetNode: HostNode, state: PanelSetRuntimeState): HostNode[] => {
    const directPanels = panelSetNode.children.filter((child) => isPanelTag(child.tag));
    const stack: HostNode[] = [...directPanels];
    const seen = new Set<HostNode>(directPanels);

    // Follow attached nextPanel links (e.g. from ListPanel / managedListPanel) so PanelSet
    // can display and slide into dynamically created panels.
    let tail = stack[stack.length - 1] ?? null;
    let guard = 0;
    while (tail && guard < 16) {
      guard++;
      const next = LIST_PANEL_TAGS.has(tail.tag) ? resolveListPanelNextPanel(tail) : null;
      if (!next || seen.has(next)) {
        break;
      }
      stack.push(next);
      seen.add(next);
      tail = next;
    }

    // Drop any promoted panels that were removed from the tree.
    state.promotedPanels = state.promotedPanels.filter((p) => seen.has(p));
    return stack;
  };

  const focusPanelTarget = (panelNode: HostNode): void => {
    if (delegatingFocus.has(panelNode.ref)) {
      return;
    }
    delegatingFocus.add(panelNode.ref);
    try {
      if (LIST_PANEL_TAGS.has(panelNode.tag)) {
        const innerList = resolveListPanelInnerList(panelNode);
        if (innerList) {
          setFocus(innerList, true);
          return;
        }
      }
      setFocus(panelNode, true);
    } finally {
      delegatingFocus.delete(panelNode.ref);
    }
  };

  const syncButtonNode = (node: HostNode): void => {
    const el = node.element;
    if (!el) {
      return;
    }
    const hd = isHd();
    const props = node.props;
    const defaultHeight = hd ? 64 : 96;
    const defaultMinWidth = hd ? 250 : 375;
    const minWidth = asNumber(props.minWidth, defaultMinWidth);
    const maxWidth = asNumber(props.maxWidth, 32767);
    const height = asPositiveNumber(props.height) ?? defaultHeight;

    const text = typeof props.text === "string" ? props.text : "";
    const focused = node.focused;
    const showFootprint = props.showFocusFootprint === true && !focused;
    const font = resolveFontProp(
      focused ? (props.focusedTextFont ?? props.textFont) : props.textFont,
      el.ownerDocument,
      pkgBaseUrl,
      undefined,
      defaultFontFamily
    );
    const fontSize = font?.fontSize ?? (hd ? 22 : 30);
    const paddingX = hd ? 28 : 42;
    const iconUriRaw = focused
      ? typeof props.focusedIconUri === "string" && props.focusedIconUri
        ? props.focusedIconUri
        : typeof props.iconUri === "string"
          ? props.iconUri
          : ""
      : typeof props.iconUri === "string"
        ? props.iconUri
        : "";
    const iconSpace = iconUriRaw ? Math.round(height * 0.55) + 12 : 0;
    const estTextW = Math.ceil(text.length * fontSize * 0.56);
    const explicitW = asPositiveNumber(props.width);
    const width = explicitW ?? Math.max(minWidth, Math.min(maxWidth, estTextW + paddingX * 2 + iconSpace));

    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
    node.layoutBounds = { x: 0, y: 0, width, height };

    const root = getOrCreateControlRoot(el);
    root.innerHTML = "";
    const textColor = focused
      ? colorOr(props.focusedTextColor, "#14161aff")
      : colorOr(props.textColor, "#eceef2ff");
    const bgColor = focused
      ? "#eef2f6ff"
      : showFootprint
        ? "rgba(255, 255, 255, 0.16)"
        : "rgba(255, 255, 255, 0.08)";
    const borderColor = focused
      ? "#ffffff"
      : showFootprint
        ? "rgba(255, 255, 255, 0.35)"
        : "rgba(255, 255, 255, 0.14)";

    const focusBitmapUri =
      focused && typeof props.focusBitmapUri === "string" && props.focusBitmapUri
        ? resolveAssetUrl(props.focusBitmapUri, pkgBaseUrl)
        : showFootprint &&
            typeof props.focusFootprintBitmapUri === "string" &&
            props.focusFootprintBitmapUri
          ? resolveAssetUrl(props.focusFootprintBitmapUri, pkgBaseUrl)
          : "";

    const centerContent =
      (props.centerNoIcon === true && !iconUriRaw) ||
      (props.centerIconOnly === true && Boolean(iconUriRaw) && !text);

    Object.assign(root.style, {
      display: "flex",
      flexDirection: props.positionIconToRight === true ? "row-reverse" : "row",
      alignItems: "center",
      justifyContent: centerContent ? "center" : "flex-start",
      gap: "12px",
      padding: `0 ${paddingX}px`,
      borderRadius: `${hd ? 8 : 10}px`,
      backgroundColor: bgColor,
      border: `2px solid ${borderColor}`,
      backgroundImage: focusBitmapUri ? `url("${focusBitmapUri}")` : "",
      backgroundSize: focusBitmapUri ? "100% 100%" : "",
      color: textColor,
      fontFamily: font?.fontFamily ?? defaultFontFamily,
      fontSize: `${fontSize}px`,
      fontWeight: font?.fontWeight ?? (focused ? "600" : "500"),
      overflow: "hidden",
      whiteSpace: "nowrap",
      textOverflow: "ellipsis",
    });

    if (iconUriRaw) {
      const img = el.ownerDocument.createElement("img");
      img.src = resolveAssetUrl(iconUriRaw, pkgBaseUrl);
      img.alt = "";
      img.dataset.rsgButtonIcon = "";
      const iconDim = Math.round(height * 0.5);
      Object.assign(img.style, {
        width: `${iconDim}px`,
        height: `${iconDim}px`,
        objectFit: "contain",
        flexShrink: "0",
      });
      root.appendChild(img);
    }

    if (text) {
      const span = el.ownerDocument.createElement("span");
      span.dataset.rsgButtonText = "";
      span.textContent = text;
      Object.assign(span.style, {
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      });
      root.appendChild(span);
    }
  };

  const getButtonGroupItemCount = (node: HostNode): number => {
    if (Array.isArray(node.props.buttons)) {
      return node.props.buttons.length;
    }
    return node.children.filter((c) => c.tag === "button" && !c.isMetadata).length;
  };

  const syncButtonGroupNode = (node: HostNode): void => {
    const el = node.element;
    if (!el) {
      return;
    }
    const state = getOrCreateButtonGroupState(node);
    const props = node.props;
    const hd = isHd();
    const isHoriz = props.layoutDirection === "horiz";
    const defaultBtnHeight = hd ? 64 : 96;
    const defaultMinWidth = hd ? 250 : 375;
    const btnHeight = asPositiveNumber(props.buttonHeight) ?? defaultBtnHeight;
    const minWidth = asPositiveNumber(props.minWidth) ?? defaultMinWidth;
    const maxWidth = asNumber(props.maxWidth, 32767);
    const rawSpacings = Array.isArray(props.itemSpacings)
      ? (props.itemSpacings as unknown[]).filter((v): v is number => typeof v === "number")
      : [hd ? 8 : 12];
    const spacing = rawSpacings[0] ?? (hd ? 8 : 12);
    const buttonsProp = Array.isArray(props.buttons)
      ? (props.buttons as unknown[]).map((b) => String(b ?? ""))
      : null;
    const childButtons = node.children.filter((c) => c.tag === "button" && !c.isMetadata);
    const count = buttonsProp ? buttonsProp.length : childButtons.length;

    const focusButtonProp =
      typeof props.focusButton === "number" && Number.isFinite(props.focusButton)
        ? Math.floor(props.focusButton)
        : undefined;
    if (
      focusButtonProp !== undefined &&
      focusButtonProp !== state.lastFocusButtonProp &&
      count > 0
    ) {
      state.lastFocusButtonProp = focusButtonProp;
      const clamped = Math.max(0, Math.min(count - 1, focusButtonProp));
      if (clamped !== state.focusedIndex) {
        state.focusedIndex = clamped;
        dispatchFieldChange(node.ref, "buttonFocused", clamped);
      }
    }
    if (count > 0) {
      state.focusedIndex = Math.max(0, Math.min(count - 1, state.focusedIndex));
    } else {
      state.focusedIndex = 0;
    }

    el.dataset.rsgButtonCount = String(count);
    el.dataset.rsgButtonFocused = count > 0 ? String(state.focusedIndex) : "-1";

    const root = getOrCreateControlRoot(el);
    root.innerHTML = "";

    if (buttonsProp) {
      const groupFocused = node.focused;
      const font = resolveFontProp(
        props.textFont,
        el.ownerDocument,
        pkgBaseUrl,
        undefined,
        defaultFontFamily
      );
      const focusedFont = resolveFontProp(
        props.focusedTextFont ?? props.textFont,
        el.ownerDocument,
        pkgBaseUrl,
        undefined,
        defaultFontFamily
      );
      const fontSize = font?.fontSize ?? (hd ? 22 : 30);
      const padX = hd ? 28 : 42;
      let maxBtnWidth = minWidth;
      for (const label of buttonsProp) {
        const est = Math.ceil(label.length * fontSize * 0.56) + padX * 2;
        if (est > maxBtnWidth) {
          maxBtnWidth = est;
        }
      }
      const btnWidth = Math.min(maxWidth, maxBtnWidth);
      const totalWidth = isHoriz
        ? count > 0
          ? count * btnWidth + Math.max(0, count - 1) * spacing
          : 0
        : btnWidth;
      const totalHeight = isHoriz
        ? count > 0
          ? btnHeight
          : 0
        : count > 0
          ? count * btnHeight + Math.max(0, count - 1) * spacing
          : 0;

      el.style.width = `${totalWidth}px`;
      el.style.height = `${totalHeight}px`;
      node.layoutBounds = { x: 0, y: 0, width: totalWidth, height: totalHeight };

      Object.assign(root.style, {
        display: "flex",
        flexDirection: isHoriz ? "row" : "column",
        gap: `${Math.max(0, spacing)}px`,
        alignItems: props.rightJustify === true ? "flex-end" : "flex-start",
      });

      const iconUriRaw = typeof props.iconUri === "string" ? props.iconUri : "";
      const focusedIconUriRaw =
        typeof props.focusedIconUri === "string" && props.focusedIconUri
          ? props.focusedIconUri
          : iconUriRaw;

      for (let i = 0; i < buttonsProp.length; i++) {
        const isBtnFocused = groupFocused && i === state.focusedIndex;
        const isFootprint = !groupFocused && i === state.focusedIndex && props.showFocusFootprint === true;
        const itemEl = el.ownerDocument.createElement("div");
        itemEl.dataset.rsgButtonGroupItem = String(i);
        if (isBtnFocused) {
          itemEl.dataset.rsgFocused = "true";
        }
        const activeFont = isBtnFocused ? focusedFont : font;
        const activeIcon = isBtnFocused ? focusedIconUriRaw : iconUriRaw;
        Object.assign(itemEl.style, {
          width: `${btnWidth}px`,
          height: `${btnHeight}px`,
          display: "flex",
          alignItems: "center",
          justifyContent: props.rightJustify === true ? "flex-end" : "flex-start",
          gap: "12px",
          padding: `0 ${padX}px`,
          boxSizing: "border-box",
          borderRadius: `${hd ? 8 : 10}px`,
          backgroundColor: isBtnFocused
            ? "#eef2f6ff"
            : isFootprint
              ? "rgba(255, 255, 255, 0.16)"
              : "rgba(255, 255, 255, 0.08)",
          border: `2px solid ${isBtnFocused ? "#ffffff" : "rgba(255, 255, 255, 0.14)"}`,
          color: isBtnFocused
            ? colorOr(props.focusedTextColor, "#14161aff")
            : colorOr(props.textColor, "#eceef2ff"),
          fontFamily: activeFont?.fontFamily ?? defaultFontFamily,
          fontSize: `${activeFont?.fontSize ?? fontSize}px`,
          fontWeight: activeFont?.fontWeight ?? (isBtnFocused ? "600" : "500"),
          overflow: "hidden",
          whiteSpace: "nowrap",
          textOverflow: "ellipsis",
        });

        if (activeIcon) {
          const img = el.ownerDocument.createElement("img");
          img.src = resolveAssetUrl(activeIcon, pkgBaseUrl);
          img.alt = "";
          const dim = Math.round(btnHeight * 0.5);
          Object.assign(img.style, { width: `${dim}px`, height: `${dim}px`, objectFit: "contain" });
          itemEl.appendChild(img);
        }

        const span = el.ownerDocument.createElement("span");
        span.textContent = buttonsProp[i];
        itemEl.appendChild(span);
        root.appendChild(itemEl);
      }
    } else {
      // Child <button> nodes laid out sequentially.
      let cursor = 0;
      let maxCross = 0;
      for (let i = 0; i < childButtons.length; i++) {
        const child = childButtons[i];
        syncButtonNode(child);
        const cw = child.layoutBounds?.width ?? minWidth;
        const ch = child.layoutBounds?.height ?? btnHeight;
        if (isHoriz) {
          child.layoutTranslation = [cursor, 0];
          cursor += cw + (i < childButtons.length - 1 ? spacing : 0);
          maxCross = Math.max(maxCross, ch);
        } else {
          child.layoutTranslation = [0, cursor];
          cursor += ch + (i < childButtons.length - 1 ? spacing : 0);
          maxCross = Math.max(maxCross, cw);
        }
        syncNodeTransform(child);
      }
      const totalWidth = isHoriz ? Math.max(0, cursor) : maxCross;
      const totalHeight = isHoriz ? maxCross : Math.max(0, cursor);
      el.style.width = `${totalWidth}px`;
      el.style.height = `${totalHeight}px`;
      node.layoutBounds = { x: 0, y: 0, width: totalWidth, height: totalHeight };
    }
  };

  const syncOverhangNode = (node: HostNode): void => {
    const el = node.element;
    if (!el) {
      return;
    }
    const hd = isHd();
    const props = node.props;
    const width = asPositiveNumber(props.width) ?? stageWidth;
    const height = asPositiveNumber(props.height) ?? (hd ? 115 : 172);
    const padX = hd ? 54 : 80;

    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
    node.layoutBounds = { x: 0, y: 0, width, height };

    const root = getOrCreateControlRoot(el);
    root.innerHTML = "";

    const bgColor = colorOr(props.color, "#232323ff");
    const bgUri =
      typeof props.backgroundUri === "string" && props.backgroundUri
        ? resolveAssetUrl(props.backgroundUri, pkgBaseUrl)
        : "";

    Object.assign(root.style, {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      padding: `0 ${padX}px`,
      backgroundColor: bgColor,
      backgroundImage: bgUri ? `url("${bgUri}")` : "",
      backgroundSize: bgUri ? "cover" : "",
      backgroundPosition: "center",
      borderBottom: "1px solid rgba(255, 255, 255, 0.12)",
      fontFamily: defaultFontFamily,
      overflow: "hidden",
    });

    const leftGroup = el.ownerDocument.createElement("div");
    Object.assign(leftGroup.style, {
      display: "flex",
      alignItems: "center",
      gap: `${hd ? 18 : 26}px`,
      minWidth: "0",
    });

    if (typeof props.logoUri === "string" && props.logoUri) {
      const logo = el.ownerDocument.createElement("img");
      logo.dataset.rsgOverhangLogo = "";
      logo.src = resolveAssetUrl(props.logoUri, pkgBaseUrl);
      logo.alt = "";
      const offset = asNumber(props.logoBaselineOffset, 0);
      Object.assign(logo.style, {
        maxHeight: `${Math.round(height * 0.56)}px`,
        objectFit: "contain",
        transform: offset !== 0 ? `translateY(${offset}px)` : "",
      });
      leftGroup.appendChild(logo);
    }

    if (typeof props.leftDividerUri === "string" && props.leftDividerUri) {
      const divImg = el.ownerDocument.createElement("img");
      divImg.src = resolveAssetUrl(props.leftDividerUri, pkgBaseUrl);
      divImg.alt = "";
      Object.assign(divImg.style, { height: `${Math.round(height * 0.45)}px`, objectFit: "contain" });
      leftGroup.appendChild(divImg);
    }

    if (typeof props.title === "string" && props.title.length > 0) {
      const titleEl = el.ownerDocument.createElement("span");
      titleEl.dataset.rsgOverhangTitle = "";
      titleEl.textContent = props.title;
      Object.assign(titleEl.style, {
        color: colorOr(props.titleColor, "#f0f0f0ff"),
        fontSize: `${hd ? 28 : 40}px`,
        fontWeight: "600",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      });
      leftGroup.appendChild(titleEl);
    }

    const rightGroup = el.ownerDocument.createElement("div");
    Object.assign(rightGroup.style, {
      display: "flex",
      alignItems: "center",
      gap: `${hd ? 18 : 26}px`,
      flexShrink: "0",
    });

    if (props.showOptions === true) {
      const optEl = el.ownerDocument.createElement("span");
      optEl.dataset.rsgOverhangOptions = "";
      const available = props.optionsAvailable === true;
      const optText =
        typeof props.optionsText === "string" && props.optionsText.length > 0
          ? props.optionsText
          : "Options";
      optEl.textContent = `* ${optText}`;
      Object.assign(optEl.style, {
        color: available
          ? colorOr(props.optionsColor, "#f0f0f0ff")
          : colorOr(props.optionsDimColor, "#888888ff"),
        fontSize: `${hd ? 20 : 28}px`,
        fontWeight: "500",
      });
      rightGroup.appendChild(optEl);
    }

    if (typeof props.rightDividerUri === "string" && props.rightDividerUri) {
      const divImg = el.ownerDocument.createElement("img");
      divImg.src = resolveAssetUrl(props.rightDividerUri, pkgBaseUrl);
      divImg.alt = "";
      Object.assign(divImg.style, { height: `${Math.round(height * 0.45)}px`, objectFit: "contain" });
      rightGroup.appendChild(divImg);
    }

    if (props.showClock !== false) {
      const clockEl = el.ownerDocument.createElement("span");
      clockEl.dataset.rsgOverhangClock = "";
      clockEl.textContent =
        typeof props.clockText === "string" && props.clockText.length > 0
          ? props.clockText
          : formatClockFallback();
      Object.assign(clockEl.style, {
        color: colorOr(props.clockColor, "#f0f0f0ff"),
        fontSize: `${hd ? 22 : 32}px`,
        fontWeight: "500",
        fontVariantNumeric: "tabular-nums",
      });
      rightGroup.appendChild(clockEl);
    }

    root.appendChild(leftGroup);
    root.appendChild(rightGroup);
  };

  const syncPanelNode = (node: HostNode): void => {
    const el = node.element;
    if (!el) {
      return;
    }
    const state = getOrCreatePanelState(node);
    const props = node.props;
    const isFullScreen = props.isFullScreen === true;
    const preset = getPanelPreset(isFullScreen ? "full" : props.panelSize);
    const parentPanelSet = findAncestorPanelSet(node);
    const defaultSetSize = getDefaultPanelSetSize();
    const setHeight = parentPanelSet
      ? asPositiveNumber(parentPanelSet.props.height) ?? defaultSetSize.height
      : defaultSetSize.height;

    const width = isFullScreen
      ? asPositiveNumber(props.width) ?? stageWidth
      : asPositiveNumber(props.width) ?? preset.width;
    const height = asPositiveNumber(props.height) ?? setHeight;

    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
    node.layoutBounds = { x: 0, y: 0, width, height };
    el.dataset.rsgPanelSize =
      typeof props.panelSize === "string" ? props.panelSize : isFullScreen ? "full" : "narrow";

    const chrome = getOrCreateBackdropEl(el);
    chrome.innerHTML = "";
    const hasHeader =
      LIST_PANEL_TAGS.has(node.tag) &&
      ((typeof props.leftLabel === "string" && props.leftLabel.length > 0) ||
        (typeof props.rightLabel === "string" && props.rightLabel.length > 0));

    Object.assign(chrome.style, {
      borderRadius: isFullScreen ? "0px" : "8px",
      backgroundColor: "rgba(255, 255, 255, 0.03)",
      border: isFullScreen ? "none" : "1px solid rgba(255, 255, 255, 0.08)",
    });

    if (hasHeader) {
      const header = el.ownerDocument.createElement("div");
      header.dataset.rsgListPanelHeader = "";
      Object.assign(header.style, {
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: isHd() ? "8px 12px" : "12px 18px",
        borderBottom: "1px solid rgba(255, 255, 255, 0.14)",
        color: "#e2e8f0",
        fontFamily: defaultFontFamily,
        fontSize: `${isHd() ? 20 : 28}px`,
        fontWeight: "600",
      });

      const leftSpan = el.ownerDocument.createElement("span");
      leftSpan.dataset.rsgListPanelLeftLabel = "";
      leftSpan.textContent = typeof props.leftLabel === "string" ? props.leftLabel : "";
      const rightSpan = el.ownerDocument.createElement("span");
      rightSpan.dataset.rsgListPanelRightLabel = "";
      rightSpan.textContent = typeof props.rightLabel === "string" ? props.rightLabel : "";
      header.appendChild(leftSpan);
      header.appendChild(rightSpan);
      chrome.appendChild(header);
    }

    if (LIST_PANEL_TAGS.has(node.tag)) {
      const innerList = resolveListPanelInnerList(node);
      if (innerList && innerList.parent === node && hasHeader) {
        const headerOffset = isHd() ? 44 : 62;
        if (!innerList.props.translation) {
          innerList.layoutTranslation = [0, headerOffset];
          syncNodeTransform(innerList);
        }
      }

      const nextPanel = resolveListPanelNextPanel(node);
      const nextChanged = nextPanel !== state.lastNextPanelRef;
      state.lastNextPanelRef = nextPanel;

      if (node.tag === "managedListPanel") {
        // Matching ManagedListPanel.brs: hide any direct child Panel until PanelSet positions it.
        for (const child of node.children) {
          if (isPanelTag(child.tag) && child.element) {
            const parentSet = findAncestorPanelSet(node);
            if (!parentSet) {
              child.element.style.display = "none";
            }
          }
        }
      }

      if (nextChanged && nextPanel) {
        const parentSet = findAncestorPanelSet(node);
        if (parentSet) {
          markNodeDirty(parentSet);
          if (state.pendingSelectForward && props.selectButtonMovesPanelForward !== false) {
            state.pendingSelectForward = false;
            advancePanelSet(parentSet, false);
          }
        }
      }
    }
  };

  const syncPanelSetNode = (node: HostNode): void => {
    const el = node.element;
    if (!el) {
      return;
    }
    const state = getOrCreatePanelSetState(node);
    const props = node.props;
    const defaultSize = getDefaultPanelSetSize();
    const width = asPositiveNumber(props.width) ?? defaultSize.width;
    const height = asPositiveNumber(props.height) ?? defaultSize.height;
    const rawDuration = asNumber(props.slideDuration, 0.5);
    const durationSec = rawDuration > 10 ? rawDuration / 1000 : Math.max(0, rawDuration);

    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
    el.style.overflow = "hidden";
    node.layoutBounds = { x: 0, y: 0, width, height };

    const stack = getPanelSetStack(node, state);
    if (stack.length !== state.lastNumPanels) {
      state.lastNumPanels = stack.length;
      dispatchFieldChange(node.ref, "numPanels", stack.length);
    }

    if (stack.length === 0) {
      state.activeIndex = 0;
      el.dataset.rsgPanelCount = "0";
      el.dataset.rsgActivePanel = "-1";
      return;
    }

    state.activeIndex = Math.max(0, Math.min(stack.length - 1, state.activeIndex));
    el.dataset.rsgPanelCount = String(stack.length);
    el.dataset.rsgActivePanel = String(state.activeIndex);

    for (const panel of stack) {
      syncPanelNode(panel);
    }

    const activePanel = stack[state.activeIndex];
    const activeIsFull =
      activePanel.props.isFullScreen === true ||
      String(activePanel.props.panelSize ?? "").toLowerCase() === "full";
    const gap = isHd() ? 32 : 48;

    // Determine visible left/right window around activeIndex.
    let leftIdx = state.activeIndex;
    let rightIdx = -1;

    if (!activeIsFull) {
      if (state.activeIndex + 1 < stack.length) {
        const nextPanel = stack[state.activeIndex + 1];
        const nextIsFull =
          nextPanel.props.isFullScreen === true ||
          String(nextPanel.props.panelSize ?? "").toLowerCase() === "full" ||
          nextPanel.props.leftOnly === true;
        if (!nextIsFull) {
          rightIdx = state.activeIndex + 1;
        }
      } else if (state.activeIndex > 0) {
        const prevPanel = stack[state.activeIndex - 1];
        const prevIsFull =
          prevPanel.props.isFullScreen === true ||
          String(prevPanel.props.panelSize ?? "").toLowerCase() === "full";
        const activeLeftOnly = activePanel.props.leftOnly === true;
        if (!prevIsFull && !activeLeftOnly) {
          leftIdx = state.activeIndex - 1;
          rightIdx = state.activeIndex;
        }
      }
    }

    const leftPanel = stack[leftIdx];
    const leftPreset = getPanelPreset(leftPanel.props.panelSize);
    const leftX =
      leftPanel.props.isFullScreen === true
        ? 0
        : asNumber(leftPanel.props.leftPosition, leftPreset.leftPosition);
    const leftW = leftPanel.layoutBounds?.width ?? leftPreset.width;

    for (let i = 0; i < stack.length; i++) {
      const panel = stack[i];
      const pState = getOrCreatePanelState(panel);
      const pEl = panel.element;
      if (!pEl) {
        continue;
      }

      // If this panel is a managed child of a listPanel, ensure it is positioned relative to
      // the panelSet's left origin cleanly.
      let parentOffsetX = 0;
      if (panel.parent && panel.parent !== node && isPanelTag(panel.parent.tag)) {
        const parentTrans = panel.parent.layoutTranslation ?? [0, 0];
        parentOffsetX = parentTrans[0];
      }

      const pWidth = panel.layoutBounds?.width ?? getPanelPreset(panel.props.panelSize).width;
      let targetX: number;
      let offscreenLeft: boolean;
      let isLeftOrientation: boolean;
      let visibleInSet: boolean;

      if (i < leftIdx) {
        targetX = -pWidth - gap;
        offscreenLeft = true;
        isLeftOrientation = false;
        visibleInSet = false;
      } else if (i === leftIdx) {
        targetX = leftX;
        offscreenLeft = false;
        isLeftOrientation = true;
        visibleInSet = true;
      } else if (i === rightIdx) {
        targetX = leftX + leftW + gap;
        offscreenLeft = false;
        isLeftOrientation = false;
        visibleInSet = true;
      } else {
        targetX = width + gap;
        offscreenLeft = false;
        isLeftOrientation = false;
        visibleInSet = false;
      }

      panel.layoutTranslation = [targetX - parentOffsetX, 0];
      pEl.style.display = visibleInSet ? "" : "none";
      pEl.style.transition = durationSec > 0 ? `transform ${durationSec}s ease` : "";
      pEl.dataset.rsgPanelOffscreenLeft = String(offscreenLeft);
      pEl.dataset.rsgPanelLeftOrientation = String(isLeftOrientation);
      syncNodeTransform(panel);

      if (pState.isOffscreenLeft !== offscreenLeft) {
        pState.isOffscreenLeft = offscreenLeft;
        dispatchFieldChange(panel.ref, "isOffscreenLeft", offscreenLeft);
      }
      if (pState.leftOrientation !== isLeftOrientation) {
        pState.leftOrientation = isLeftOrientation;
        dispatchFieldChange(panel.ref, "leftOrientation", isLeftOrientation);
      }
    }
  };

  const advancePanelSet = (panelSetNode: HostNode, fromRightKey: boolean): boolean => {
    const state = getOrCreatePanelSetState(panelSetNode);
    const stack = getPanelSetStack(panelSetNode, state);
    if (state.activeIndex + 1 >= stack.length) {
      return false;
    }
    const current = stack[state.activeIndex];
    if (!fromRightKey && current.props.selectButtonMovesPanelForward === false) {
      return false;
    }
    state.activeIndex += 1;
    if (state.isGoingBack) {
      state.isGoingBack = false;
      dispatchFieldChange(panelSetNode.ref, "isGoingBack", false);
    }
    syncPanelSetNode(panelSetNode);
    focusPanelTarget(stack[state.activeIndex]);
    return true;
  };

  const stepBackPanelSet = (panelSetNode: HostNode): boolean => {
    const state = getOrCreatePanelSetState(panelSetNode);
    const stack = getPanelSetStack(panelSetNode, state);
    if (state.activeIndex <= 0 || stack.length === 0) {
      return false;
    }
    const current = stack[state.activeIndex];
    const goBackCount = Math.max(1, Math.floor(asNumber(current.props.goBackCount, 1)));
    const nextIdx = Math.max(0, state.activeIndex - goBackCount);
    state.activeIndex = nextIdx;
    if (!state.isGoingBack) {
      state.isGoingBack = true;
      dispatchFieldChange(panelSetNode.ref, "isGoingBack", true);
    } else {
      dispatchFieldChange(panelSetNode.ref, "isGoingBack", true);
    }
    syncPanelSetNode(panelSetNode);
    focusPanelTarget(stack[nextIdx]);
    return true;
  };

  const syncAnimatedImageNode = (node: HostNode): void => {
    const el = node.element;
    if (!el) {
      return;
    }
    const state = getOrCreateAnimatedImageState(node);
    const props = node.props;
    const uriRaw = typeof props.uri === "string" ? props.uri.trim() : "";
    const mimeRaw = typeof props.mimeType === "string" ? props.mimeType : "";
    const controlRaw = typeof props.control === "string" ? props.control.toLowerCase() : "";

    const setAiState = (nextState: string, nextError = "") => {
      if (state.state !== nextState) {
        state.state = nextState;
        dispatchFieldChange(node.ref, "state", nextState);
      }
      if (state.error !== nextError) {
        state.error = nextError;
        dispatchFieldChange(node.ref, "error", nextError);
      }
      el.dataset.rsgAnimatedImageState = state.state;
      if (state.error) {
        el.dataset.rsgAnimatedImageError = state.error;
      } else {
        delete el.dataset.rsgAnimatedImageError;
      }
    };

    const width = asPositiveNumber(props.width) ?? (state.mediaWidth > 0 ? state.mediaWidth : 0);
    const height = asPositiveNumber(props.height) ?? (state.mediaHeight > 0 ? state.mediaHeight : 0);
    if (width > 0) {
      el.style.width = `${width}px`;
    }
    if (height > 0) {
      el.style.height = `${height}px`;
    }
    node.layoutBounds = { x: 0, y: 0, width, height };

    const root = getOrCreateControlRoot(el);

    // Strict case-sensitive MIME validation matching Roku OS AnimatedImage.
    if (mimeRaw && !VALID_ANIMATED_IMAGE_MIMES.has(mimeRaw)) {
      state.lastUri = uriRaw;
      state.lastMimeType = mimeRaw;
      setAiState("error", `Unsupported mimeType: ${mimeRaw}`);
      renderAnimatedImageFallback(root, props, pkgBaseUrl, "failed");
      return;
    }

    if (!uriRaw) {
      state.lastUri = "";
      state.lastMimeType = mimeRaw;
      root.innerHTML = "";
      setAiState("stop", "");
      return;
    }

    const mediaChanged = uriRaw !== state.lastUri || mimeRaw !== state.lastMimeType;
    state.lastUri = uriRaw;
    state.lastMimeType = mimeRaw;

    const resolvedUrl = resolveAssetUrl(uriRaw, pkgBaseUrl);
    const inferredMime =
      mimeRaw ||
      (uriRaw.toLowerCase().endsWith(".mp4")
        ? "video/mp4"
        : uriRaw.toLowerCase().endsWith(".webp")
          ? "image/webp"
          : uriRaw.toLowerCase().endsWith(".json") || uriRaw.toLowerCase().endsWith(".lottie")
            ? "video/lottie+json"
            : "image/webp");

    const objectFit = mapDisplayModeToObjectFit(props.loadDisplayMode);

    if (mediaChanged) {
      root.innerHTML = "";
      setAiState("init", "");

      if (inferredMime === "video/mp4") {
        const video = el.ownerDocument.createElement("video");
        video.dataset.rsgAnimatedImageMedia = "video";
        video.src = resolvedUrl;
        video.muted = true;
        video.playsInline = true;
        video.loop = controlRaw === "loop";
        Object.assign(video.style, {
          width: "100%",
          height: "100%",
          objectFit,
          display: "block",
        });
        video.addEventListener("loadedmetadata", () => {
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            updateMediaDimensions(node, state, video.videoWidth, video.videoHeight);
          }
          setAiState("first", "");
        });
        video.addEventListener("error", () => {
          setAiState("error", `Failed to load media: ${uriRaw}`);
          renderAnimatedImageFallback(root, props, pkgBaseUrl, "failed");
        });
        root.appendChild(video);
      } else if (inferredMime === "video/lottie+json") {
        const badge = el.ownerDocument.createElement("div");
        badge.dataset.rsgAnimatedImageMedia = "lottie";
        badge.textContent = "Lottie";
        Object.assign(badge.style, {
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "rgba(30, 41, 59, 0.72)",
          color: "#e2e8f0",
          fontFamily: defaultFontFamily,
          fontSize: "16px",
        });
        root.appendChild(badge);
        setAiState("first", "");
      } else {
        const img = el.ownerDocument.createElement("img");
        img.dataset.rsgAnimatedImageMedia = "image";
        img.src = resolvedUrl;
        img.alt = "";
        Object.assign(img.style, {
          width: "100%",
          height: "100%",
          objectFit,
          display: "block",
        });
        img.addEventListener("load", () => {
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            updateMediaDimensions(node, state, img.naturalWidth, img.naturalHeight);
          }
          setAiState("first", "");
        });
        img.addEventListener("error", () => {
          setAiState("error", `Failed to load media: ${uriRaw}`);
          renderAnimatedImageFallback(root, props, pkgBaseUrl, "failed");
        });
        root.appendChild(img);
        setAiState("first", "");
      }
    }

    if (controlRaw && controlRaw !== state.lastControl) {
      state.lastControl = controlRaw;
      const videoEl = root.querySelector<HTMLVideoElement>("video");
      if (controlRaw === "play" || controlRaw === "loop") {
        if (videoEl) {
          videoEl.loop = controlRaw === "loop";
          try {
            const p = videoEl.play();
            if (p && typeof p.catch === "function") {
              p.catch(() => {});
            }
          } catch {
            // Headless DOM environments may not implement HTMLMediaElement.play().
          }
        }
        setAiState("decode", "");
      } else if (controlRaw === "pause") {
        videoEl?.pause?.();
        setAiState("stop", "");
      } else if (controlRaw === "rewind") {
        if (videoEl) {
          videoEl.pause?.();
          try {
            videoEl.currentTime = 0;
          } catch {
            // Ignore seek failure before metadata load.
          }
        }
        setAiState("first", "");
      }
    }
  };

  const updateMediaDimensions = (
    node: HostNode,
    state: AnimatedImageState,
    w: number,
    h: number
  ) => {
    let changed = false;
    if (state.mediaWidth !== w) {
      state.mediaWidth = w;
      dispatchFieldChange(node.ref, "mediaWidth", w);
      changed = true;
    }
    if (state.mediaHeight !== h) {
      state.mediaHeight = h;
      dispatchFieldChange(node.ref, "mediaHeight", h);
      changed = true;
    }
    if (changed) {
      markNodeDirty(node);
    }
  };

  const syncNode = (node: HostNode): void => {
    switch (node.tag) {
      case "button":
        syncButtonNode(node);
        break;
      case "buttonGroup":
        syncButtonGroupNode(node);
        break;
      case "overhang":
        syncOverhangNode(node);
        break;
      case "panel":
      case "listPanel":
      case "managedListPanel":
        syncPanelNode(node);
        break;
      case "panelSet":
        syncPanelSetNode(node);
        break;
      case "animatedImage":
        syncAnimatedImageNode(node);
        break;
    }
  };

  const handleKeyEvent = (node: HostNode, key: RemoteKeyName, press: boolean): boolean => {
    if (!press) {
      return false;
    }

    if (node.tag === "button") {
      if (key === "OK") {
        dispatchFieldChange(node.ref, "buttonSelected", true);
        return true;
      }
      return false;
    }

    if (node.tag === "buttonGroup") {
      const state = getOrCreateButtonGroupState(node);
      const count = getButtonGroupItemCount(node);
      if (count <= 0) {
        return false;
      }
      const isHoriz = node.props.layoutDirection === "horiz";
      const prevKey: RemoteKeyName = isHoriz ? "left" : "up";
      const nextKey: RemoteKeyName = isHoriz ? "right" : "down";

      if (key === prevKey) {
        if (state.focusedIndex > 0) {
          state.focusedIndex -= 1;
          dispatchFieldChange(node.ref, "buttonFocused", state.focusedIndex);
          markNodeDirty(node);
          return true;
        }
        return false;
      }
      if (key === nextKey) {
        if (state.focusedIndex < count - 1) {
          state.focusedIndex += 1;
          dispatchFieldChange(node.ref, "buttonFocused", state.focusedIndex);
          markNodeDirty(node);
          return true;
        }
        return false;
      }
      if (key === "OK") {
        dispatchFieldChange(node.ref, "buttonSelected", state.focusedIndex);
        if (!Array.isArray(node.props.buttons)) {
          const childButtons = node.children.filter((c) => c.tag === "button" && !c.isMetadata);
          const selectedChild = childButtons[state.focusedIndex];
          if (selectedChild) {
            dispatchFieldChange(selectedChild.ref, "buttonSelected", true);
          }
        }
        return true;
      }
      return false;
    }

    if (node.tag === "panelSet") {
      if (key === "right") {
        return advancePanelSet(node, true);
      }
      if (key === "left" || key === "back") {
        return stepBackPanelSet(node);
      }
      return false;
    }

    return false;
  };

  const handleFocusChange = (node: HostNode, focused: boolean): void => {
    if (node.tag === "button") {
      markNodeDirty(node);
      return;
    }

    if (node.tag === "buttonGroup") {
      if (focused) {
        const state = getOrCreateButtonGroupState(node);
        const count = getButtonGroupItemCount(node);
        if (count > 0) {
          state.focusedIndex = Math.max(0, Math.min(count - 1, state.focusedIndex));
          dispatchFieldChange(node.ref, "buttonFocused", state.focusedIndex);
        }
      }
      markNodeDirty(node);
      return;
    }

    if (LIST_PANEL_TAGS.has(node.tag) && focused) {
      const innerList = resolveListPanelInnerList(node);
      if (innerList && !isInFocusChain(innerList)) {
        focusPanelTarget(node);
      }
      return;
    }

    if (node.tag === "panelSet" && focused) {
      const state = getOrCreatePanelSetState(node);
      const stack = getPanelSetStack(node, state);
      const active = stack[state.activeIndex];
      if (active && !isInFocusChain(active)) {
        focusPanelTarget(active);
      }
    }
  };

  const notifyListEvent = (
    listNode: HostNode,
    field: "itemFocused" | "itemSelected",
    value: number
  ): void => {
    const ownerPanel = findAncestorPanel(listNode);
    if (!ownerPanel || !LIST_PANEL_TAGS.has(ownerPanel.tag)) {
      return;
    }
    const resolvedList = resolveListPanelInnerList(ownerPanel);
    if (resolvedList !== listNode && !isDescendantOrSelf(ownerPanel, listNode)) {
      return;
    }

    const pState = getOrCreatePanelState(ownerPanel);
    const createOnFocus = ownerPanel.props.createNextPanelOnItemFocus !== false;

    if (field === "itemFocused") {
      pState.pendingSelectForward = false;
      if (createOnFocus && value >= 0 && value !== pState.lastCreateNextPanelIndex) {
        pState.lastCreateNextPanelIndex = value;
        dispatchFieldChange(ownerPanel.ref, "createNextPanelIndex", value);
      }
      return;
    }

    if (field === "itemSelected") {
      const parentSet = findAncestorPanelSet(ownerPanel);
      if (!createOnFocus && value >= 0) {
        pState.lastCreateNextPanelIndex = value;
        dispatchFieldChange(ownerPanel.ref, "createNextPanelIndex", value);
      }
      if (!parentSet) {
        return;
      }
      if (ownerPanel.props.selectButtonMovesPanelForward === false) {
        return;
      }
      const stack = getPanelSetStack(parentSet, getOrCreatePanelSetState(parentSet));
      const ownerIdx = stack.indexOf(ownerPanel);
      if (ownerIdx >= 0 && ownerIdx + 1 < stack.length) {
        advancePanelSet(parentSet, false);
      } else if (ownerPanel.tag === "managedListPanel") {
        // Matching ManagedListPanel.brs: hold forward transition until nextPanel arrives.
        pState.pendingSelectForward = true;
      }
    }
  };

  const notifyPropWritten = (node: HostNode, propName: string, _value: HostPropValue): void => {
    if (node.tag === "animatedImage" && propName === "control") {
      const state = getOrCreateAnimatedImageState(node);
      // Clear lastControl so repeated control commands (e.g. rewind -> play -> rewind) re-fire.
      state.lastControl = "";
    }
  };

  const removeNode = (node: HostNode): void => {
    buttonGroupStates.delete(node.ref);
    panelStates.delete(node.ref);
    panelSetStates.delete(node.ref);
    animatedImageStates.delete(node.ref);
    delegatingFocus.delete(node.ref);
  };

  const setStageSize = (width: number, height: number): void => {
    stageWidth = width;
    stageHeight = height;
  };

  const dispose = (): void => {
    buttonGroupStates.clear();
    panelStates.clear();
    panelSetStates.clear();
    animatedImageStates.clear();
    delegatingFocus.clear();
  };

  return {
    syncNode,
    handleKeyEvent,
    handleFocusChange,
    notifyListEvent,
    notifyPropWritten,
    removeNode,
    setStageSize,
    dispose,
  };
}

function mapDisplayModeToObjectFit(mode: unknown): string {
  switch (typeof mode === "string" ? mode.toLowerCase() : "") {
    case "scaletofill":
      return "fill";
    case "scaletozoom":
      return "cover";
    case "noscale":
      return "none";
    default:
      return "contain";
  }
}

function renderAnimatedImageFallback(
  root: HTMLDivElement,
  props: Record<string, HostPropValue>,
  pkgBaseUrl: string,
  kind: "loading" | "failed"
): void {
  root.innerHTML = "";
  const uri = kind === "failed" ? props.failedBitmapUri : props.loadingBitmapUri;
  const opacity = kind === "failed" ? props.failedBitmapOpacity : props.loadingBitmapOpacity;
  if (typeof uri === "string" && uri.length > 0) {
    const img = root.ownerDocument.createElement("img");
    img.src = resolveAssetUrl(uri, pkgBaseUrl);
    img.alt = "";
    img.dataset.rsgAnimatedImageFallback = kind;
    Object.assign(img.style, {
      width: "100%",
      height: "100%",
      objectFit: mapDisplayModeToObjectFit(props.loadDisplayMode),
      opacity: typeof opacity === "number" ? String(opacity) : "1",
    });
    root.appendChild(img);
  }
}
