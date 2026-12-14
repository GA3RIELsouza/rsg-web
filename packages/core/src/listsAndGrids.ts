import type { RemoteKeyName } from "@roku-sdk/interfaces";

import { resolveAssetUrl } from "./assets.js";
import { parseRsgColor } from "./color.js";
import { DEFAULT_SYSTEM_FONT_FAMILY, resolveFontProp } from "./fonts.js";
import type { HostNode, HostPropValue } from "./nodes.js";
import { DEFAULT_STAGE_WIDTH } from "./stage.js";

export const LIST_AND_GRID_VISUAL_TAGS = new Set<string>([
  "labelList",
  "checkList",
  "radioButtonList",
  "markupList",
  "markupGrid",
  "posterGrid",
  "rowList",
  "zoomRowList",
  "timeGrid",
  "targetGroup",
  "targetList",
]);

export const ARRAY_GRID_SUBTYPE_TAGS = new Set<string>([
  "labelList",
  "checkList",
  "radioButtonList",
  "markupList",
  "markupGrid",
  "posterGrid",
  "rowList",
]);

export function isListOrGridTag(tag: string): boolean {
  return LIST_AND_GRID_VISUAL_TAGS.has(tag);
}

export function isArrayGridTag(tag: string): boolean {
  return ARRAY_GRID_SUBTYPE_TAGS.has(tag);
}

export type ListGridFieldDispatcher = (
  nodeRef: object,
  fieldName: string,
  value: unknown
) => boolean;

export interface ListsAndGridsControllerOptions {
  pkgBaseUrl: string;
  stageWidth?: number;
  defaultFontFamily?: string;
  dispatchFieldChange: ListGridFieldDispatcher;
  markNodeDirty: (node: HostNode) => void;
  onListEvent?: (node: HostNode, field: "itemFocused" | "itemSelected", value: number) => void;
}

export interface ListsAndGridsController {
  syncNode: (node: HostNode) => void;
  handleKeyEvent: (node: HostNode, key: RemoteKeyName, press: boolean) => boolean;
  handleFocusChange: (node: HostNode, focused: boolean) => void;
  getFocusedItemIndex: (node: HostNode) => number;
  removeNode: (node: HostNode) => void;
  setStageSize: (width: number) => void;
  dispose: () => void;
}

interface ContentItemData {
  node: HostNode | null;
  props: Record<string, HostPropValue>;
  isSection: boolean;
  sectionTitle?: string;
  children: ContentItemData[];
}

type FocusAnimationStyle = "floatingfocus" | "fixedfocus" | "fixedfocuswrap";

interface ListGridState {
  focusedIndex: number;
  scrollOffset: number;
  focusedRow: number;
  rowScrollOffset: number;
  rowFocusCols: number[];
  rowScrollCols: number[];
  checkedState: boolean[];
  checkedItem: number;
  lastJumpToItem: number | undefined;
  lastAnimateToItem: number | undefined;
  lastJumpToRow: number | undefined;
  lastAnimateToRow: number | undefined;
  lastJumpToRowItemKey: string | undefined;
  lastCheckedStateProp: unknown;
  lastCheckedItemProp: unknown;
  // TimeGrid specific
  focusInChannelInfo: boolean;
  lastJumpToChannel: number | undefined;
  lastAnimateToChannel: number | undefined;
  lastJumpToProgram: number | undefined;
  lastJumpToChannelInfo: number | undefined;
  // TargetList specific
  floatingTargetSetIndex: number;
  lastAnimateToTargetSet: unknown;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asTuple2(value: unknown): [number, number] | undefined {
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

function asRect(value: unknown): [number, number, number, number] | undefined {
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
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (
      typeof obj.x === "number" &&
      typeof obj.y === "number" &&
      typeof obj.width === "number" &&
      typeof obj.height === "number"
    ) {
      return [obj.x, obj.y, obj.width, obj.height];
    }
  }
  return undefined;
}

function getArrayValue<T>(arr: unknown, index: number, fallback: T): T {
  if (!Array.isArray(arr) || arr.length === 0) {
    return fallback;
  }
  const idx = Math.min(Math.max(0, index), arr.length - 1);
  const val = arr[idx];
  return (val !== undefined ? val : fallback) as T;
}

function normalizeFocusStyle(value: unknown, fallback: FocusAnimationStyle): FocusAnimationStyle {
  if (typeof value !== "string") {
    return fallback;
  }
  const lower = value.trim().toLowerCase();
  if (lower === "floatingfocus" || lower === "fixedfocus" || lower === "fixedfocuswrap") {
    return lower;
  }
  return fallback;
}

function getPropCaseInsensitive(
  props: Record<string, HostPropValue>,
  ...keys: string[]
): HostPropValue | undefined {
  for (const key of keys) {
    if (props[key] !== undefined) {
      return props[key];
    }
  }
  const lowered = new Set(keys.map((k) => k.toLowerCase()));
  for (const [k, v] of Object.entries(props)) {
    if (lowered.has(k.toLowerCase()) && v !== undefined) {
      return v;
    }
  }
  return undefined;
}

function getStringProp(props: Record<string, HostPropValue>, ...keys: string[]): string {
  const val = getPropCaseInsensitive(props, ...keys);
  return typeof val === "string" ? val : "";
}

function getPosterUrl(props: Record<string, HostPropValue>, pkgBaseUrl: string): string {
  const raw = getStringProp(
    props,
    "fhdPosterUrl",
    "hdPosterUrl",
    "sdPosterUrl",
    "hdGridPosterUrl",
    "hdListPosterUrl",
    "uri",
    "posterUrl"
  );
  return raw ? resolveAssetUrl(raw, pkgBaseUrl) : "";
}

function isHostNode(value: unknown): value is HostNode {
  return Boolean(value && typeof value === "object" && "ref" in value && "props" in value && "children" in value);
}

function extractContentNode(node: HostNode): HostNode | null {
  if (isHostNode(node.props.content)) {
    return node.props.content;
  }
  const child = node.children.find((c) => c.tag === "contentNode");
  return child ?? null;
}

function buildContentTree(root: HostNode | null): ContentItemData[] {
  if (!root) {
    return [];
  }
  const items: ContentItemData[] = [];
  for (const child of root.children) {
    const contentType = getStringProp(child.props, "contentType").toUpperCase();
    const isSection = contentType === "SECTION";
    items.push({
      node: child,
      props: child.props,
      isSection,
      sectionTitle: isSection ? getStringProp(child.props, "title") : undefined,
      children: buildContentTree(child),
    });
  }
  return items;
}

function flattenListItems(rawChildren: ContentItemData[]): Array<{
  item: ContentItemData;
  sectionHeader?: string;
}> {
  const result: Array<{ item: ContentItemData; sectionHeader?: string }> = [];
  for (const entry of rawChildren) {
    if (entry.isSection && entry.children.length > 0) {
      for (let i = 0; i < entry.children.length; i++) {
        result.push({
          item: entry.children[i],
          sectionHeader: i === 0 ? entry.sectionTitle : undefined,
        });
      }
    } else if (!entry.isSection) {
      result.push({ item: entry });
    }
  }
  return result;
}

function getOrCreateWrapper(el: HTMLElement, attr: string): HTMLDivElement {
  let wrapper = el.querySelector<HTMLDivElement>(`:scope > [data-rsg-part="${attr}"]`);
  if (!wrapper) {
    wrapper = el.ownerDocument.createElement("div");
    wrapper.dataset.rsgPart = attr;
    Object.assign(wrapper.style, {
      position: "relative",
      width: "100%",
      height: "100%",
      boxSizing: "border-box",
    });
    el.appendChild(wrapper);
  }
  return wrapper;
}

function applyTypography(
  el: HTMLElement,
  fontProp: unknown,
  colorProp: unknown,
  fallbackColor: string,
  fallbackSizePx: number,
  pkgBaseUrl: string,
  defaultFontFamily?: string
): void {
  const font = resolveFontProp(
    fontProp,
    el.ownerDocument,
    pkgBaseUrl,
    undefined,
    defaultFontFamily ?? DEFAULT_SYSTEM_FONT_FAMILY
  );
  if (font) {
    el.style.fontFamily = font.fontFamily;
    el.style.fontSize = `${font.fontSize}px`;
    el.style.fontWeight = font.fontWeight ?? "normal";
  } else {
    el.style.fontFamily = defaultFontFamily ?? DEFAULT_SYSTEM_FONT_FAMILY;
    el.style.fontSize = `${fallbackSizePx}px`;
    el.style.fontWeight = "normal";
  }
  el.style.color = parseRsgColor(colorProp as string | number | null | undefined) ?? fallbackColor;
}

function formatClockSlot(epochSec: number, hideAmPm = false): string {
  const d = new Date(epochSec * 1000);
  let hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, "0");
  const suffix = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  return hideAmPm ? `${hours}:${mins}` : `${hours}:${mins} ${suffix}`;
}

function createInitialState(): ListGridState {
  return {
    focusedIndex: -1,
    scrollOffset: 0,
    focusedRow: 0,
    rowScrollOffset: 0,
    rowFocusCols: [],
    rowScrollCols: [],
    checkedState: [],
    checkedItem: -1,
    lastJumpToItem: undefined,
    lastAnimateToItem: undefined,
    lastJumpToRow: undefined,
    lastAnimateToRow: undefined,
    lastJumpToRowItemKey: undefined,
    lastCheckedStateProp: undefined,
    lastCheckedItemProp: undefined,
    focusInChannelInfo: false,
    lastJumpToChannel: undefined,
    lastAnimateToChannel: undefined,
    lastJumpToProgram: undefined,
    lastJumpToChannelInfo: undefined,
    floatingTargetSetIndex: 0,
    lastAnimateToTargetSet: undefined,
  };
}

function extractTargetSetInfo(
  node: unknown,
  defaultFocusIndex: number
): { rects: Array<[number, number, number, number]>; focusIndex: number; color: string } {
  if (!isHostNode(node)) {
    return { rects: [], focusIndex: defaultFocusIndex, color: "#ffffff80" };
  }
  const rawRects = Array.isArray(node.props.targetRects) ? node.props.targetRects : [];
  const rects: Array<[number, number, number, number]> = [];
  for (const r of rawRects) {
    const parsed = asRect(r);
    if (parsed) {
      rects.push(parsed);
    }
  }
  const rawFocus = asNumber(node.props.focusIndex, -1);
  const focusIndex = rawFocus >= 0 ? rawFocus : defaultFocusIndex;
  const color = parseRsgColor(node.props.color as string | number | null | undefined) ?? "#ffffff80";
  return { rects, focusIndex, color };
}

export function createListsAndGridsController(
  options: ListsAndGridsControllerOptions
): ListsAndGridsController {
  let stageWidth = options.stageWidth ?? DEFAULT_STAGE_WIDTH;
  const { pkgBaseUrl, defaultFontFamily, dispatchFieldChange, markNodeDirty, onListEvent } =
    options;
  const states = new Map<object, ListGridState>();

  const isFhd = () => stageWidth >= 1600;

  const getState = (node: HostNode): ListGridState => {
    let state = states.get(node.ref);
    if (!state) {
      state = createInitialState();
      states.set(node.ref, state);
    }
    return state;
  };

  const emitListFocus = (node: HostNode, prevIdx: number, nextIdx: number, col = 0) => {
    if (prevIdx >= 0 && prevIdx !== nextIdx) {
      dispatchFieldChange(node.ref, "itemUnfocused", prevIdx);
    }
    dispatchFieldChange(node.ref, "itemFocused", nextIdx);
    dispatchFieldChange(node.ref, "currFocusRow", nextIdx);
    if (node.tag === "markupGrid" || node.tag === "posterGrid") {
      dispatchFieldChange(node.ref, "currFocusColumn", col);
    }
    if (node.tag === "targetGroup" || node.tag === "targetList") {
      dispatchFieldChange(node.ref, "currFocusItemIndex", nextIdx);
    }
    onListEvent?.(node, "itemFocused", nextIdx);
  };

  const syncCheckedProps = (node: HostNode, state: ListGridState, itemCount: number) => {
    if (node.tag === "checkList") {
      if (node.props.checkedState !== state.lastCheckedStateProp) {
        state.lastCheckedStateProp = node.props.checkedState;
        const incoming = Array.isArray(node.props.checkedState) ? node.props.checkedState : [];
        const next = new Array<boolean>(itemCount).fill(false);
        for (let i = 0; i < itemCount; i++) {
          if (i < incoming.length && typeof incoming[i] === "boolean") {
            next[i] = incoming[i];
          } else if (i < state.checkedState.length) {
            next[i] = state.checkedState[i];
          }
        }
        state.checkedState = next;
      } else if (state.checkedState.length !== itemCount) {
        const next = new Array<boolean>(itemCount).fill(false);
        for (let i = 0; i < Math.min(itemCount, state.checkedState.length); i++) {
          next[i] = state.checkedState[i];
        }
        state.checkedState = next;
      }
    } else if (node.tag === "radioButtonList") {
      if (node.props.checkedItem !== state.lastCheckedItemProp) {
        state.lastCheckedItemProp = node.props.checkedItem;
        if (typeof node.props.checkedItem === "number" && Number.isInteger(node.props.checkedItem)) {
          state.checkedItem = node.props.checkedItem;
        }
      }
    }
  };

  const applyJumpPropsForFlatList = (
    node: HostNode,
    state: ListGridState,
    itemCount: number,
    numCols = 1
  ) => {
    if (itemCount === 0) {
      return;
    }
    const jump =
      typeof node.props.jumpToItem === "number" && Number.isFinite(node.props.jumpToItem)
        ? Math.floor(node.props.jumpToItem)
        : undefined;
    const anim =
      typeof node.props.animateToItem === "number" && Number.isFinite(node.props.animateToItem)
        ? Math.floor(node.props.animateToItem)
        : undefined;

    let target: number | undefined;
    if (jump !== undefined && jump !== state.lastJumpToItem) {
      state.lastJumpToItem = jump;
      target = jump;
    } else if (anim !== undefined && anim !== state.lastAnimateToItem) {
      state.lastAnimateToItem = anim;
      target = anim;
    }

    if (target !== undefined) {
      const clamped = Math.max(0, Math.min(itemCount - 1, target));
      const prev = state.focusedIndex;
      state.focusedIndex = clamped;
      const row = Math.floor(clamped / Math.max(1, numCols));
      const col = clamped % Math.max(1, numCols);
      state.scrollOffset = row;
      if (prev !== clamped) {
        emitListFocus(node, prev, clamped, col);
      }
    }
  };

  const renderVerticalList = (node: HostNode, state: ListGridState) => {
    const el = node.element!;
    const doc = el.ownerDocument;
    const props = node.props;
    const fhd = isFhd();

    const defaultSize: [number, number] = fhd ? [510, 72] : [340, 48];
    const itemSize = asTuple2(props.itemSize) ?? defaultSize;
    const itemWidth = itemSize[0] > 0 ? itemSize[0] : defaultSize[0];
    const itemHeight = itemSize[1] > 0 ? itemSize[1] : defaultSize[1];
    const itemSpacing = asTuple2(props.itemSpacing) ?? [0, 0];
    const spacingY = itemSpacing[1];
    const numRows = Math.max(1, Math.floor(asNumber(props.numRows, 12)));
    const vertStyle = normalizeFocusStyle(props.vertFocusAnimationStyle, "fixedfocuswrap");
    const drawFocusFeedback = props.drawFocusFeedback !== false;
    const textHorizAlign = typeof props.textHorizAlign === "string" ? props.textHorizAlign : "left";
    const rowHeights = Array.isArray(props.rowHeights) ? props.rowHeights : [];
    const rowSpacings = Array.isArray(props.rowSpacings) ? props.rowSpacings : [];

    const rawTree = buildContentTree(extractContentNode(node));
    const entries = flattenListItems(rawTree);
    const count = entries.length;

    syncCheckedProps(node, state, count);
    applyJumpPropsForFlatList(node, state, count, 1);

    if (count > 0 && state.focusedIndex >= count) {
      state.focusedIndex = count - 1;
    }
    const activeIndex = state.focusedIndex >= 0 ? state.focusedIndex : 0;

    const visibleCount = Math.min(numRows, count);
    const canWrap = vertStyle === "fixedfocuswrap" && count >= numRows && count > 1;
    const focusSlot = Math.min(
      Math.max(0, Math.floor(asNumber(props.focusRow, 0))),
      Math.max(0, visibleCount - 1)
    );

    const visibleIndices: Array<{ index: number; showWrapDividerBefore: boolean }> = [];
    if (count > 0) {
      if (canWrap) {
        const start = ((activeIndex - focusSlot) % count + count) % count;
        for (let slot = 0; slot < visibleCount; slot++) {
          const idx = (start + slot) % count;
          const prevIdx = slot > 0 ? (start + slot - 1) % count : -1;
          visibleIndices.push({
            index: idx,
            showWrapDividerBefore: slot > 0 && prevIdx === count - 1 && idx === 0,
          });
        }
      } else {
        let start = state.scrollOffset;
        if (vertStyle === "fixedfocus") {
          start = Math.max(0, Math.min(Math.max(0, count - 1), activeIndex - focusSlot));
        } else {
          if (activeIndex < start) {
            start = activeIndex;
          } else if (activeIndex >= start + visibleCount) {
            start = activeIndex - visibleCount + 1;
          }
          start = Math.max(0, Math.min(Math.max(0, count - visibleCount), start));
        }
        state.scrollOffset = start;
        for (let slot = 0; slot < visibleCount && start + slot < count; slot++) {
          visibleIndices.push({ index: start + slot, showWrapDividerBefore: false });
        }
      }
    }

    const totalHeight = visibleIndices.reduce((acc, entry, slot) => {
      const h = asNumber(rowHeights[entry.index], itemHeight);
      const sp = slot < visibleIndices.length - 1 ? asNumber(rowSpacings[entry.index], spacingY) : 0;
      const dividerH = entry.showWrapDividerBefore ? asNumber(props.wrapDividerHeight, fhd ? 18 : 12) : 0;
      return acc + h + sp + dividerH;
    }, 0);

    el.style.width = `${itemWidth}px`;
    el.style.height = `${Math.max(totalHeight, count === 0 ? itemHeight : 0)}px`;
    el.dataset.rsgItemCount = String(count);
    el.dataset.rsgFocusIndex = String(state.focusedIndex);
    el.dataset.rsgVertFocusStyle = vertStyle;

    const wrapper = getOrCreateWrapper(el, "list-body");
    wrapper.textContent = "";
    Object.assign(wrapper.style, {
      display: "flex",
      flexDirection: "column",
      overflow: "hidden",
    });

    const focusBlend = parseRsgColor(props.focusBitmapBlendColor as string | undefined);
    const footprintBlend = parseRsgColor(props.focusFootprintBlendColor as string | undefined);
    const focusBgUrl =
      typeof props.focusBitmapUri === "string" && props.focusBitmapUri
        ? resolveAssetUrl(props.focusBitmapUri, pkgBaseUrl)
        : "";
    const footprintBgUrl =
      typeof props.focusFootprintBitmapUri === "string" && props.focusFootprintBitmapUri
        ? resolveAssetUrl(props.focusFootprintBitmapUri, pkgBaseUrl)
        : "";

    let cursorY = 0;
    for (let slot = 0; slot < visibleIndices.length; slot++) {
      const { index, showWrapDividerBefore } = visibleIndices[slot];
      const entry = entries[index];
      const h = asNumber(rowHeights[index], itemHeight);
      const sp = slot < visibleIndices.length - 1 ? asNumber(rowSpacings[index], spacingY) : 0;

      if (showWrapDividerBefore) {
        const divH = asNumber(props.wrapDividerHeight, fhd ? 18 : 12);
        const divider = doc.createElement("div");
        divider.dataset.rsgWrapDivider = "true";
        Object.assign(divider.style, {
          width: props.wrapDividerWidth ? `${props.wrapDividerWidth}px` : "100%",
          height: `${divH}px`,
          display: "flex",
          alignItems: "center",
          flexShrink: "0",
        });
        const line = doc.createElement("div");
        Object.assign(line.style, {
          width: "100%",
          height: "2px",
          backgroundColor: "rgba(255, 255, 255, 0.35)",
        });
        divider.appendChild(line);
        wrapper.appendChild(divider);
        cursorY += divH;
      }

      if (entry.sectionHeader && vertStyle !== "floatingfocus") {
        const secEl = doc.createElement("div");
        secEl.dataset.rsgSectionDivider = "true";
        secEl.textContent = entry.sectionHeader;
        Object.assign(secEl.style, {
          width: "100%",
          padding: "4px 8px",
          fontSize: fhd ? "22px" : "16px",
          fontWeight: "600",
          color: parseRsgColor(props.sectionDividerTextColor as string | undefined) ?? "#94a3b8",
          borderBottom: "1px solid rgba(148, 163, 184, 0.35)",
          boxSizing: "border-box",
        });
        wrapper.appendChild(secEl);
      }

      const isCurrent = index === activeIndex && count > 0;
      const isFocusedItem = isCurrent && node.focused;
      const isFootprint = isCurrent && !node.focused;

      const rowEl = doc.createElement("div");
      rowEl.dataset.rsgListItem = String(index);
      if (isFocusedItem) {
        rowEl.dataset.rsgItemFocused = "true";
      }
      if (node.tag === "markupList" && typeof props.itemComponentName === "string") {
        rowEl.dataset.rsgItemComponent = props.itemComponentName;
      }

      Object.assign(rowEl.style, {
        position: "relative",
        width: `${itemWidth}px`,
        height: `${h}px`,
        marginBottom: sp > 0 ? `${sp}px` : "0px",
        display: "flex",
        alignItems: "center",
        padding: fhd ? "0 18px" : "0 12px",
        gap: fhd ? "16px" : "10px",
        boxSizing: "border-box",
        borderRadius: "6px",
        flexShrink: "0",
        overflow: "hidden",
      });

      if (drawFocusFeedback && isFocusedItem) {
        if (focusBgUrl) {
          rowEl.style.backgroundImage = `url("${focusBgUrl}")`;
          rowEl.style.backgroundSize = "100% 100%";
        } else {
          rowEl.style.backgroundColor = focusBlend ?? "#e2e8f0";
        }
      } else if (drawFocusFeedback && isFootprint) {
        if (footprintBgUrl) {
          rowEl.style.backgroundImage = `url("${footprintBgUrl}")`;
          rowEl.style.backgroundSize = "100% 100%";
        } else {
          rowEl.style.backgroundColor = footprintBlend ?? "rgba(148, 163, 184, 0.22)";
        }
      }

      if (node.tag === "checkList") {
        const isChecked = state.checkedState[index] === true;
        rowEl.dataset.rsgChecked = String(isChecked);
        const iconEl = doc.createElement("span");
        iconEl.dataset.rsgCheckbox = isChecked ? "checked" : "unchecked";
        const iconSize = fhd ? 30 : 20;
        Object.assign(iconEl.style, {
          width: `${iconSize}px`,
          height: `${iconSize}px`,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          border: `2px solid ${isFocusedItem ? "#262626" : "#e2e8f0"}`,
          borderRadius: "4px",
          fontSize: fhd ? "20px" : "14px",
          fontWeight: "700",
          color: isFocusedItem ? "#262626" : "#ffffff",
          flexShrink: "0",
        });
        iconEl.textContent = isChecked ? "✓" : "";
        rowEl.appendChild(iconEl);
      } else if (node.tag === "radioButtonList") {
        const isChecked = state.checkedItem === index;
        rowEl.dataset.rsgChecked = String(isChecked);
        const iconEl = doc.createElement("span");
        iconEl.dataset.rsgRadio = isChecked ? "checked" : "unchecked";
        const iconSize = fhd ? 30 : 20;
        Object.assign(iconEl.style, {
          width: `${iconSize}px`,
          height: `${iconSize}px`,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: fhd ? "24px" : "16px",
          fontWeight: "700",
          color: isFocusedItem ? "#262626" : "#ffffff",
          flexShrink: "0",
        });
        iconEl.textContent = isChecked ? "✓" : "";
        rowEl.appendChild(iconEl);
      } else if (node.tag === "markupList") {
        const posterUrl = getPosterUrl(entry.item.props, pkgBaseUrl);
        if (posterUrl) {
          const thumb = doc.createElement("img");
          thumb.src = posterUrl;
          const thumbH = Math.max(24, h - 16);
          Object.assign(thumb.style, {
            width: `${Math.round(thumbH * 1.5)}px`,
            height: `${thumbH}px`,
            objectFit: "cover",
            borderRadius: "4px",
            flexShrink: "0",
          });
          rowEl.appendChild(thumb);
        }
      }

      const labelEl = doc.createElement("span");
      labelEl.dataset.rsgListItemText = "";
      labelEl.textContent =
        getStringProp(entry.item.props, "title", "shortDescriptionLine1", "text") || `Item ${index + 1}`;
      Object.assign(labelEl.style, {
        flex: "1",
        minWidth: "0",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        textAlign:
          textHorizAlign === "center" ? "center" : textHorizAlign === "right" ? "right" : "left",
      });
      applyTypography(
        labelEl,
        isFocusedItem ? (props.focusedFont ?? props.font) : props.font,
        isFocusedItem ? props.focusedColor : props.color,
        isFocusedItem ? "#262626" : "#dddddd",
        fhd ? 30 : 20,
        pkgBaseUrl,
        defaultFontFamily
      );
      rowEl.appendChild(labelEl);
      wrapper.appendChild(rowEl);
      cursorY += h + sp;
    }

    node.layoutBounds = { x: 0, y: 0, width: itemWidth, height: cursorY };
  };

  const render2DGrid = (node: HostNode, state: ListGridState) => {
    const el = node.element!;
    const doc = el.ownerDocument;
    const props = node.props;
    const fhd = isFhd();
    const isPosterGrid = node.tag === "posterGrid";

    const numColumns = Math.max(1, Math.floor(asNumber(props.numColumns, 1)));
    const numRows = Math.max(1, Math.floor(asNumber(props.numRows, 1)));
    const rawSize = isPosterGrid
      ? (asTuple2(props.basePosterSize) ?? asTuple2(props.itemSize) ?? [0, 0])
      : (asTuple2(props.itemSize) ?? [0, 0]);
    const cellW = rawSize[0] > 0 ? rawSize[0] : fhd ? 240 : 160;
    const cellH = rawSize[1] > 0 ? rawSize[1] : fhd ? 160 : 110;
    const spacing = asTuple2(props.itemSpacing) ?? [0, 0];
    const gapX = spacing[0];
    const gapY = spacing[1];
    const vertStyle = normalizeFocusStyle(props.vertFocusAnimationStyle, "fixedfocuswrap");
    const horizStyle = normalizeFocusStyle(props.horizFocusAnimationStyle, "floatingfocus");
    const drawFocusFeedback = props.drawFocusFeedback !== false;

    const caption1Lines = isPosterGrid ? Math.max(0, Math.floor(asNumber(props.caption1NumLines, 0))) : 0;
    const caption2Lines = isPosterGrid ? Math.max(0, Math.floor(asNumber(props.caption2NumLines, 0))) : 0;
    const captionH = (caption1Lines + caption2Lines) * (fhd ? 26 : 18);
    const captionVert = typeof props.captionVertAlignment === "string" ? props.captionVertAlignment : "below";
    const captionHoriz = typeof props.captionHorizAlignment === "string" ? props.captionHorizAlignment : "center";

    const entries = flattenListItems(buildContentTree(extractContentNode(node)));
    const count = entries.length;
    applyJumpPropsForFlatList(node, state, count, numColumns);

    if (count > 0 && state.focusedIndex >= count) {
      state.focusedIndex = count - 1;
    }
    const activeIndex = state.focusedIndex >= 0 ? state.focusedIndex : 0;
    const activeRow = Math.floor(activeIndex / numColumns);
    const totalRows = Math.ceil(count / numColumns);

    let startRow = state.scrollOffset;
    if (vertStyle === "fixedfocus") {
      startRow = Math.max(0, Math.min(Math.max(0, totalRows - 1), activeRow));
    } else {
      if (activeRow < startRow) {
        startRow = activeRow;
      } else if (activeRow >= startRow + numRows) {
        startRow = activeRow - numRows + 1;
      }
      startRow = Math.max(0, Math.min(Math.max(0, totalRows - numRows), startRow));
    }
    state.scrollOffset = startRow;

    const totalRowH = cellH + (captionVert === "below" || captionVert === "above" ? captionH : 0);
    const totalW = numColumns * cellW + Math.max(0, numColumns - 1) * gapX;
    const visibleRows = Math.min(numRows, Math.max(1, totalRows));
    const totalH = visibleRows * totalRowH + Math.max(0, visibleRows - 1) * gapY;

    el.style.width = `${totalW}px`;
    el.style.height = `${totalH}px`;
    el.dataset.rsgItemCount = String(count);
    el.dataset.rsgFocusIndex = String(state.focusedIndex);
    el.dataset.rsgVertFocusStyle = vertStyle;
    el.dataset.rsgHorizFocusStyle = horizStyle;

    const wrapper = getOrCreateWrapper(el, "grid-body");
    wrapper.textContent = "";
    Object.assign(wrapper.style, {
      display: "grid",
      gridTemplateColumns: `repeat(${numColumns}, ${cellW}px)`,
      columnGap: `${gapX}px`,
      rowGap: `${gapY}px`,
      alignContent: "start",
      overflow: "hidden",
    });

    const startIndex = startRow * numColumns;
    const endIndex = Math.min(count, startIndex + numRows * numColumns);
    const focusColor = parseRsgColor(props.focusBitmapBlendColor as string | undefined) ?? "#38bdf8";

    for (let idx = startIndex; idx < endIndex; idx++) {
      const entry = entries[idx];
      const isFocusedItem = idx === activeIndex && node.focused;
      const isFootprint = idx === activeIndex && !node.focused;

      const cellEl = doc.createElement("div");
      cellEl.dataset.rsgGridItem = String(idx);
      if (isFocusedItem) {
        cellEl.dataset.rsgItemFocused = "true";
      }
      if (!isPosterGrid && typeof props.itemComponentName === "string") {
        cellEl.dataset.rsgItemComponent = props.itemComponentName;
      }
      Object.assign(cellEl.style, {
        position: "relative",
        width: `${cellW}px`,
        height: `${totalRowH}px`,
        display: "flex",
        flexDirection: captionVert === "above" ? "column-reverse" : "column",
        boxSizing: "border-box",
      });

      const posterBox = doc.createElement("div");
      Object.assign(posterBox.style, {
        position: "relative",
        width: `${cellW}px`,
        height: `${cellH}px`,
        backgroundColor: "#1e293b",
        borderRadius: "6px",
        overflow: "hidden",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        outline:
          drawFocusFeedback && isFocusedItem
            ? `3px solid ${focusColor}`
            : drawFocusFeedback && isFootprint
              ? "2px solid rgba(148, 163, 184, 0.55)"
              : "none",
        outlineOffset: "2px",
      });

      const posterUrl = getPosterUrl(entry.item.props, pkgBaseUrl);
      if (posterUrl) {
        const img = doc.createElement("img");
        img.src = posterUrl;
        const mode = typeof props.posterDisplayMode === "string" ? props.posterDisplayMode : "noScale";
        const objectFit =
          mode === "scaleToFill"
            ? "fill"
            : mode === "scaleToZoom"
              ? "cover"
              : mode === "scaleToFit"
                ? "contain"
                : "none";
        Object.assign(img.style, {
          width: "100%",
          height: "100%",
          objectFit,
          display: "block",
        });
        posterBox.appendChild(img);
      } else {
        const fallbackTitle = doc.createElement("span");
        fallbackTitle.textContent =
          getStringProp(entry.item.props, "title", "shortDescriptionLine1") || `Item ${idx + 1}`;
        Object.assign(fallbackTitle.style, {
          fontSize: fhd ? "22px" : "15px",
          color: "#cbd5e1",
          padding: "8px",
          textAlign: "center",
          overflow: "hidden",
          textOverflow: "ellipsis",
        });
        posterBox.appendChild(fallbackTitle);
      }

      cellEl.appendChild(posterBox);

      if (isPosterGrid && (caption1Lines > 0 || caption2Lines > 0)) {
        const capBox = doc.createElement("div");
        capBox.dataset.rsgPosterCaption = "";
        Object.assign(capBox.style, {
          width: "100%",
          textAlign:
            captionHoriz === "left" ? "left" : captionHoriz === "right" ? "right" : "center",
          paddingTop: captionVert === "below" ? "4px" : "0px",
          boxSizing: "border-box",
        });
        if (captionVert === "top" || captionVert === "center" || captionVert === "bottom") {
          Object.assign(capBox.style, {
            position: "absolute",
            left: "0",
            right: "0",
            top: captionVert === "top" ? "4px" : captionVert === "center" ? "50%" : "auto",
            bottom: captionVert === "bottom" ? "4px" : "auto",
            transform: captionVert === "center" ? "translateY(-50%)" : "",
            backgroundColor: "rgba(15, 23, 42, 0.72)",
            padding: "4px 6px",
          });
        }

        if (caption1Lines > 0) {
          const c1 = doc.createElement("div");
          c1.textContent = getStringProp(entry.item.props, "shortDescriptionLine1", "title");
          applyTypography(
            c1,
            props.caption1Font,
            props.caption1Color,
            "#dddddd",
            fhd ? 22 : 15,
            pkgBaseUrl,
            defaultFontFamily
          );
          c1.style.overflow = "hidden";
          c1.style.textOverflow = "ellipsis";
          c1.style.whiteSpace = caption1Lines === 1 ? "nowrap" : "normal";
          capBox.appendChild(c1);
        }
        if (caption2Lines > 0) {
          const c2 = doc.createElement("div");
          c2.textContent = getStringProp(entry.item.props, "shortDescriptionLine2", "description");
          applyTypography(
            c2,
            props.caption2Font,
            props.caption2Color,
            "#94a3b8",
            fhd ? 18 : 13,
            pkgBaseUrl,
            defaultFontFamily
          );
          c2.style.overflow = "hidden";
          c2.style.textOverflow = "ellipsis";
          c2.style.whiteSpace = caption2Lines === 1 ? "nowrap" : "normal";
          capBox.appendChild(c2);
        }
        cellEl.appendChild(capBox);
      }

      wrapper.appendChild(cellEl);
    }

    node.layoutBounds = { x: 0, y: 0, width: totalW, height: totalH };
  };

  const renderRowList = (node: HostNode, state: ListGridState) => {
    const el = node.element!;
    const doc = el.ownerDocument;
    const props = node.props;
    const fhd = isFhd();
    const isZoom = node.tag === "zoomRowList";

    const rows = buildContentTree(extractContentNode(node));
    const rowCount = rows.length;

    while (state.rowFocusCols.length < rowCount) {
      state.rowFocusCols.push(0);
    }
    while (state.rowScrollCols.length < rowCount) {
      state.rowScrollCols.push(0);
    }

    // Handle jumpToRowItem / jumpToRow / animateToRow / jumpToItem
    const jumpRowItem = asTuple2(props.jumpToRowItem);
    const jumpRowItemKey = jumpRowItem ? `${jumpRowItem[0]}:${jumpRowItem[1]}` : undefined;
    if (jumpRowItem && jumpRowItemKey !== state.lastJumpToRowItemKey && rowCount > 0) {
      state.lastJumpToRowItemKey = jumpRowItemKey;
      const nextRow = Math.max(0, Math.min(rowCount - 1, Math.floor(jumpRowItem[0])));
      const itemLen = rows[nextRow]?.children.length ?? 0;
      const nextCol = itemLen > 0 ? Math.max(0, Math.min(itemLen - 1, Math.floor(jumpRowItem[1]))) : 0;
      const prevRow = state.focusedRow;
      state.focusedRow = nextRow;
      state.rowFocusCols[nextRow] = nextCol;
      state.rowScrollOffset = nextRow;
      if (isZoom) {
        if (prevRow !== nextRow) {
          dispatchFieldChange(node.ref, "rowUnfocused", prevRow);
          dispatchFieldChange(node.ref, "rowFocused", nextRow);
        }
      } else {
        if (prevRow !== nextRow) {
          dispatchFieldChange(node.ref, "itemUnfocused", prevRow);
        }
        dispatchFieldChange(node.ref, "itemFocused", nextRow);
        dispatchFieldChange(node.ref, "currFocusRow", nextRow);
        dispatchFieldChange(node.ref, "currFocusColumn", nextCol);
      }
      dispatchFieldChange(node.ref, "rowItemFocused", [nextRow, nextCol]);
    } else if (rowCount > 0) {
      const jumpRow = isZoom
        ? typeof props.jumpToRow === "number"
          ? Math.floor(props.jumpToRow)
          : undefined
        : typeof props.jumpToItem === "number"
          ? Math.floor(props.jumpToItem)
          : undefined;
      const animRow = isZoom
        ? typeof props.animateToRow === "number"
          ? Math.floor(props.animateToRow)
          : undefined
        : typeof props.animateToItem === "number"
          ? Math.floor(props.animateToItem)
          : undefined;

      let targetRow: number | undefined;
      if (jumpRow !== undefined && jumpRow !== state.lastJumpToRow) {
        state.lastJumpToRow = jumpRow;
        targetRow = jumpRow;
      } else if (animRow !== undefined && animRow !== state.lastAnimateToRow) {
        state.lastAnimateToRow = animRow;
        targetRow = animRow;
      }
      if (targetRow !== undefined) {
        const clamped = Math.max(0, Math.min(rowCount - 1, targetRow));
        const prevRow = state.focusedRow;
        state.focusedRow = clamped;
        state.rowScrollOffset = clamped;
        const col = state.rowFocusCols[clamped] ?? 0;
        if (isZoom) {
          if (prevRow !== clamped) {
            dispatchFieldChange(node.ref, "rowUnfocused", prevRow);
            dispatchFieldChange(node.ref, "rowFocused", clamped);
          }
        } else {
          if (prevRow !== clamped) {
            dispatchFieldChange(node.ref, "itemUnfocused", prevRow);
          }
          dispatchFieldChange(node.ref, "itemFocused", clamped);
        }
        dispatchFieldChange(node.ref, "rowItemFocused", [clamped, col]);
      }
    }

    if (rowCount > 0 && state.focusedRow >= rowCount) {
      state.focusedRow = rowCount - 1;
    }

    const vertStyle = isZoom
      ? props.wrap !== false
        ? "fixedfocuswrap"
        : "fixedfocus"
      : normalizeFocusStyle(props.vertFocusAnimationStyle, "fixedfocus");
    const rowFocusStyle = isZoom
      ? "fixedfocus"
      : normalizeFocusStyle(props.rowFocusAnimationStyle, "floatingfocus");

    const baseItemSize = asTuple2(props.itemSize) ?? [0, 0];
    const containerW = isZoom
      ? asNumber(props.rowWidth, 0) > 0
        ? asNumber(props.rowWidth, 0)
        : stageWidth
      : baseItemSize[0] > 0
        ? baseItemSize[0]
        : stageWidth;
    const numRows = isZoom
      ? Math.max(1, rowCount)
      : Math.max(1, Math.floor(asNumber(props.numRows, 1)));
    const rowSpacingY = isZoom
      ? asNumber(props.spacingAfterRow, 0)
      : (asTuple2(props.itemSpacing)?.[1] ?? 0);
    const drawFocusFeedback = props.drawFocusFeedback !== false;
    const focusColor = parseRsgColor(props.focusBitmapBlendColor as string | undefined) ?? "#38bdf8";

    let startRow = state.rowScrollOffset;
    if (vertStyle === "fixedfocus") {
      startRow = Math.max(0, Math.min(Math.max(0, rowCount - 1), state.focusedRow));
    } else if (vertStyle === "floatingfocus") {
      if (state.focusedRow < startRow) {
        startRow = state.focusedRow;
      } else if (state.focusedRow >= startRow + numRows) {
        startRow = state.focusedRow - numRows + 1;
      }
      startRow = Math.max(0, Math.min(Math.max(0, rowCount - numRows), startRow));
    } else {
      startRow = state.focusedRow;
    }
    state.rowScrollOffset = startRow;

    const visibleRows: number[] = [];
    if (rowCount > 0) {
      const limit = Math.min(numRows, rowCount);
      for (let i = 0; i < limit; i++) {
        if (vertStyle === "fixedfocuswrap" && rowCount >= numRows) {
          visibleRows.push((startRow + i) % rowCount);
        } else if (startRow + i < rowCount) {
          visibleRows.push(startRow + i);
        }
      }
    }

    el.dataset.rsgRowCount = String(rowCount);
    el.dataset.rsgFocusRow = String(state.focusedRow);
    el.dataset.rsgFocusCol = String(state.rowFocusCols[state.focusedRow] ?? 0);
    el.dataset.rsgRowFocusStyle = rowFocusStyle;
    el.dataset.rsgVertFocusStyle = vertStyle;

    const wrapper = getOrCreateWrapper(el, "rowlist-body");
    wrapper.textContent = "";
    Object.assign(wrapper.style, {
      display: "flex",
      flexDirection: "column",
      overflow: "hidden",
    });

    let totalH = 0;
    for (let vIdx = 0; vIdx < visibleRows.length; vIdx++) {
      const rIdx = visibleRows[vIdx];
      const rowData = rows[rIdx];
      const items = rowData.children;
      const isFocusedRow = rIdx === state.focusedRow;
      const focusedCol = Math.max(0, Math.min(Math.max(0, items.length - 1), state.rowFocusCols[rIdx] ?? 0));
      state.rowFocusCols[rIdx] = focusedCol;

      let rowH: number;
      let cellW: number;
      let cellH: number;
      let cellGapX: number;
      if (isZoom) {
        const unzoomedRowH = getArrayValue(props.rowHeight, rIdx, fhd ? 150 : 100);
        const zoomedRowH = getArrayValue(props.rowZoomHeight, rIdx, unzoomedRowH);
        rowH = isFocusedRow ? zoomedRowH : unzoomedRowH;
        const unzoomedItemH = getArrayValue(props.rowItemHeight, rIdx, Math.max(60, unzoomedRowH - 36));
        const zoomedItemH = getArrayValue(props.rowItemZoomHeight, rIdx, Math.max(80, zoomedRowH - 36));
        cellH = isFocusedRow ? zoomedItemH : unzoomedItemH;
        const aspect = getArrayValue(props.rowItemAspectRatio, rIdx, 16 / 9);
        cellW = Math.round(cellH * aspect);
        cellGapX = getArrayValue(props.spacingAfterRowItem, rIdx, fhd ? 20 : 14);
      } else {
        rowH =
          asNumber(Array.isArray(props.rowHeights) ? props.rowHeights[rIdx] : undefined, 0) ||
          (baseItemSize[1] > 0 ? baseItemSize[1] : fhd ? 200 : 140);
        const rItemSz = getArrayValue(props.rowItemSize, rIdx, [fhd ? 240 : 160, Math.max(60, rowH - 40)]);
        cellW = Array.isArray(rItemSz) && typeof rItemSz[0] === "number" ? rItemSz[0] : fhd ? 240 : 160;
        cellH = Array.isArray(rItemSz) && typeof rItemSz[1] === "number" ? rItemSz[1] : Math.max(60, rowH - 40);
        const rItemSp = getArrayValue(props.rowItemSpacing, rIdx, [fhd ? 20 : 14, 0]);
        cellGapX = Array.isArray(rItemSp) && typeof rItemSp[0] === "number" ? rItemSp[0] : fhd ? 20 : 14;
      }

      const showLabel = isZoom
        ? getArrayValue(props.showRowTitle, rIdx, true)
        : getArrayValue(props.showRowLabel, rIdx, false);
      const showCounter = getArrayValue(props.showRowCounter, rIdx, false);
      const indefinite = !isZoom && getArrayValue(props.indefiniteRowItemCount, rIdx, false);
      const focusXOff = !isZoom ? getArrayValue(props.focusXOffset, rIdx, 0) : 0;
      const gapAfter = vIdx < visibleRows.length - 1 ? rowSpacingY : 0;

      const rowEl = doc.createElement("div");
      rowEl.dataset.rsgRowIndex = String(rIdx);
      if (isFocusedRow) {
        rowEl.dataset.rsgRowFocused = "true";
      }
      if (isZoom) {
        rowEl.dataset.rsgRowZoomed = isFocusedRow ? "true" : "false";
      }
      Object.assign(rowEl.style, {
        position: "relative",
        width: `${containerW}px`,
        height: `${rowH}px`,
        marginBottom: gapAfter > 0 ? `${gapAfter}px` : "0px",
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
        flexShrink: "0",
        overflow: "hidden",
      });

      const headerH = showLabel || (showCounter && isFocusedRow) ? (fhd ? 36 : 24) : 0;
      if (headerH > 0) {
        const header = doc.createElement("div");
        Object.assign(header.style, {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: `${headerH}px`,
          paddingLeft: `${focusXOff}px`,
          paddingRight: `${asNumber(props.rowCounterRightOffset, 0)}px`,
          boxSizing: "border-box",
          flexShrink: "0",
        });

        const titleSpan = doc.createElement("span");
        titleSpan.dataset.rsgRowLabel = "";
        titleSpan.textContent = showLabel ? getStringProp(rowData.props, "title") : "";
        const labelColor = isZoom
          ? getArrayValue(props.rowTitleColor, rIdx, "#ffffffff")
          : props.rowLabelColor;
        applyTypography(
          titleSpan,
          isZoom ? props.rowTitleFont : props.rowLabelFont,
          labelColor,
          "#ffffff",
          fhd ? 26 : 18,
          pkgBaseUrl,
          defaultFontFamily
        );
        header.appendChild(titleSpan);

        const totalItemsWidth = items.length * cellW + Math.max(0, items.length - 1) * cellGapX;
        const showForShort = props.showRowCounterForShortRows !== false;
        if (showCounter && isFocusedRow && items.length > 0 && (showForShort || totalItemsWidth > containerW)) {
          const counterSpan = doc.createElement("span");
          counterSpan.dataset.rsgRowCounter = "";
          counterSpan.textContent = `${focusedCol + 1} of ${items.length}${indefinite ? "+" : ""}`;
          const counterColor = isZoom
            ? getArrayValue(props.rowCounterColor, rIdx, "#ffffffff")
            : props.rowLabelColor;
          applyTypography(
            counterSpan,
            isZoom ? props.rowCounterFont : props.rowLabelFont,
            counterColor,
            "#cbd5e1",
            fhd ? 22 : 16,
            pkgBaseUrl,
            defaultFontFamily
          );
          header.appendChild(counterSpan);
        }

        rowEl.appendChild(header);
      }

      const track = doc.createElement("div");
      Object.assign(track.style, {
        display: "flex",
        alignItems: "flex-start",
        gap: `${cellGapX}px`,
        paddingLeft: `${focusXOff}px`,
        paddingTop: "4px",
        boxSizing: "border-box",
        overflow: "hidden",
      });

      const stepW = Math.max(1, cellW + cellGapX);
      const visibleCols = Math.max(1, Math.ceil((containerW - focusXOff) / stepW) + 1);
      let startCol = state.rowScrollCols[rIdx] ?? 0;
      if (rowFocusStyle === "fixedfocus" || rowFocusStyle === "fixedfocuswrap") {
        startCol = focusedCol;
      } else {
        const fitCols = Math.max(1, Math.floor((containerW - focusXOff + cellGapX) / stepW));
        if (focusedCol < startCol) {
          startCol = focusedCol;
        } else if (focusedCol >= startCol + fitCols) {
          startCol = focusedCol - fitCols + 1;
        }
        startCol = Math.max(0, Math.min(Math.max(0, items.length - fitCols), startCol));
      }
      state.rowScrollCols[rIdx] = startCol;

      const wrapHoriz = rowFocusStyle === "fixedfocuswrap" && items.length > 1;
      const colCountToDraw = Math.min(items.length, visibleCols);
      for (let cSlot = 0; cSlot < colCountToDraw; cSlot++) {
        const cIdx = wrapHoriz ? (startCol + cSlot) % items.length : startCol + cSlot;
        if (cIdx >= items.length) {
          break;
        }
        const item = items[cIdx];
        const isItemFocused = isFocusedRow && cIdx === focusedCol && node.focused;
        const isItemFootprint = isFocusedRow && cIdx === focusedCol && !node.focused;

        const card = doc.createElement("div");
        card.dataset.rsgRowItem = `${rIdx},${cIdx}`;
        if (isItemFocused) {
          card.dataset.rsgItemFocused = "true";
        }
        if (typeof props.itemComponentName === "string") {
          card.dataset.rsgItemComponent = props.itemComponentName;
        }
        Object.assign(card.style, {
          position: "relative",
          width: `${cellW}px`,
          height: `${cellH}px`,
          borderRadius: "6px",
          backgroundColor: "#1e293b",
          overflow: "hidden",
          flexShrink: "0",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          boxSizing: "border-box",
          outline:
            drawFocusFeedback && isItemFocused
              ? `3px solid ${focusColor}`
              : drawFocusFeedback && isItemFootprint
                ? "2px solid rgba(148, 163, 184, 0.55)"
                : "none",
          outlineOffset: "-3px",
        });

        const posterUrl = getPosterUrl(item.props, pkgBaseUrl);
        if (posterUrl) {
          const img = doc.createElement("img");
          img.src = posterUrl;
          Object.assign(img.style, {
            width: "100%",
            height: "100%",
            objectFit: "cover",
            display: "block",
          });
          card.appendChild(img);
        } else {
          const textEl = doc.createElement("span");
          textEl.textContent =
            getStringProp(item.props, "title", "shortDescriptionLine1") || `R${rIdx}C${cIdx}`;
          Object.assign(textEl.style, {
            color: isItemFocused ? "#ffffff" : "#cbd5e1",
            fontSize: fhd ? "22px" : "15px",
            fontWeight: isItemFocused ? "700" : "500",
            padding: "8px",
            textAlign: "center",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            maxWidth: "100%",
          });
          card.appendChild(textEl);
        }

        track.appendChild(card);
      }

      rowEl.appendChild(track);
      wrapper.appendChild(rowEl);
      totalH += rowH + gapAfter;
    }

    el.style.width = `${containerW}px`;
    el.style.height = `${Math.max(totalH, fhd ? 160 : 110)}px`;
    node.layoutBounds = { x: 0, y: 0, width: containerW, height: Math.max(totalH, fhd ? 160 : 110) };
  };

  const renderTimeGrid = (node: HostNode, state: ListGridState) => {
    const el = node.element!;
    const doc = el.ownerDocument;
    const props = node.props;
    const fhd = isFhd();

    const channels = buildContentTree(extractContentNode(node));
    const channelCount = channels.length;
    while (state.rowFocusCols.length < channelCount) {
      state.rowFocusCols.push(0);
    }

    const duration = Math.max(60, asNumber(props.duration, 9000));
    const contentStart = asNumber(props.contentStartTime, 0);
    const leftEdgeTime = asNumber(props.leftEdgeTargetTime, contentStart);
    const numRows = Math.max(1, Math.floor(asNumber(props.numRows, 6)));
    const channelInfoWidth = asNumber(props.channelInfoWidth, fhd ? 284 : 189);
    const infoGridGap = asNumber(props.infoGridGap, 0);
    const channelAlign = props.channelInfoAlignment === "right" ? "right" : "left";
    const nowNextMode = props.nowNextMode === true;
    const timeBarH = asNumber(props.timeBarHeight, 0) > 0 ? asNumber(props.timeBarHeight, 50) : fhd ? 50 : 36;
    const itemSize = asTuple2(props.itemSize) ?? [fhd ? 1400 : 960, fhd ? 84 : 56];
    const rowH = itemSize[1] > 0 ? itemSize[1] : fhd ? 84 : 56;
    const gridW = itemSize[0] > 0 ? itemSize[0] : stageWidth - channelInfoWidth - infoGridGap - 80;
    const totalW = channelInfoWidth + infoGridGap + gridW;

    // Handle jump props
    if (channelCount > 0) {
      const jumpCh = typeof props.jumpToChannel === "number" ? Math.floor(props.jumpToChannel) : undefined;
      const animCh = typeof props.animateToChannel === "number" ? Math.floor(props.animateToChannel) : undefined;
      let targetCh: number | undefined;
      if (jumpCh !== undefined && jumpCh !== state.lastJumpToChannel) {
        state.lastJumpToChannel = jumpCh;
        targetCh = jumpCh;
      } else if (animCh !== undefined && animCh !== state.lastAnimateToChannel) {
        state.lastAnimateToChannel = animCh;
        targetCh = animCh;
      }
      if (targetCh !== undefined) {
        const clamped = Math.max(0, Math.min(channelCount - 1, targetCh));
        const prev = state.focusedRow;
        state.focusedRow = clamped;
        state.focusInChannelInfo = false;
        const pIdx = Math.min(state.rowFocusCols[clamped] ?? 0, Math.max(0, channels[clamped].children.length - 1));
        state.rowFocusCols[clamped] = pIdx;
        if (prev !== clamped) {
          dispatchFieldChange(node.ref, "channelUnfocused", prev);
          dispatchFieldChange(node.ref, "channelFocused", clamped);
        }
        dispatchFieldChange(node.ref, "programFocused", pIdx);
        dispatchFieldChange(node.ref, "programFocusedDetails", {
          focusChannelIndex: clamped,
          focusIndex: pIdx,
        });
      }

      const jumpProg = typeof props.jumpToProgram === "number" ? Math.floor(props.jumpToProgram) : undefined;
      if (jumpProg !== undefined && jumpProg !== state.lastJumpToProgram) {
        state.lastJumpToProgram = jumpProg;
        const ch = channels[state.focusedRow];
        if (ch && ch.children.length > 0) {
          const prevP = state.rowFocusCols[state.focusedRow] ?? 0;
          const nextP = Math.max(0, Math.min(ch.children.length - 1, jumpProg));
          state.rowFocusCols[state.focusedRow] = nextP;
          state.focusInChannelInfo = false;
          if (prevP !== nextP) {
            dispatchFieldChange(node.ref, "programUnfocused", prevP);
          }
          dispatchFieldChange(node.ref, "programFocused", nextP);
          dispatchFieldChange(node.ref, "programFocusedDetails", {
            focusChannelIndex: state.focusedRow,
            focusIndex: nextP,
          });
        }
      }

      const jumpInfo =
        typeof props.jumpToChannelInfo === "number" ? Math.floor(props.jumpToChannelInfo) : undefined;
      if (props.channelInfoFocusable === true && jumpInfo !== undefined && jumpInfo !== state.lastJumpToChannelInfo) {
        state.lastJumpToChannelInfo = jumpInfo;
        const clamped = Math.max(0, Math.min(channelCount - 1, jumpInfo));
        state.focusedRow = clamped;
        state.focusInChannelInfo = true;
        dispatchFieldChange(node.ref, "channelInfoFocused", clamped);
      }
    }

    const visibleRows = Math.min(numRows, Math.max(1, channelCount));
    let startRow = state.rowScrollOffset;
    if (state.focusedRow < startRow) {
      startRow = state.focusedRow;
    } else if (state.focusedRow >= startRow + numRows) {
      startRow = state.focusedRow - numRows + 1;
    }
    startRow = Math.max(0, Math.min(Math.max(0, channelCount - numRows), startRow));
    state.rowScrollOffset = startRow;

    const totalH = timeBarH + visibleRows * rowH;
    el.style.width = `${totalW}px`;
    el.style.height = `${totalH}px`;
    el.dataset.rsgChannelCount = String(channelCount);
    el.dataset.rsgFocusChannel = String(state.focusedRow);
    el.dataset.rsgFocusProgram = String(state.rowFocusCols[state.focusedRow] ?? 0);

    const wrapper = getOrCreateWrapper(el, "timegrid-body");
    wrapper.textContent = "";
    Object.assign(wrapper.style, {
      display: "flex",
      flexDirection: "column",
      backgroundColor: "#0f172a",
      overflow: "hidden",
    });

    // Time bar
    const timeBar = doc.createElement("div");
    timeBar.dataset.rsgTimeBar = "true";
    Object.assign(timeBar.style, {
      display: "flex",
      flexDirection: channelAlign === "right" ? "row-reverse" : "row",
      height: `${timeBarH}px`,
      backgroundColor: parseRsgColor(props.timeBarBackgroundColor as string | undefined) ?? "#1e293b",
      borderBottom: "1px solid rgba(148, 163, 184, 0.25)",
      boxSizing: "border-box",
    });

    const headerCorner = doc.createElement("div");
    headerCorner.textContent = typeof props.channelInfoColumnLabel === "string" ? props.channelInfoColumnLabel : "Channels";
    Object.assign(headerCorner.style, {
      width: `${channelInfoWidth}px`,
      padding: "0 12px",
      display: "flex",
      alignItems: "center",
      color: parseRsgColor(props.timeLabelColor as string | undefined) ?? "#ffffff99",
      fontSize: fhd ? "20px" : "14px",
      flexShrink: "0",
      boxSizing: "border-box",
    });
    timeBar.appendChild(headerCorner);

    if (infoGridGap > 0) {
      const gapSpacer = doc.createElement("div");
      gapSpacer.style.width = `${infoGridGap}px`;
      timeBar.appendChild(gapSpacer);
    }

    const slotsEl = doc.createElement("div");
    Object.assign(slotsEl.style, {
      flex: "1",
      display: "flex",
      alignItems: "center",
      overflow: "hidden",
    });
    const slotCount = nowNextMode ? 2 : Math.max(2, Math.min(8, Math.round(duration / 1800)));
    for (let s = 0; s < slotCount; s++) {
      const tick = doc.createElement("div");
      tick.style.flex = "1";
      tick.style.paddingLeft = `${asNumber(props.timeLabelOffset, 14)}px`;
      tick.textContent = nowNextMode
        ? s === 0
          ? "Now"
          : "Next"
        : formatClockSlot(leftEdgeTime + s * (duration / slotCount), props.nowNextHideAmPm === true);
      applyTypography(
        tick,
        props.timeLabelFont,
        props.timeLabelColor,
        "#ffffff99",
        fhd ? 20 : 14,
        pkgBaseUrl,
        defaultFontFamily
      );
      slotsEl.appendChild(tick);
    }
    timeBar.appendChild(slotsEl);
    wrapper.appendChild(timeBar);

    const showLoading =
      (props.automaticLoadingDataFeedback !== false && channelCount === 0) ||
      (props.automaticLoadingDataFeedback === false && props.showLoadingDataFeedback === true);

    if (showLoading) {
      const loadingEl = doc.createElement("div");
      loadingEl.dataset.rsgTimeGridLoading = "true";
      loadingEl.textContent =
        typeof props.loadingDataText === "string" && props.loadingDataText
          ? props.loadingDataText
          : "Loading Data...";
      Object.assign(loadingEl.style, {
        flex: "1",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#cbd5e1",
        fontSize: fhd ? "24px" : "16px",
      });
      wrapper.appendChild(loadingEl);
      node.layoutBounds = { x: 0, y: 0, width: totalW, height: totalH };
      return;
    }

    const focusBg = parseRsgColor(props.focusBitmapBlendColor as string | undefined) ?? "#e2e8f0";
    for (let r = startRow; r < Math.min(channelCount, startRow + numRows); r++) {
      const ch = channels[r];
      const programs = ch.children;
      const isRowFocused = r === state.focusedRow;
      const focusedProg = Math.max(0, Math.min(Math.max(0, programs.length - 1), state.rowFocusCols[r] ?? 0));

      const rowEl = doc.createElement("div");
      rowEl.dataset.rsgChannelIndex = String(r);
      Object.assign(rowEl.style, {
        display: "flex",
        flexDirection: channelAlign === "right" ? "row-reverse" : "row",
        height: `${rowH}px`,
        borderBottom: "1px solid rgba(148, 163, 184, 0.16)",
        boxSizing: "border-box",
      });

      const infoCell = doc.createElement("div");
      infoCell.dataset.rsgChannelInfo = String(r);
      const isInfoFocused = node.focused && isRowFocused && state.focusInChannelInfo;
      Object.assign(infoCell.style, {
        width: `${channelInfoWidth}px`,
        height: "100%",
        padding: "0 14px",
        display: "flex",
        alignItems: "center",
        backgroundColor: isInfoFocused ? focusBg : "#1e293b",
        flexShrink: "0",
        boxSizing: "border-box",
      });
      infoCell.textContent = getStringProp(ch.props, "title") || `Channel ${r + 1}`;
      applyTypography(
        infoCell,
        props.channelInfoFont,
        isInfoFocused ? "#262626ff" : props.channelInfoTextColor,
        isInfoFocused ? "#262626" : "#f8fafc",
        fhd ? 22 : 15,
        pkgBaseUrl,
        defaultFontFamily
      );
      rowEl.appendChild(infoCell);

      if (infoGridGap > 0) {
        const spacer = doc.createElement("div");
        spacer.style.width = `${infoGridGap}px`;
        rowEl.appendChild(spacer);
      }

      const progRow = doc.createElement("div");
      Object.assign(progRow.style, {
        position: "relative",
        width: `${gridW}px`,
        height: "100%",
        display: "flex",
        overflow: "hidden",
      });

      if (programs.length === 0) {
        const emptyCell = doc.createElement("div");
        emptyCell.textContent =
          typeof props.channelNoDataText === "string" && props.channelNoDataText
            ? props.channelNoDataText
            : "No Data Available";
        Object.assign(emptyCell.style, {
          flex: "1",
          display: "flex",
          alignItems: "center",
          padding: `0 ${asNumber(props.programHorizMargin, 14)}px`,
          color: "#94a3b8",
          fontSize: fhd ? "20px" : "14px",
        });
        progRow.appendChild(emptyCell);
      } else {
        const displayPrograms = nowNextMode ? programs.slice(0, 2) : programs;
        for (let p = 0; p < displayPrograms.length; p++) {
          const prog = displayPrograms[p];
          const playDur = asNumber(prog.props.playDuration, 0);
          const cellWidthPx = nowNextMode
            ? Math.floor(gridW / 2)
            : playDur > 0
              ? Math.max(80, Math.round((playDur / duration) * gridW))
              : Math.floor(gridW / Math.max(1, displayPrograms.length));
          const isProgFocused = node.focused && isRowFocused && !state.focusInChannelInfo && p === focusedProg;

          const cell = doc.createElement("div");
          cell.dataset.rsgProgramItem = `${r},${p}`;
          if (isProgFocused) {
            cell.dataset.rsgItemFocused = "true";
          }
          Object.assign(cell.style, {
            width: `${cellWidthPx}px`,
            height: "100%",
            padding: `0 ${asNumber(props.programHorizMargin, 14)}px`,
            display: "flex",
            alignItems: "center",
            backgroundColor: isProgFocused ? focusBg : "#172554",
            borderRight: "1px solid rgba(148, 163, 184, 0.25)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            flexShrink: "0",
            boxSizing: "border-box",
          });
          cell.textContent = getStringProp(prog.props, "title") || `Program ${p + 1}`;
          applyTypography(
            cell,
            props.programTitleFont,
            isProgFocused ? props.programTitleFocusedColor : props.programTitleColor,
            isProgFocused ? "#0f172a" : "#f8fafc",
            fhd ? 22 : 15,
            pkgBaseUrl,
            defaultFontFamily
          );
          progRow.appendChild(cell);
        }
      }

      rowEl.appendChild(progRow);
      wrapper.appendChild(rowEl);
    }

    node.layoutBounds = { x: 0, y: 0, width: totalW, height: totalH };
  };

  const resolveActiveTargetSet = (
    node: HostNode,
    state: ListGridState
  ): { rects: Array<[number, number, number, number]>; focusIndex: number; color: string } => {
    const defaultFocusIdx = Math.max(0, Math.floor(asNumber(node.props.defaultTargetSetFocusIndex, 0)));
    if (node.tag === "targetList") {
      const focusedSets = Array.isArray(node.props.focusedTargetSet)
        ? node.props.focusedTargetSet
        : [];
      if (node.focused && focusedSets.length > 0) {
        const clamped = Math.max(0, Math.min(focusedSets.length - 1, state.floatingTargetSetIndex));
        state.floatingTargetSetIndex = clamped;
        return extractTargetSetInfo(focusedSets[clamped], defaultFocusIdx);
      }
      if (!node.focused && node.props.unfocusedTargetSet) {
        return extractTargetSetInfo(node.props.unfocusedTargetSet, defaultFocusIdx);
      }
      if (focusedSets.length > 0) {
        return extractTargetSetInfo(focusedSets[0], defaultFocusIdx);
      }
    }

    if (node.props.animateToTargetSet && node.props.animateToTargetSet !== state.lastAnimateToTargetSet) {
      state.lastAnimateToTargetSet = node.props.animateToTargetSet;
      dispatchFieldChange(node.ref, "currTargetSet", node.props.animateToTargetSet);
    }

    const activeSet = node.props.animateToTargetSet ?? node.props.targetSet;
    return extractTargetSetInfo(activeSet, defaultFocusIdx);
  };

  const renderTargetGroup = (node: HostNode, state: ListGridState) => {
    const el = node.element!;
    const doc = el.ownerDocument;
    const props = node.props;
    const fhd = isFhd();

    const entries = flattenListItems(buildContentTree(extractContentNode(node)));
    const count = entries.length;
    applyJumpPropsForFlatList(node, state, count, 1);

    if (count > 0 && state.focusedIndex >= count) {
      state.focusedIndex = count - 1;
    }
    const activeIndex = state.focusedIndex >= 0 ? state.focusedIndex : 0;
    const targetInfo = resolveActiveTargetSet(node, state);
    const { rects, focusIndex, color } = targetInfo;
    const wrap = props.wrap === true;
    const showTargetRects = props.showTargetRects === true;

    let maxX = 0;
    let maxY = 0;
    for (const [rx, ry, rw, rh] of rects) {
      maxX = Math.max(maxX, rx + rw);
      maxY = Math.max(maxY, ry + rh);
    }

    el.style.width = `${Math.max(maxX, 0)}px`;
    el.style.height = `${Math.max(maxY, 0)}px`;
    el.dataset.rsgItemCount = String(count);
    el.dataset.rsgFocusIndex = String(state.focusedIndex);
    el.dataset.rsgTargetFocusSlot = String(focusIndex);

    const wrapper = getOrCreateWrapper(el, "targetgroup-body");
    wrapper.textContent = "";
    Object.assign(wrapper.style, {
      position: "relative",
      width: "100%",
      height: "100%",
    });

    for (let slot = 0; slot < rects.length; slot++) {
      const [rx, ry, rw, rh] = rects[slot];

      if (showTargetRects) {
        const debugRect = doc.createElement("div");
        debugRect.dataset.rsgTargetRect = String(slot);
        Object.assign(debugRect.style, {
          position: "absolute",
          left: `${rx}px`,
          top: `${ry}px`,
          width: `${rw}px`,
          height: `${rh}px`,
          border: `2px dashed ${color}`,
          boxSizing: "border-box",
          pointerEvents: "none",
        });
        wrapper.appendChild(debugRect);
      }

      if (count === 0) {
        continue;
      }

      const rawItemIdx = activeIndex + (slot - focusIndex);
      let itemIdx: number;
      if (wrap) {
        itemIdx = ((rawItemIdx % count) + count) % count;
      } else if (rawItemIdx < 0 || rawItemIdx >= count) {
        continue;
      } else {
        itemIdx = rawItemIdx;
      }

      const entry = entries[itemIdx];
      const isFocusedSlot = slot === focusIndex && node.focused;
      const itemEl = doc.createElement("div");
      itemEl.dataset.rsgTargetItem = String(itemIdx);
      itemEl.dataset.rsgTargetSlot = String(slot);
      if (isFocusedSlot) {
        itemEl.dataset.rsgItemFocused = "true";
      }
      if (typeof props.itemComponentName === "string") {
        itemEl.dataset.rsgItemComponent = props.itemComponentName;
      }
      Object.assign(itemEl.style, {
        position: "absolute",
        left: `${rx}px`,
        top: `${ry}px`,
        width: `${rw}px`,
        height: `${rh}px`,
        borderRadius: "8px",
        backgroundColor: isFocusedSlot ? "#334155" : "#1e293b",
        border: isFocusedSlot ? "3px solid #38bdf8" : "1px solid rgba(148, 163, 184, 0.28)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        boxSizing: "border-box",
      });

      const posterUrl = getPosterUrl(entry.item.props, pkgBaseUrl);
      if (posterUrl) {
        const img = doc.createElement("img");
        img.src = posterUrl;
        Object.assign(img.style, { width: "100%", height: "100%", objectFit: "cover" });
        itemEl.appendChild(img);
      } else {
        const text = doc.createElement("span");
        text.textContent =
          getStringProp(entry.item.props, "title", "shortDescriptionLine1") || `Item ${itemIdx + 1}`;
        Object.assign(text.style, {
          color: "#f8fafc",
          fontSize: fhd ? "24px" : "16px",
          fontWeight: isFocusedSlot ? "700" : "500",
          padding: "8px",
          textAlign: "center",
        });
        itemEl.appendChild(text);
      }

      wrapper.appendChild(itemEl);
    }

    node.layoutBounds = { x: 0, y: 0, width: maxX, height: maxY };
  };

  const syncNode = (node: HostNode) => {
    if (!node.element || !isListOrGridTag(node.tag)) {
      return;
    }
    const state = getState(node);
    switch (node.tag) {
      case "labelList":
      case "checkList":
      case "radioButtonList":
      case "markupList":
        renderVerticalList(node, state);
        break;
      case "markupGrid":
      case "posterGrid":
        render2DGrid(node, state);
        break;
      case "rowList":
      case "zoomRowList":
        renderRowList(node, state);
        break;
      case "timeGrid":
        renderTimeGrid(node, state);
        break;
      case "targetGroup":
      case "targetList":
        renderTargetGroup(node, state);
        break;
      default:
        break;
    }
  };

  const handleFocusChange = (node: HostNode, focused: boolean) => {
    if (!isListOrGridTag(node.tag)) {
      return;
    }
    const state = getState(node);

    if (focused) {
      if (node.tag === "rowList" || node.tag === "zoomRowList") {
        const rows = buildContentTree(extractContentNode(node));
        if (rows.length > 0) {
          const r = Math.max(0, Math.min(rows.length - 1, state.focusedRow));
          const c = Math.max(0, Math.min(Math.max(0, rows[r].children.length - 1), state.rowFocusCols[r] ?? 0));
          state.focusedRow = r;
          state.rowFocusCols[r] = c;
          if (node.tag === "zoomRowList") {
            dispatchFieldChange(node.ref, "rowFocused", r);
          } else {
            dispatchFieldChange(node.ref, "itemFocused", r);
          }
          dispatchFieldChange(node.ref, "rowItemFocused", [r, c]);
        }
      } else if (node.tag === "timeGrid") {
        const channels = buildContentTree(extractContentNode(node));
        if (channels.length > 0) {
          const r = Math.max(0, Math.min(channels.length - 1, state.focusedRow));
          const c = Math.max(
            0,
            Math.min(Math.max(0, channels[r].children.length - 1), state.rowFocusCols[r] ?? 0)
          );
          state.focusedRow = r;
          state.rowFocusCols[r] = c;
          dispatchFieldChange(node.ref, "channelFocused", r);
          dispatchFieldChange(node.ref, "programFocused", c);
          dispatchFieldChange(node.ref, "programFocusedDetails", {
            focusChannelIndex: r,
            focusIndex: c,
          });
        }
      } else {
        const entries = flattenListItems(buildContentTree(extractContentNode(node)));
        if (entries.length > 0) {
          if (state.focusedIndex < 0) {
            state.focusedIndex = 0;
          }
          const clamped = Math.min(state.focusedIndex, entries.length - 1);
          state.focusedIndex = clamped;
          const numCols =
            node.tag === "markupGrid" || node.tag === "posterGrid"
              ? Math.max(1, Math.floor(asNumber(node.props.numColumns, 1)))
              : 1;
          emitListFocus(node, -1, clamped, clamped % numCols);
        }
      }
    }

    syncNode(node);
    markNodeDirty(node);
  };

  const handleVerticalListKey = (node: HostNode, state: ListGridState, key: RemoteKeyName): boolean => {
    const entries = flattenListItems(buildContentTree(extractContentNode(node)));
    const count = entries.length;
    if (count === 0) {
      return false;
    }
    syncCheckedProps(node, state, count);
    if (state.focusedIndex < 0) {
      state.focusedIndex = 0;
    }

    const vertStyle = normalizeFocusStyle(node.props.vertFocusAnimationStyle, "fixedfocuswrap");
    const numRows = Math.max(1, Math.floor(asNumber(node.props.numRows, 12)));
    const canWrap = vertStyle === "fixedfocuswrap" && count >= numRows && count > 1;

    if (key === "up" || key === "down") {
      const delta = key === "down" ? 1 : -1;
      let nextIdx = state.focusedIndex + delta;
      if (nextIdx < 0 || nextIdx >= count) {
        if (!canWrap) {
          return false;
        }
        nextIdx = ((nextIdx % count) + count) % count;
      }
      const prevIdx = state.focusedIndex;
      state.focusedIndex = nextIdx;
      emitListFocus(node, prevIdx, nextIdx, 0);
      syncNode(node);
      return true;
    }

    if (key === "OK") {
      const idx = state.focusedIndex;
      if (node.tag === "checkList" && node.props.checkOnSelect !== false) {
        const nextChecked = [...state.checkedState];
        while (nextChecked.length < count) {
          nextChecked.push(false);
        }
        nextChecked[idx] = !nextChecked[idx];
        state.checkedState = nextChecked;
        // Hardware-verified on Roku OS 16.0.4: CheckList emits checkedState before itemSelected.
        dispatchFieldChange(node.ref, "checkedState", [...nextChecked]);
      } else if (node.tag === "radioButtonList" && node.props.checkOnSelect !== false) {
        if (state.checkedItem !== idx) {
          state.checkedItem = idx;
          dispatchFieldChange(node.ref, "checkedItem", idx);
        }
      }
      dispatchFieldChange(node.ref, "itemSelected", idx);
      onListEvent?.(node, "itemSelected", idx);
      syncNode(node);
      return true;
    }

    return false;
  };

  const handle2DGridKey = (node: HostNode, state: ListGridState, key: RemoteKeyName): boolean => {
    const entries = flattenListItems(buildContentTree(extractContentNode(node)));
    const count = entries.length;
    if (count === 0) {
      return false;
    }
    if (state.focusedIndex < 0) {
      state.focusedIndex = 0;
    }

    const numCols = Math.max(1, Math.floor(asNumber(node.props.numColumns, 1)));
    const numRows = Math.max(1, Math.floor(asNumber(node.props.numRows, 1)));
    const totalRows = Math.ceil(count / numCols);
    const vertStyle = normalizeFocusStyle(node.props.vertFocusAnimationStyle, "fixedfocuswrap");
    const horizStyle = normalizeFocusStyle(node.props.horizFocusAnimationStyle, "floatingfocus");

    const curRow = Math.floor(state.focusedIndex / numCols);
    const curCol = state.focusedIndex % numCols;

    if (key === "left" || key === "right") {
      const rowStart = curRow * numCols;
      const rowLen = Math.min(numCols, count - rowStart);
      let nextCol = curCol + (key === "right" ? 1 : -1);
      if (nextCol < 0 || nextCol >= rowLen) {
        if (horizStyle === "fixedfocuswrap" && rowLen === numCols && rowLen > 1) {
          nextCol = ((nextCol % rowLen) + rowLen) % rowLen;
        } else {
          return false;
        }
      }
      const nextIdx = rowStart + nextCol;
      const prevIdx = state.focusedIndex;
      state.focusedIndex = nextIdx;
      emitListFocus(node, prevIdx, nextIdx, nextCol);
      syncNode(node);
      return true;
    }

    if (key === "up" || key === "down") {
      let nextRow = curRow + (key === "down" ? 1 : -1);
      if (nextRow < 0 || nextRow >= totalRows) {
        if (vertStyle === "fixedfocuswrap" && totalRows >= numRows && totalRows > 1) {
          nextRow = ((nextRow % totalRows) + totalRows) % totalRows;
        } else {
          return false;
        }
      }
      const rowStart = nextRow * numCols;
      const rowLen = Math.min(numCols, count - rowStart);
      const nextCol = Math.min(curCol, rowLen - 1);
      const nextIdx = rowStart + nextCol;
      const prevIdx = state.focusedIndex;
      state.focusedIndex = nextIdx;
      emitListFocus(node, prevIdx, nextIdx, nextCol);
      syncNode(node);
      return true;
    }

    if (key === "OK") {
      dispatchFieldChange(node.ref, "itemSelected", state.focusedIndex);
      onListEvent?.(node, "itemSelected", state.focusedIndex);
      syncNode(node);
      return true;
    }

    return false;
  };

  const handleRowListKey = (node: HostNode, state: ListGridState, key: RemoteKeyName): boolean => {
    const rows = buildContentTree(extractContentNode(node));
    const rowCount = rows.length;
    if (rowCount === 0) {
      return false;
    }
    const isZoom = node.tag === "zoomRowList";
    const numRows = isZoom ? rowCount : Math.max(1, Math.floor(asNumber(node.props.numRows, 1)));
    const vertStyle = isZoom
      ? node.props.wrap !== false
        ? "fixedfocuswrap"
        : "fixedfocus"
      : normalizeFocusStyle(node.props.vertFocusAnimationStyle, "fixedfocus");
    const rowFocusStyle = isZoom
      ? "fixedfocus"
      : normalizeFocusStyle(node.props.rowFocusAnimationStyle, "floatingfocus");

    while (state.rowFocusCols.length < rowCount) {
      state.rowFocusCols.push(0);
    }

    if (key === "up" || key === "down") {
      const canWrap = vertStyle === "fixedfocuswrap" && rowCount > 1 && (isZoom || rowCount >= numRows);
      let nextRow = state.focusedRow + (key === "down" ? 1 : -1);
      if (nextRow < 0 || nextRow >= rowCount) {
        if (!canWrap) {
          return false;
        }
        nextRow = ((nextRow % rowCount) + rowCount) % rowCount;
      }
      const prevRow = state.focusedRow;
      state.focusedRow = nextRow;
      const itemsLen = rows[nextRow].children.length;
      const col = itemsLen > 0 ? Math.min(state.rowFocusCols[nextRow] ?? 0, itemsLen - 1) : 0;
      state.rowFocusCols[nextRow] = col;

      if (isZoom) {
        dispatchFieldChange(node.ref, "rowUnfocused", prevRow);
        dispatchFieldChange(node.ref, "rowFocused", nextRow);
      } else {
        dispatchFieldChange(node.ref, "itemUnfocused", prevRow);
        dispatchFieldChange(node.ref, "itemFocused", nextRow);
        dispatchFieldChange(node.ref, "currFocusRow", nextRow);
        dispatchFieldChange(node.ref, "currFocusColumn", col);
      }
      dispatchFieldChange(node.ref, "rowItemFocused", [nextRow, col]);
      syncNode(node);
      return true;
    }

    if (key === "left" || key === "right") {
      const r = state.focusedRow;
      const itemsLen = rows[r]?.children.length ?? 0;
      if (itemsLen === 0) {
        return false;
      }
      const curCol = state.rowFocusCols[r] ?? 0;
      let nextCol = curCol + (key === "right" ? 1 : -1);
      if (nextCol < 0 || nextCol >= itemsLen) {
        if (rowFocusStyle === "fixedfocuswrap" && itemsLen > 1) {
          nextCol = ((nextCol % itemsLen) + itemsLen) % itemsLen;
        } else {
          return false;
        }
      }
      state.rowFocusCols[r] = nextCol;
      if (!isZoom) {
        dispatchFieldChange(node.ref, "currFocusColumn", nextCol);
      }
      dispatchFieldChange(node.ref, "rowItemFocused", [r, nextCol]);
      syncNode(node);
      return true;
    }

    if (key === "OK") {
      const r = state.focusedRow;
      const c = state.rowFocusCols[r] ?? 0;
      if (isZoom) {
        dispatchFieldChange(node.ref, "rowSelected", r);
      } else {
        dispatchFieldChange(node.ref, "itemSelected", r);
      }
      dispatchFieldChange(node.ref, "rowItemSelected", [r, c]);
      syncNode(node);
      return true;
    }

    return false;
  };

  const handleTimeGridKey = (node: HostNode, state: ListGridState, key: RemoteKeyName): boolean => {
    const channels = buildContentTree(extractContentNode(node));
    const channelCount = channels.length;
    if (channelCount === 0) {
      return false;
    }
    while (state.rowFocusCols.length < channelCount) {
      state.rowFocusCols.push(0);
    }

    const infoFocusable = node.props.channelInfoFocusable === true;
    const alignRight = node.props.channelInfoAlignment === "right";

    if (key === "up" || key === "down") {
      const nextRow = state.focusedRow + (key === "down" ? 1 : -1);
      if (nextRow < 0 || nextRow >= channelCount) {
        return false;
      }
      const prevRow = state.focusedRow;
      state.focusedRow = nextRow;
      const progCount = channels[nextRow].children.length;
      const nextProg = progCount > 0 ? Math.min(state.rowFocusCols[nextRow] ?? 0, progCount - 1) : 0;
      state.rowFocusCols[nextRow] = nextProg;

      if (state.focusInChannelInfo) {
        dispatchFieldChange(node.ref, "channelInfoUnfocused", prevRow);
        dispatchFieldChange(node.ref, "channelInfoFocused", nextRow);
      } else {
        dispatchFieldChange(node.ref, "channelUnfocused", prevRow);
        dispatchFieldChange(node.ref, "channelFocused", nextRow);
        dispatchFieldChange(node.ref, "programFocused", nextProg);
        dispatchFieldChange(node.ref, "programFocusedDetails", {
          focusChannelIndex: nextRow,
          focusIndex: nextProg,
        });
      }
      syncNode(node);
      return true;
    }

    if (key === "left" || key === "right") {
      const r = state.focusedRow;
      const progCount = channels[r]?.children.length ?? 0;
      const curProg = state.rowFocusCols[r] ?? 0;

      if (state.focusInChannelInfo) {
        if ((!alignRight && key === "right") || (alignRight && key === "left")) {
          state.focusInChannelInfo = false;
          dispatchFieldChange(node.ref, "channelInfoUnfocused", r);
          dispatchFieldChange(node.ref, "channelFocused", r);
          dispatchFieldChange(node.ref, "programFocused", curProg);
          dispatchFieldChange(node.ref, "programFocusedDetails", {
            focusChannelIndex: r,
            focusIndex: curProg,
          });
          syncNode(node);
          return true;
        }
        return false;
      }

      const nextProg = curProg + (key === "right" ? 1 : -1);
      if (nextProg < 0) {
        if (infoFocusable && !alignRight) {
          state.focusInChannelInfo = true;
          dispatchFieldChange(node.ref, "programUnfocused", curProg);
          dispatchFieldChange(node.ref, "channelInfoFocused", r);
          syncNode(node);
          return true;
        }
        return false;
      }
      if (nextProg >= progCount) {
        if (infoFocusable && alignRight) {
          state.focusInChannelInfo = true;
          dispatchFieldChange(node.ref, "programUnfocused", curProg);
          dispatchFieldChange(node.ref, "channelInfoFocused", r);
          syncNode(node);
          return true;
        }
        return false;
      }

      state.rowFocusCols[r] = nextProg;
      dispatchFieldChange(node.ref, "programUnfocused", curProg);
      dispatchFieldChange(node.ref, "programFocused", nextProg);
      dispatchFieldChange(node.ref, "programFocusedDetails", {
        focusChannelIndex: r,
        focusIndex: nextProg,
      });
      syncNode(node);
      return true;
    }

    if (key === "OK") {
      const r = state.focusedRow;
      if (state.focusInChannelInfo) {
        dispatchFieldChange(node.ref, "channelInfoSelected", r);
      } else {
        const p = state.rowFocusCols[r] ?? 0;
        dispatchFieldChange(node.ref, "channelSelected", r);
        dispatchFieldChange(node.ref, "programSelected", p);
      }
      syncNode(node);
      return true;
    }

    return false;
  };

  const handleTargetListKey = (node: HostNode, state: ListGridState, key: RemoteKeyName): boolean => {
    const entries = flattenListItems(buildContentTree(extractContentNode(node)));
    const count = entries.length;
    if (count === 0) {
      return false;
    }
    if (state.focusedIndex < 0) {
      state.focusedIndex = 0;
    }

    if (node.tag === "targetList") {
      const advanceKey =
        typeof node.props.advanceKey === "string" && node.props.advanceKey
          ? node.props.advanceKey.toLowerCase()
          : "down";
      const reverseKey =
        typeof node.props.reverseKey === "string" && node.props.reverseKey
          ? node.props.reverseKey.toLowerCase()
          : "up";
      const keyLower = key.toLowerCase();
      const wrap = node.props.wrap === true;
      const focusedSets = Array.isArray(node.props.focusedTargetSet)
        ? node.props.focusedTargetSet
        : [];

      if (keyLower === advanceKey || keyLower === reverseKey) {
        const delta = keyLower === advanceKey ? 1 : -1;
        let nextIdx = state.focusedIndex + delta;
        if (nextIdx < 0 || nextIdx >= count) {
          if (!wrap) {
            return false;
          }
          nextIdx = ((nextIdx % count) + count) % count;
        }
        if (focusedSets.length > 1) {
          state.floatingTargetSetIndex = Math.max(
            0,
            Math.min(focusedSets.length - 1, state.floatingTargetSetIndex + delta)
          );
        }
        const prevIdx = state.focusedIndex;
        state.focusedIndex = nextIdx;
        emitListFocus(node, prevIdx, nextIdx, 0);
        syncNode(node);
        return true;
      }
    }

    if (key === "OK") {
      dispatchFieldChange(node.ref, "itemSelected", state.focusedIndex);
      onListEvent?.(node, "itemSelected", state.focusedIndex);
      syncNode(node);
      return true;
    }

    return false;
  };

  const handleKeyEvent = (node: HostNode, key: RemoteKeyName, press: boolean): boolean => {
    if (!press || !isListOrGridTag(node.tag)) {
      return false;
    }
    const state = getState(node);

    switch (node.tag) {
      case "labelList":
      case "checkList":
      case "radioButtonList":
      case "markupList":
        return handleVerticalListKey(node, state, key);
      case "markupGrid":
      case "posterGrid":
        return handle2DGridKey(node, state, key);
      case "rowList":
      case "zoomRowList":
        return handleRowListKey(node, state, key);
      case "timeGrid":
        return handleTimeGridKey(node, state, key);
      case "targetGroup":
      case "targetList":
        return handleTargetListKey(node, state, key);
      default:
        return false;
    }
  };

  const getFocusedItemIndex = (node: HostNode): number => {
    const state = states.get(node.ref);
    if (!state) {
      return -1;
    }
    if (node.tag === "rowList" || node.tag === "zoomRowList" || node.tag === "timeGrid") {
      return state.focusedRow;
    }
    return state.focusedIndex;
  };

  const removeNode = (node: HostNode) => {
    states.delete(node.ref);
  };

  const setStageSize = (width: number) => {
    if (Number.isFinite(width) && width > 0) {
      stageWidth = width;
    }
  };

  const dispose = () => {
    states.clear();
  };

  return {
    syncNode,
    handleKeyEvent,
    handleFocusChange,
    getFocusedItemIndex,
    removeNode,
    setStageSize,
    dispose,
  };
}
