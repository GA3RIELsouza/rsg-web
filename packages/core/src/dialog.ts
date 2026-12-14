import type { RemoteKeyName, VoiceInputParams } from "@roku-sdk/interfaces";

import { resolveAssetUrl } from "./assets.js";
import { parseRsgColor } from "./color.js";
import {
  applyVoiceRegexFilter,
  BUILTIN_FULL_KEYBOARD_KDF,
  BUILTIN_PINPAD_KDF,
  buildKeyGridLayout,
  extractLiteralChar,
  findKeyAtRowCol,
  isBackspaceRemoteKey,
  navigateKeyGrid,
  renderCleanRoomKeyGrid,
  renderCleanRoomTextEditBox,
  type KeyboardPaletteColors,
  type ResolvedGridKey,
  type ResolvedKeyGridLayout,
} from "./keyboards.js";
import { parseMultiStyleMarkup, type MultiStyleDrawingStyle } from "./multiStyleLabel.js";
import { subscribeRuntimeVoiceInput } from "./runtime/shims.js";
import { DEFAULT_STAGE_WIDTH } from "./stage.js";

export interface DialogTreeNode {
  ref: object;
  tag: string;
  props: Record<string, unknown>;
  children: DialogTreeNode[];
  element?: HTMLElement | null;
}

export type DialogFieldDispatcher = (
  nodeRef: object,
  fieldName: string,
  value: unknown
) => boolean;

export interface DialogManagerOptions {
  stage: HTMLElement;
  pkgBaseUrl?: string;
  stageWidth?: number;
  dispatchFieldChange: DialogFieldDispatcher;
  onModalOpenChange?: (isOpen: boolean) => void;
}

export interface DialogManager {
  syncModalNode: (modalNode: DialogTreeNode) => void;
  removeModalNode: (modalNode: DialogTreeNode) => void;
  notifyDialogPropWritten: (node: DialogTreeNode, propName: string, value: unknown) => void;
  handleRemoteKey: (key: RemoteKeyName, press: boolean) => boolean;
  setStageSize: (width: number) => void;
  isModalOpen: () => boolean;
  dispose: () => void;
}

export const DIALOG_NODE_TAGS = new Set<string>([
  "dialog",
  "standardDialog",
  "standardDialogExt",
  "standardMessageDialog",
  "standardMessageDialogExt",
  "standardKeyboardDialog",
  "standardKeyboardDialogExt",
  "standardPinPadDialog",
  "standardPinPadDialogExt",
  "standardProgressDialog",
  "standardProgressDialogExt",
]);

export function isDialogNodeTag(tag: string): boolean {
  return DIALOG_NODE_TAGS.has(tag);
}

interface PaletteColors {
  background: string;
  item: string;
  text: string;
  secondaryText: string;
  secondaryItem: string;
  focusBg: string;
  focusText: string;
  inputField: string;
  keyboard: string;
  footprint: string;
}

const DEFAULT_PALETTE: PaletteColors = {
  background: "#4A4A52",
  item: "#E4E4E7",
  text: "#FFFFFF",
  secondaryText: "#D4D4D8",
  secondaryItem: "#A1A1AA",
  focusBg: "#FFFFFF",
  focusText: "#18181B",
  inputField: "rgba(0,0,0,0.35)",
  keyboard: "#262833",
  footprint: "rgba(255,255,255,0.10)",
};

const DIALOG_FONT_FAMILY =
  "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

function readPalette(dialogNode: DialogTreeNode): PaletteColors {
  const paletteProp = dialogNode.props.palette as DialogTreeNode | undefined;
  const paletteChild = dialogNode.children.find((c) => c.tag === "rsgPalette");
  const paletteNode =
    paletteProp && typeof paletteProp === "object" && "props" in paletteProp
      ? paletteProp
      : paletteChild;
  const colors = paletteNode?.props.colors as Record<string, unknown> | undefined;
  if (!colors) {
    return DEFAULT_PALETTE;
  }
  return {
    background: parseRsgColor(colors.dialogBackgroundColor as string) ?? DEFAULT_PALETTE.background,
    item: parseRsgColor(colors.dialogItemColor as string) ?? DEFAULT_PALETTE.item,
    text: parseRsgColor(colors.dialogTextColor as string) ?? DEFAULT_PALETTE.text,
    secondaryText:
      parseRsgColor(colors.dialogSecondaryTextColor as string) ?? DEFAULT_PALETTE.secondaryText,
    secondaryItem:
      parseRsgColor(colors.dialogSecondaryItemColor as string) ?? DEFAULT_PALETTE.secondaryItem,
    focusBg: parseRsgColor(colors.dialogFocusColor as string) ?? DEFAULT_PALETTE.focusBg,
    focusText: parseRsgColor(colors.dialogFocusItemColor as string) ?? DEFAULT_PALETTE.focusText,
    inputField: parseRsgColor(colors.dialogInputFieldColor as string) ?? DEFAULT_PALETTE.inputField,
    keyboard: parseRsgColor(colors.dialogKeyboardColor as string) ?? DEFAULT_PALETTE.keyboard,
    footprint: parseRsgColor(colors.dialogFootprintColor as string) ?? DEFAULT_PALETTE.footprint,
  };
}

function toKeyboardPalette(palette: PaletteColors): KeyboardPaletteColors {
  return {
    keyboardColor: palette.keyboard,
    primaryTextColor: palette.text,
    secondaryItemColor: palette.secondaryItem,
    focusColor: palette.focusBg,
    focusItemColor: palette.focusText,
  };
}

type DialogKind =
  | "standard"
  | "message"
  | "keyboard"
  | "pinpad"
  | "progress"
  | "legacy";

function getDialogKind(tag: string): DialogKind {
  if (tag === "standardKeyboardDialogExt" || tag === "standardKeyboardDialog") {
    return "keyboard";
  }
  if (tag === "standardPinPadDialogExt" || tag === "standardPinPadDialog") {
    return "pinpad";
  }
  if (tag === "standardProgressDialogExt" || tag === "standardProgressDialog") {
    return "progress";
  }
  if (tag === "standardMessageDialogExt" || tag === "standardMessageDialog") {
    return "message";
  }
  if (tag === "dialog") {
    return "legacy";
  }
  return "standard";
}

interface DialogButtonInfo {
  index: number;
  id: string;
  text: string;
  disabled: boolean;
  node?: DialogTreeNode;
}

interface ActionCardEntry {
  kind: "actionCard";
  node: DialogTreeNode;
  groupNode: DialogTreeNode | null;
  indexInGroup: number;
  id: string;
}

interface KeyboardFocusEntry {
  kind: "keyboard";
  targetRef: object;
  fieldName: "text" | "pin";
  layoutType: "keyboard" | "pinpad";
  secureMode: boolean;
  maxLength: number;
  id: string;
}

interface CustomFocusEntry {
  kind: "custom";
  node: DialogTreeNode;
  id: string;
}

interface ButtonFocusEntry {
  kind: "button";
  buttonIndex: number;
  id: string;
}

type FocusableDialogItem =
  | ActionCardEntry
  | KeyboardFocusEntry
  | CustomFocusEntry
  | ButtonFocusEntry;

interface DialogKeyboardState {
  text: string;
  cursorPosition: number;
  row: number;
  col: number;
  mode: string;
  shiftOnce: boolean;
  capsLock: boolean;
  isDictating: boolean;
}

interface ModalSessionState {
  dialogRef: object;
  focusedItemIndex: number;
  lastEmittedButtonFocused: number | null;
  keyboards: Map<object, DialogKeyboardState>;
  actionCardStatuses: Map<object, boolean>;
  groupSelectedIndices: Map<object, number>;
  customItemWidths: Map<object, number>;
}

function collectButtons(dialogNode: DialogTreeNode): DialogButtonInfo[] {
  const buttons: DialogButtonInfo[] = [];

  if (Array.isArray(dialogNode.props.buttons)) {
    for (const label of dialogNode.props.buttons) {
      if (typeof label === "string") {
        buttons.push({
          index: buttons.length,
          id: "",
          text: label,
          disabled: false,
        });
      }
    }
  }

  const walk = (node: DialogTreeNode) => {
    if (node.tag === "stdDlgButton") {
      buttons.push({
        index: buttons.length,
        id: typeof node.props.id === "string" ? node.props.id : "",
        text: typeof node.props.text === "string" ? node.props.text : "",
        disabled: node.props.disabled === true,
        node,
      });
    }
    for (const child of node.children) {
      walk(child);
    }
  };

  for (const child of dialogNode.children) {
    walk(child);
  }

  return buttons;
}

function collectFocusableItems(
  dialogNode: DialogTreeNode,
  kind: DialogKind,
  buttons: DialogButtonInfo[]
): FocusableDialogItem[] {
  const items: FocusableDialogItem[] = [];

  if (kind === "keyboard") {
    items.push({
      kind: "keyboard",
      targetRef: dialogNode.ref,
      fieldName: "text",
      layoutType: "keyboard",
      secureMode: dialogNode.props.keyboardDomain === "password",
      maxLength: 75,
      id: typeof dialogNode.props.id === "string" ? dialogNode.props.id : "",
    });
  } else if (kind === "pinpad") {
    items.push({
      kind: "keyboard",
      targetRef: dialogNode.ref,
      fieldName: "pin",
      layoutType: "pinpad",
      secureMode: true,
      maxLength: 4,
      id: typeof dialogNode.props.id === "string" ? dialogNode.props.id : "",
    });
  }

  const walkContent = (node: DialogTreeNode, parentGroup: DialogTreeNode | null) => {
    // StdDlgSideCardArea never gains key focus on Roku OS.
    if (node.tag === "stdDlgSideCardArea" || node.tag === "stdDlgButtonArea" || node.tag === "rsgPalette") {
      return;
    }

    if (node.tag === "stdDlgItemGroup") {
      let cardIdx = 0;
      for (const child of node.children) {
        if (child.tag === "stdDlgActionCardItem") {
          items.push({
            kind: "actionCard",
            node: child,
            groupNode: node,
            indexInGroup: cardIdx,
            id: typeof child.props.id === "string" ? child.props.id : "",
          });
          cardIdx++;
        } else {
          walkContent(child, node);
        }
      }
      return;
    }

    if (node.tag === "stdDlgActionCardItem") {
      items.push({
        kind: "actionCard",
        node,
        groupNode: parentGroup,
        indexInGroup: 0,
        id: typeof node.props.id === "string" ? node.props.id : "",
      });
      return;
    }

    if (node.tag === "stdDlgKeyboardItem") {
      const rawType = typeof node.props.keyLayoutType === "string" ? node.props.keyLayoutType : "unspecified";
      if (rawType === "keyboard" || rawType === "pinpad") {
        items.push({
          kind: "keyboard",
          targetRef: node.ref,
          fieldName: "text",
          layoutType: rawType,
          secureMode: rawType === "pinpad",
          maxLength: rawType === "pinpad" ? 4 : 75,
          id: typeof node.props.id === "string" ? node.props.id : "",
        });
      }
      return;
    }

    if (node.tag === "stdDlgCustomItem") {
      const hasFocusableChild = node.children.some(
        (c) => c.props.focusable === true || c.tag === "focusable"
      );
      if (hasFocusableChild) {
        items.push({
          kind: "custom",
          node,
          id: typeof node.props.id === "string" ? node.props.id : "",
        });
      }
      return;
    }

    for (const child of node.children) {
      walkContent(child, parentGroup);
    }
  };

  for (const child of dialogNode.children) {
    walkContent(child, null);
  }

  for (const btn of buttons) {
    if (!btn.disabled) {
      items.push({
        kind: "button",
        buttonIndex: btn.index,
        id: btn.id,
      });
    }
  }

  return items;
}

function getSpinnerKeyframesStyle(doc: Document): void {
  if (doc.getElementById("rsg-web-dialog-spinner-style")) {
    return;
  }
  const style = doc.createElement("style");
  style.id = "rsg-web-dialog-spinner-style";
  style.textContent =
    "@keyframes rsgWebDialogSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }";
  doc.head?.appendChild(style);
}

function createSpinnerEl(doc: Document, color: string, size = 44): HTMLElement {
  getSpinnerKeyframesStyle(doc);
  const el = doc.createElement("div");
  el.dataset.rsgDialogSpinner = "";
  Object.assign(el.style, {
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: "50%",
    border: `4px solid rgba(255,255,255,0.22)`,
    borderTopColor: color,
    animation: "rsgWebDialogSpin 0.9s linear infinite",
    flexShrink: "0",
    boxSizing: "border-box",
  });
  return el;
}

function renderVisualSubtreePreview(
  doc: Document,
  node: DialogTreeNode,
  pkgBaseUrl: string
): HTMLElement | null {
  if (node.props.visible === false) {
    return null;
  }
  if (node.tag === "poster") {
    const img = doc.createElement("img");
    const uri = typeof node.props.uri === "string" ? node.props.uri : "";
    if (uri) {
      img.src = resolveAssetUrl(uri, pkgBaseUrl);
    }
    const w = typeof node.props.width === "number" && node.props.width > 0 ? `${node.props.width}px` : "100%";
    const h = typeof node.props.height === "number" && node.props.height > 0 ? `${node.props.height}px` : "auto";
    Object.assign(img.style, {
      width: w,
      height: h,
      objectFit: "contain",
      display: "block",
    });
    return img;
  }
  if (node.tag === "label" || node.tag === "simpleLabel") {
    const div = doc.createElement("div");
    div.textContent = typeof node.props.text === "string" ? node.props.text : "";
    const color = parseRsgColor(node.props.color as string) ?? "#FFFFFF";
    Object.assign(div.style, {
      color,
      fontSize: "28px",
      lineHeight: "1.35",
    });
    return div;
  }
  if (node.tag === "rectangle") {
    const rect = doc.createElement("div");
    const color = parseRsgColor(node.props.color as string) ?? "#FFFFFF";
    const w = typeof node.props.width === "number" ? node.props.width : 0;
    const h = typeof node.props.height === "number" ? node.props.height : 0;
    Object.assign(rect.style, {
      width: w > 0 ? `${w}px` : "100%",
      height: h > 0 ? `${h}px` : "40px",
      backgroundColor: color,
      borderRadius: "4px",
    });
    for (const child of node.children) {
      const rendered = renderVisualSubtreePreview(doc, child, pkgBaseUrl);
      if (rendered) rect.appendChild(rendered);
    }
    return rect;
  }
  if (node.tag === "stdDlgTextItem") {
    const p = doc.createElement("div");
    p.textContent = typeof node.props.text === "string" ? node.props.text : "";
    Object.assign(p.style, {
      fontSize: "30px",
      lineHeight: "1.35",
    });
    return p;
  }
  const container = doc.createElement("div");
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  });
  for (const child of node.children) {
    const rendered = renderVisualSubtreePreview(doc, child, pkgBaseUrl);
    if (rendered) container.appendChild(rendered);
  }
  return container.childElementCount > 0 ? container : null;
}

export function createDialogManager(options: DialogManagerOptions): DialogManager {
  const { stage, dispatchFieldChange, onModalOpenChange } = options;
  const pkgBaseUrl = options.pkgBaseUrl ?? "";
  let stageWidth = options.stageWidth ?? DEFAULT_STAGE_WIDTH;
  const doc = stage.ownerDocument;
  const win = doc.defaultView;

  const layer = doc.createElement("div");
  layer.dataset.rsgDialogLayer = "";
  Object.assign(layer.style, {
    position: "absolute",
    inset: "0",
    display: "none",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(10, 10, 20, 0.72)",
    zIndex: "9999",
  });
  stage.appendChild(layer);

  const activeModals = new Map<object, DialogTreeNode>();
  const dismissedModals = new Set<object>();
  const presentedModals = new Set<object>();
  const blockedModals = new Set<object>();
  const lastModalDialogRef = new Map<object, object | null>();
  const lastModalOpenProp = new Map<object, boolean>();
  const sessions = new Map<object, ModalSessionState>();

  let currentModalRef: object | null = null;
  let wasOpen = false;
  let keyListenerAttached = false;

  const isHd = () => stageWidth <= 1280;

  const notifyModalState = (isOpen: boolean) => {
    if (isOpen !== wasOpen) {
      wasOpen = isOpen;
      onModalOpenChange?.(isOpen);
    }
  };

  const resolveEffectiveDialog = (modal: DialogTreeNode): DialogTreeNode | null => {
    if (modal.props.mounted !== true || modal.props.open === false) {
      return null;
    }
    if (dismissedModals.has(modal.ref)) {
      return null;
    }
    const primary = modal.props.dialog as DialogTreeNode | null | undefined;
    const ready = modal.props.ready !== false;
    const fallback = modal.props.fallback as DialogTreeNode | null | undefined;
    const candidate = ready ? primary : fallback;
    if (candidate && typeof candidate === "object" && "ref" in candidate) {
      return candidate;
    }
    return null;
  };

  const getTopModalEntry = (): { modal: DialogTreeNode; dialog: DialogTreeNode } | null => {
    let top: { modal: DialogTreeNode; dialog: DialogTreeNode } | null = null;
    for (const modal of activeModals.values()) {
      const dialog = resolveEffectiveDialog(modal);
      if (!dialog) {
        continue;
      }
      if (top && modal.props.replaceExisting !== true && !presentedModals.has(modal.ref)) {
        if (!blockedModals.has(modal.ref)) {
          blockedModals.add(modal.ref);
          dismissedModals.add(modal.ref);
          dispatchFieldChange(modal.ref, "blocked", true);
        }
        continue;
      }
      top = { modal, dialog };
    }
    return top;
  };

  const getOrCreateKeyboardState = (
    session: ModalSessionState,
    entry: KeyboardFocusEntry,
    dialog: DialogTreeNode
  ): DialogKeyboardState => {
    let kb = session.keyboards.get(entry.targetRef);
    if (!kb) {
      const initialVal =
        entry.targetRef === dialog.ref
          ? entry.fieldName === "pin"
            ? dialog.props.pin
            : dialog.props.text
          : findNodeInSubtree(dialog, entry.targetRef)?.props.text;
      const text = typeof initialVal === "string" ? initialVal : "";
      kb = {
        text,
        cursorPosition: text.length,
        row: 0,
        col: 0,
        mode: entry.layoutType === "keyboard" ? "ABC123Lower" : "",
        shiftOnce: false,
        capsLock: false,
        isDictating: false,
      };
      session.keyboards.set(entry.targetRef, kb);
    }
    return kb;
  };

  const findNodeInSubtree = (root: DialogTreeNode, ref: object): DialogTreeNode | null => {
    if (root.ref === ref) {
      return root;
    }
    for (const child of root.children) {
      const found = findNodeInSubtree(child, ref);
      if (found) {
        return found;
      }
    }
    return null;
  };

  const getKeyboardLayout = (
    entry: KeyboardFocusEntry,
    kb: DialogKeyboardState
  ): ResolvedKeyGridLayout => {
    const kdf = entry.layoutType === "pinpad" ? BUILTIN_PINPAD_KDF : BUILTIN_FULL_KEYBOARD_KDF;
    const activeMode =
      entry.layoutType === "keyboard" && kb.capsLock && kb.mode === "ABC123Lower"
        ? "ABC123Upper"
        : kb.mode;
    return buildKeyGridLayout(kdf, activeMode, isHd(), new Set<string>(), kb.shiftOnce);
  };

  const emitButtonFocusedIfNeeded = (
    dialog: DialogTreeNode,
    session: ModalSessionState,
    focusables: FocusableDialogItem[]
  ) => {
    const item = focusables[session.focusedItemIndex];
    if (item && item.kind === "button") {
      if (session.lastEmittedButtonFocused !== item.buttonIndex) {
        session.lastEmittedButtonFocused = item.buttonIndex;
        dispatchFieldChange(dialog.ref, "buttonFocused", item.buttonIndex);
      }
    }
  };

  const closeCurrentDialog = (modal: DialogTreeNode, dialog: DialogTreeNode) => {
    if (dismissedModals.has(modal.ref)) {
      return;
    }
    dismissedModals.add(modal.ref);
    presentedModals.delete(modal.ref);
    sessions.delete(modal.ref);
    // Hardware-verified on Roku OS 16.0.4: dialog emits wasClosed (void/null),
    // and Modal.brs sets modal.wasClosed = true.
    dispatchFieldChange(dialog.ref, "wasClosed", null);
    dispatchFieldChange(modal.ref, "wasClosed", true);
    renderOverlay();
  };

  const updateKeyboardText = (
    entry: KeyboardFocusEntry,
    kb: DialogKeyboardState,
    dialog: DialogTreeNode,
    nextText: string,
    nextCursor: number
  ) => {
    const changed = nextText !== kb.text;
    kb.text = nextText;
    kb.cursorPosition = Math.max(0, Math.min(nextCursor, nextText.length));
    const targetNode = findNodeInSubtree(dialog, entry.targetRef);
    if (targetNode) {
      targetNode.props[entry.fieldName] = nextText;
    }
    if (changed) {
      dispatchFieldChange(entry.targetRef, entry.fieldName, nextText);
    }
  };

  const insertDialogKeyboardChars = (
    entry: KeyboardFocusEntry,
    kb: DialogKeyboardState,
    dialog: DialogTreeNode,
    chunk: string
  ) => {
    let filtered = chunk;
    if (entry.layoutType === "pinpad" || dialog.props.keyboardDomain === "numeric") {
      filtered = filtered.replace(/[^0-9]/g, "");
    }
    if (!filtered) {
      return;
    }
    const available = Math.max(0, entry.maxLength - kb.text.length);
    if (available <= 0) {
      return;
    }
    const toInsert = filtered.slice(0, available);
    const pos = Math.max(0, Math.min(kb.cursorPosition, kb.text.length));
    const nextText = kb.text.slice(0, pos) + toInsert + kb.text.slice(pos);
    updateKeyboardText(entry, kb, dialog, nextText, pos + toInsert.length);
  };

  const submitDialogGridKey = (
    entry: KeyboardFocusEntry,
    kb: DialogKeyboardState,
    dialog: DialogTreeNode,
    key: ResolvedGridKey
  ) => {
    if (key.disabled) {
      return;
    }
    const lower = key.value.toLowerCase();
    if (lower === "shift") {
      kb.shiftOnce = !kb.shiftOnce;
      return;
    }
    if (lower === "capslock") {
      kb.capsLock = !kb.capsLock;
      kb.shiftOnce = false;
      kb.mode = kb.capsLock ? "ABC123Upper" : "ABC123Lower";
      return;
    }
    if (lower === "abc123") {
      kb.mode = kb.capsLock ? "ABC123Upper" : "ABC123Lower";
      return;
    }
    if (lower === "symbols") {
      kb.mode = "symbols";
      kb.shiftOnce = false;
      return;
    }
    if (lower === "accents") {
      kb.mode = "accents";
      kb.shiftOnce = false;
      return;
    }
    if (lower === "space") {
      insertDialogKeyboardChars(entry, kb, dialog, " ");
      return;
    }
    if (lower === "clear") {
      updateKeyboardText(entry, kb, dialog, "", 0);
      return;
    }
    if (lower === "backspace") {
      const pos = Math.max(0, Math.min(kb.cursorPosition, kb.text.length));
      if (pos > 0) {
        const nextText = kb.text.slice(0, pos - 1) + kb.text.slice(pos);
        updateKeyboardText(entry, kb, dialog, nextText, pos - 1);
      }
      return;
    }
    if (lower === "left") {
      kb.cursorPosition = Math.max(0, kb.cursorPosition - 1);
      return;
    }
    if (lower === "right") {
      kb.cursorPosition = Math.min(kb.text.length, kb.cursorPosition + 1);
      return;
    }
    kb.shiftOnce = false;
    insertDialogKeyboardChars(entry, kb, dialog, key.value);
  };

  const activateActionCard = (
    entry: ActionCardEntry,
    session: ModalSessionState
  ) => {
    const iconType = typeof entry.node.props.iconType === "string" ? entry.node.props.iconType : "none";
    // Hardware-verified on Roku OS 16.0.4:
    // 1. Action card emits `selected = true`.
    // 2. For radiobutton cards inside a StdDlgItemGroup:
    //    previously active sibling emits `iconStatus = false`,
    //    selected card emits `iconStatus = true`,
    //    group emits `selectedIndex = indexInGroup`.
    dispatchFieldChange(entry.node.ref, "selected", true);

    if (entry.groupNode && iconType === "radiobutton") {
      const radioCards = entry.groupNode.children.filter(
        (c) => c.tag === "stdDlgActionCardItem"
      );
      for (let i = 0; i < radioCards.length; i++) {
        const sibling = radioCards[i]!;
        if (sibling.ref === entry.node.ref) {
          continue;
        }
        const prevStatus = session.actionCardStatuses.has(sibling.ref)
          ? session.actionCardStatuses.get(sibling.ref)
          : sibling.props.iconStatus === true;
        if (prevStatus) {
          session.actionCardStatuses.set(sibling.ref, false);
          sibling.props.iconStatus = false;
          dispatchFieldChange(sibling.ref, "iconStatus", false);
        }
      }
      const wasChecked = session.actionCardStatuses.has(entry.node.ref)
        ? session.actionCardStatuses.get(entry.node.ref)
        : entry.node.props.iconStatus === true;
      if (!wasChecked) {
        session.actionCardStatuses.set(entry.node.ref, true);
        entry.node.props.iconStatus = true;
        dispatchFieldChange(entry.node.ref, "iconStatus", true);
      }
      session.groupSelectedIndices.set(entry.groupNode.ref, entry.indexInGroup);
      entry.groupNode.props.selectedIndex = entry.indexInGroup;
      dispatchFieldChange(entry.groupNode.ref, "selectedIndex", entry.indexInGroup);
    } else if (entry.groupNode) {
      session.groupSelectedIndices.set(entry.groupNode.ref, entry.indexInGroup);
      entry.groupNode.props.selectedIndex = entry.indexInGroup;
      dispatchFieldChange(entry.groupNode.ref, "selectedIndex", entry.indexInGroup);
    }
  };

  const getOrCreateSession = (
    modal: DialogTreeNode,
    dialog: DialogTreeNode,
    kind: DialogKind,
    focusables: FocusableDialogItem[]
  ): ModalSessionState => {
    let session = sessions.get(modal.ref);
    if (!session || session.dialogRef !== dialog.ref) {
      let initialIndex = 0;
      const initialFocusId =
        typeof modal.props.initialFocusId === "string" ? modal.props.initialFocusId : "";
      if (initialFocusId) {
        const idx = focusables.findIndex((f) => f.id === initialFocusId);
        if (idx >= 0) {
          initialIndex = idx;
        }
      } else if (kind === "legacy" && typeof dialog.props.focusButton === "number") {
        const idx = focusables.findIndex(
          (f) => f.kind === "button" && f.buttonIndex === dialog.props.focusButton
        );
        if (idx >= 0) {
          initialIndex = idx;
        }
      }

      session = {
        dialogRef: dialog.ref,
        focusedItemIndex: Math.max(0, Math.min(initialIndex, Math.max(0, focusables.length - 1))),
        lastEmittedButtonFocused: null,
        keyboards: new Map(),
        actionCardStatuses: new Map(),
        groupSelectedIndices: new Map(),
        customItemWidths: new Map(),
      };
      sessions.set(modal.ref, session);
    }

    if (focusables.length > 0) {
      session.focusedItemIndex = Math.max(
        0,
        Math.min(session.focusedItemIndex, focusables.length - 1)
      );
    }
    return session;
  };

  const renderDialogContentItem = (
    itemNode: DialogTreeNode,
    dialog: DialogTreeNode,
    session: ModalSessionState,
    palette: PaletteColors,
    focusables: FocusableDialogItem[],
    contentWidth: number
  ): HTMLElement | null => {
    const focusedItem = focusables[session.focusedItemIndex];

    if (itemNode.tag === "stdDlgTextItem") {
      const text = typeof itemNode.props.text === "string" ? itemNode.props.text : "";
      if (!text) return null;
      const styleName =
        typeof itemNode.props.namedTextStyle === "string" ? itemNode.props.namedTextStyle : "normal";
      const p = doc.createElement("div");
      p.dataset.rsgDialogTextItem = styleName;
      p.textContent = text;
      const isSecondary = styleName === "secondary" || styleName === "custom_secondary";
      const isBold = styleName === "bold";
      const isCentered = styleName === "centered";
      const isError = styleName === "errorcode";
      Object.assign(p.style, {
        fontSize: isSecondary ? "28px" : isError ? "26px" : "34px",
        fontWeight: isBold ? "700" : "400",
        lineHeight: "1.35",
        color: isSecondary ? palette.secondaryText : isError ? "#FCA5A5" : palette.text,
        textAlign: isCentered ? "center" : "left",
      });
      return p;
    }

    if (itemNode.tag === "stdDlgMultiStyleTextItem") {
      const text = typeof itemNode.props.text === "string" ? itemNode.props.text : "";
      if (!text) return null;
      const styles = (itemNode.props.drawingStyles ?? {}) as Record<string, MultiStyleDrawingStyle>;
      const segments = parseMultiStyleMarkup(text);
      const p = doc.createElement("div");
      p.dataset.rsgDialogMultiStyleText = "";
      Object.assign(p.style, {
        fontSize: "34px",
        lineHeight: "1.35",
        color: palette.text,
      });
      for (const seg of segments) {
        const span = doc.createElement("span");
        span.textContent = seg.text;
        const styleName = seg.styleChain[seg.styleChain.length - 1];
        const st = styleName ? styles[styleName] : undefined;
        if (st?.color) {
          const parsed = parseRsgColor(st.color);
          if (parsed) span.style.color = parsed;
        }
        if (typeof st?.fontSize === "number" && st.fontSize > 0) {
          span.style.fontSize = `${st.fontSize}px`;
        }
        if (typeof st?.fontUri === "string" && /bold/i.test(st.fontUri)) {
          span.style.fontWeight = "700";
        }
        p.appendChild(span);
      }
      return p;
    }

    if (itemNode.tag === "stdDlgBulletTextItem") {
      const bulletText = Array.isArray(itemNode.props.bulletText) ? itemNode.props.bulletText : [];
      if (bulletText.length === 0) return null;
      const bulletType =
        typeof itemNode.props.bulletType === "string" ? itemNode.props.bulletType : "bullet";
      const list = doc.createElement("div");
      list.dataset.rsgDialogBulletList = bulletType;
      Object.assign(list.style, {
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      });
      bulletText.forEach((raw, idx) => {
        if (typeof raw !== "string") return;
        const prefix =
          bulletType === "numbered"
            ? `${idx + 1}. `
            : bulletType === "lettered"
              ? `${String.fromCharCode(97 + (idx % 26))}. `
              : "• ";
        const row = doc.createElement("div");
        row.textContent = `${prefix}${raw}`;
        Object.assign(row.style, {
          fontSize: "34px",
          lineHeight: "1.35",
          color: palette.text,
        });
        list.appendChild(row);
      });
      return list;
    }

    if (itemNode.tag === "stdDlgGraphicItem") {
      const uri = typeof itemNode.props.graphicUri === "string" ? itemNode.props.graphicUri : "";
      const text = typeof itemNode.props.text === "string" ? itemNode.props.text : "";
      const align =
        typeof itemNode.props.graphicAlign === "string" ? itemNode.props.graphicAlign : "left";
      const gw = typeof itemNode.props.graphicWidth === "number" ? itemNode.props.graphicWidth : 0;
      const gh = typeof itemNode.props.graphicHeight === "number" ? itemNode.props.graphicHeight : 0;

      const wrap = doc.createElement("div");
      wrap.dataset.rsgDialogGraphicItem = align;
      const isVertical = align === "center_above" || align === "center_below";
      Object.assign(wrap.style, {
        display: "flex",
        flexDirection:
          align === "right"
            ? "row-reverse"
            : align === "center_below"
              ? "column-reverse"
              : align === "center_above"
                ? "column"
                : "row",
        alignItems: "center",
        justifyContent: isVertical ? "center" : "flex-start",
        gap: "20px",
      });

      if (uri) {
        const img = doc.createElement("img");
        img.dataset.rsgDialogGraphicImg = "";
        img.src = resolveAssetUrl(uri, pkgBaseUrl);
        Object.assign(img.style, {
          width: gw > 0 ? `${gw}px` : "96px",
          height: gh > 0 ? `${gh}px` : "96px",
          objectFit: "contain",
          flexShrink: "0",
        });
        wrap.appendChild(img);
      }
      if (text) {
        const label = doc.createElement("div");
        label.textContent = text;
        Object.assign(label.style, {
          fontSize: "32px",
          lineHeight: "1.35",
          color: palette.text,
          textAlign: isVertical ? "center" : "left",
        });
        wrap.appendChild(label);
      }
      return wrap;
    }

    if (itemNode.tag === "stdDlgProgressItem") {
      const text = typeof itemNode.props.text === "string" ? itemNode.props.text : "";
      const row = doc.createElement("div");
      row.dataset.rsgDialogProgressItem = "";
      Object.assign(row.style, {
        display: "flex",
        alignItems: "center",
        gap: "20px",
      });
      row.appendChild(createSpinnerEl(doc, palette.text, 44));
      if (text) {
        const label = doc.createElement("div");
        label.textContent = text;
        Object.assign(label.style, {
          fontSize: "34px",
          lineHeight: "1.35",
          color: palette.text,
        });
        row.appendChild(label);
      }
      return row;
    }

    if (itemNode.tag === "stdDlgDeterminateProgressItem") {
      const rawPct = Number(itemNode.props.percent ?? 0);
      const pct = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, rawPct)) : 0;
      const text = typeof itemNode.props.text === "string" ? itemNode.props.text : "";

      const wrap = doc.createElement("div");
      wrap.dataset.rsgDialogDeterminateProgress = String(pct);
      Object.assign(wrap.style, {
        display: "flex",
        flexDirection: "column",
        gap: "12px",
      });
      const header = doc.createElement("div");
      Object.assign(header.style, {
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        fontSize: "30px",
        color: palette.text,
      });
      const label = doc.createElement("span");
      label.textContent = text;
      const pctLabel = doc.createElement("span");
      pctLabel.dataset.rsgProgressPercent = String(Math.round(pct));
      pctLabel.textContent = `${Math.round(pct)}%`;
      header.appendChild(label);
      header.appendChild(pctLabel);

      const track = doc.createElement("div");
      Object.assign(track.style, {
        width: "100%",
        height: "14px",
        borderRadius: "7px",
        backgroundColor: "rgba(255,255,255,0.22)",
        overflow: "hidden",
      });
      const fill = doc.createElement("div");
      fill.dataset.rsgProgressFill = "";
      Object.assign(fill.style, {
        width: `${pct}%`,
        height: "100%",
        backgroundColor: palette.focusBg,
        borderRadius: "7px",
      });
      track.appendChild(fill);
      wrap.appendChild(header);
      wrap.appendChild(track);
      return wrap;
    }

    if (itemNode.tag === "stdDlgItemGroup") {
      const group = doc.createElement("div");
      group.dataset.rsgDialogItemGroup = "";
      const selIdx = session.groupSelectedIndices.has(itemNode.ref)
        ? session.groupSelectedIndices.get(itemNode.ref)
        : typeof itemNode.props.selectedIndex === "number"
          ? itemNode.props.selectedIndex
          : 0;
      group.dataset.rsgSelectedIndex = String(selIdx);
      Object.assign(group.style, {
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      });
      for (const child of itemNode.children) {
        const rendered = renderDialogContentItem(
          child,
          dialog,
          session,
          palette,
          focusables,
          contentWidth
        );
        if (rendered) group.appendChild(rendered);
      }
      return group;
    }

    if (itemNode.tag === "stdDlgActionCardItem") {
      const iconType =
        typeof itemNode.props.iconType === "string" ? itemNode.props.iconType : "none";
      const iconStatus = session.actionCardStatuses.has(itemNode.ref)
        ? Boolean(session.actionCardStatuses.get(itemNode.ref))
        : itemNode.props.iconStatus === true;
      const isFocused = focusedItem?.kind === "actionCard" && focusedItem.node.ref === itemNode.ref;

      const cardEl = doc.createElement("div");
      cardEl.dataset.rsgDialogActionCard = iconType;
      cardEl.dataset.rsgIconStatus = String(iconStatus);
      if (typeof itemNode.props.id === "string" && itemNode.props.id) {
        cardEl.dataset.rsgId = itemNode.props.id;
      }
      if (isFocused) {
        cardEl.dataset.rsgFocused = "true";
      }
      Object.assign(cardEl.style, {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "16px",
        padding: "18px 24px",
        borderRadius: "8px",
        backgroundColor: isFocused ? palette.focusBg : palette.footprint,
        color: isFocused ? palette.focusText : palette.text,
        cursor: "pointer",
      });

      const bodyCol = doc.createElement("div");
      Object.assign(bodyCol.style, {
        display: "flex",
        flexDirection: "column",
        gap: "6px",
        flex: "1",
      });
      for (const child of itemNode.children) {
        const rendered = renderDialogContentItem(
          child,
          dialog,
          session,
          isFocused
            ? { ...palette, text: palette.focusText, secondaryText: palette.focusText }
            : palette,
          focusables,
          contentWidth
        );
        if (rendered) bodyCol.appendChild(rendered);
      }
      cardEl.appendChild(bodyCol);

      if (iconType !== "none") {
        const iconEl = doc.createElement("span");
        iconEl.dataset.rsgActionCardIcon = iconType;
        iconEl.textContent =
          iconType === "radiobutton"
            ? iconStatus
              ? "◉"
              : "○"
            : iconType === "checkbox"
              ? iconStatus
                ? "☑"
                : "☐"
              : "›";
        Object.assign(iconEl.style, {
          fontSize: "34px",
          lineHeight: "1",
          flexShrink: "0",
        });
        cardEl.appendChild(iconEl);
      }

      const focusIdx = focusables.findIndex(
        (f) => f.kind === "actionCard" && f.node.ref === itemNode.ref
      );
      if (focusIdx >= 0) {
        cardEl.addEventListener("click", () => {
          session.focusedItemIndex = focusIdx;
          const entry = focusables[focusIdx] as ActionCardEntry;
          activateActionCard(entry, session);
          renderOverlay();
        });
      }

      return cardEl;
    }

    if (itemNode.tag === "stdDlgKeyboardItem") {
      const focusIdx = focusables.findIndex(
        (f) => f.kind === "keyboard" && f.targetRef === itemNode.ref
      );
      if (focusIdx < 0) {
        return null;
      }
      const entry = focusables[focusIdx] as KeyboardFocusEntry;
      return renderDialogKeyboardWidget(entry, dialog, session, palette, focusIdx);
    }

    if (itemNode.tag === "stdDlgCustomItem") {
      const fixedW =
        typeof itemNode.props.fixedWidthField === "number" && itemNode.props.fixedWidthField > 0
          ? itemNode.props.fixedWidthField
          : 0;
      const effectiveW = fixedW > 0 ? fixedW : contentWidth;
      if (session.customItemWidths.get(itemNode.ref) !== effectiveW) {
        session.customItemWidths.set(itemNode.ref, effectiveW);
        itemNode.props.widthField = effectiveW;
        dispatchFieldChange(itemNode.ref, "widthField", effectiveW);
      }

      const wrap = doc.createElement("div");
      wrap.dataset.rsgDialogCustomItem = "";
      wrap.dataset.rsgWidthField = String(effectiveW);
      if (focusedItem?.kind === "custom" && focusedItem.node.ref === itemNode.ref) {
        wrap.dataset.rsgFocused = "true";
      }
      Object.assign(wrap.style, {
        width: `${effectiveW}px`,
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      });
      for (const child of itemNode.children) {
        const rendered = renderVisualSubtreePreview(doc, child, pkgBaseUrl);
        if (rendered) wrap.appendChild(rendered);
      }
      return wrap;
    }

    return null;
  };

  const renderDialogKeyboardWidget = (
    entry: KeyboardFocusEntry,
    dialog: DialogTreeNode,
    session: ModalSessionState,
    palette: PaletteColors,
    focusIdx: number
  ): HTMLElement => {
    const kb = getOrCreateKeyboardState(session, entry, dialog);
    const layout = getKeyboardLayout(entry, kb);
    const isFocused = session.focusedItemIndex === focusIdx;

    const wrap = doc.createElement("div");
    wrap.dataset.rsgDialogKeyboard = entry.layoutType;
    Object.assign(wrap.style, {
      display: "flex",
      flexDirection: "column",
      alignItems: entry.layoutType === "pinpad" ? "center" : "stretch",
      gap: "18px",
    });

    if (entry.layoutType === "keyboard" && entry.targetRef === dialog.ref) {
      // Keep accessible <input data-rsg-dialog-input> for direct typing & existing test compatibility.
      const input = doc.createElement("input");
      input.type = entry.secureMode ? "password" : "text";
      input.value = kb.text;
      input.dataset.rsgDialogInput = "";
      Object.assign(input.style, {
        width: "100%",
        padding: "18px 24px",
        fontSize: "34px",
        borderRadius: "8px",
        border: "2px solid rgba(255,255,255,0.45)",
        backgroundColor: palette.inputField,
        color: palette.text,
        outline: "none",
        boxSizing: "border-box",
      });
      input.addEventListener("input", () => {
        const nextVal = input.value.slice(0, entry.maxLength);
        updateKeyboardText(entry, kb, dialog, nextVal, nextVal.length);
      });
      wrap.appendChild(input);
    } else {
      const box = renderCleanRoomTextEditBox({
        doc,
        width: layout.width,
        height: isHd() ? 53 : 79,
        text: kb.text,
        hintText: "",
        cursorPosition: kb.cursorPosition,
        maxTextLength: entry.maxLength,
        secureMode: entry.secureMode,
        showUnderscores: entry.layoutType === "pinpad",
        centerUnderscores: entry.layoutType === "pinpad",
        active: isFocused,
        voiceEnabled: true,
        isDictating: kb.isDictating,
        leadingEllipsis: false,
        textColor: palette.text,
        hintTextColor: palette.secondaryText,
        backgroundColor: palette.inputField,
        defaultFontFamily: DIALOG_FONT_FAMILY,
      });
      wrap.appendChild(box);
    }

    const gridEl = renderCleanRoomKeyGrid({
      doc,
      layout,
      focusedRow: kb.row,
      focusedCol: kb.col,
      showFocus: isFocused,
      palette: toKeyboardPalette(palette),
      defaultFontFamily: DIALOG_FONT_FAMILY,
      onKeyClick: (clicked) => {
        session.focusedItemIndex = focusIdx;
        kb.row = clicked.row;
        kb.col = clicked.col;
        submitDialogGridKey(entry, kb, dialog, clicked);
        renderOverlay();
      },
    });
    wrap.appendChild(gridEl);

    return wrap;
  };

  const renderOverlay = () => {
    const entry = getTopModalEntry();
    if (!entry) {
      currentModalRef = null;
      layer.style.display = "none";
      layer.innerHTML = "";
      detachKeyListener();
      notifyModalState(false);
      return;
    }

    const { modal, dialog } = entry;
    const kind = getDialogKind(dialog.tag);
    const palette = readPalette(dialog);
    const buttons = collectButtons(dialog);
    const focusables = collectFocusableItems(dialog, kind, buttons);
    const isFreshOpen = !presentedModals.has(modal.ref);
    const session = getOrCreateSession(modal, dialog, kind, focusables);

    if (isFreshOpen) {
      presentedModals.add(modal.ref);
      if (modal.props.ready !== false) {
        dispatchFieldChange(modal.ref, "opened", true);
      }
      emitButtonFocusedIfNeeded(dialog, session, focusables);
    }
    currentModalRef = modal.ref;

    const titleArea = dialog.children.find((c) => c.tag === "stdDlgTitleArea");
    const contentArea = dialog.children.find((c) => c.tag === "stdDlgContentArea");
    const sideCardArea = dialog.children.find((c) => c.tag === "stdDlgSideCardArea");

    const title =
      typeof titleArea?.props.primaryTitle === "string"
        ? titleArea.props.primaryTitle
        : typeof dialog.props.title === "string"
          ? dialog.props.title
          : "";
    const subtitle =
      typeof titleArea?.props.secondaryTitle === "string" ? titleArea.props.secondaryTitle : "";
    const primaryIcon =
      typeof titleArea?.props.primaryIcon === "string"
        ? titleArea.props.primaryIcon
        : kind === "legacy" && typeof dialog.props.iconUri === "string"
          ? dialog.props.iconUri
          : "";
    const secondaryIcon =
      typeof titleArea?.props.secondaryIcon === "string" ? titleArea.props.secondaryIcon : "";

    const hasKeyboard =
      kind === "keyboard" ||
      focusables.some((f) => f.kind === "keyboard" && f.layoutType === "keyboard");
    const explicitWidth = typeof dialog.props.width === "number" && dialog.props.width > 0 ? dialog.props.width : 0;
    const explicitHeight =
      typeof dialog.props.height === "number" && dialog.props.height > 0 ? dialog.props.height : 0;
    const sideCardWidth = sideCardArea
      ? typeof sideCardArea.props.width === "number" && sideCardArea.props.width > 0
        ? sideCardArea.props.width
        : 320
      : 0;

    // Hardware-verified widths: StandardDialog ~1040 (1038), StandardPinPadDialog 756,
    // Legacy Dialog 1050, KeyboardDialog 1548 (accommodates 1368px keyboard + padding).
    const cardWidth =
      explicitWidth > 0
        ? explicitWidth
        : hasKeyboard
          ? (isHd() ? 1032 : 1548)
          : kind === "pinpad"
            ? (isHd() ? 504 : 756)
            : kind === "legacy"
              ? (isHd() ? 700 : 1050)
              : kind === "progress"
                ? (isHd() ? 520 : 780)
                : 1040 + (sideCardWidth > 0 ? sideCardWidth + 32 : 0);

    layer.style.display = "flex";
    layer.innerHTML = "";

    const card = doc.createElement("div");
    card.dataset.rsgDialog = dialog.tag;
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    Object.assign(card.style, {
      width: `${cardWidth}px`,
      ...(explicitHeight > 0 ? { minHeight: `${explicitHeight}px` } : {}),
      ...(kind === "legacy" && typeof dialog.props.maxHeight === "number" && dialog.props.maxHeight > 0
        ? { maxHeight: `${dialog.props.maxHeight}px`, overflowY: "auto" }
        : {}),
      padding: "56px 92px 64px",
      backgroundColor: palette.background,
      borderRadius: "10px",
      boxShadow: "0 24px 80px rgba(0, 0, 0, 0.55)",
      color: palette.text,
      fontFamily: DIALOG_FONT_FAMILY,
      display: "flex",
      flexDirection: sideCardArea
        ? sideCardArea.props.horizAlign === "left"
          ? "row-reverse"
          : "row"
        : "column",
      gap: sideCardArea ? "32px" : "24px",
      boxSizing: "border-box",
    });

    const mainColumn = sideCardArea ? doc.createElement("div") : card;
    if (sideCardArea) {
      Object.assign(mainColumn.style, {
        flex: "1",
        minWidth: "0",
        display: "flex",
        flexDirection: "column",
        gap: "24px",
      });
      card.appendChild(mainColumn);
    }

    const contentWidth = Math.max(240, cardWidth - 184 - (sideCardWidth > 0 ? sideCardWidth + 32 : 0));

    // 1. Title Region
    if (title || primaryIcon || secondaryIcon) {
      const titleRow = doc.createElement("div");
      if (primaryIcon || secondaryIcon) {
        Object.assign(titleRow.style, {
          display: "flex",
          alignItems: "center",
          gap: "16px",
        });
      }
      if (primaryIcon) {
        const icon = doc.createElement("img");
        icon.dataset.rsgDialogPrimaryIcon = "";
        icon.src = resolveAssetUrl(primaryIcon, pkgBaseUrl);
        Object.assign(icon.style, { width: "44px", height: "44px", objectFit: "contain" });
        titleRow.appendChild(icon);
      }
      const h = doc.createElement("div");
      h.dataset.rsgDialogTitle = "";
      h.textContent = title;
      const titleColor =
        kind === "legacy" ? parseRsgColor(dialog.props.titleColor as string) ?? palette.text : palette.text;
      Object.assign(h.style, {
        fontSize: "48px",
        fontWeight: "400",
        lineHeight: "1.2",
        color: titleColor,
        flex: primaryIcon || secondaryIcon ? "1" : undefined,
      });
      if (primaryIcon || secondaryIcon) {
        titleRow.appendChild(h);
        if (secondaryIcon) {
          const sIcon = doc.createElement("img");
          sIcon.dataset.rsgDialogSecondaryIcon = "";
          sIcon.src = resolveAssetUrl(secondaryIcon, pkgBaseUrl);
          Object.assign(sIcon.style, { width: "44px", height: "44px", objectFit: "contain" });
          titleRow.appendChild(sIcon);
        }
        mainColumn.appendChild(titleRow);
      } else {
        mainColumn.appendChild(h);
      }
    }

    if (subtitle) {
      const sub = doc.createElement("div");
      sub.textContent = subtitle;
      Object.assign(sub.style, {
        fontSize: "28px",
        color: palette.secondaryText,
      });
      mainColumn.appendChild(sub);
    }

    // 2. Content Region
    if (kind === "progress") {
      const msg = typeof dialog.props.message === "string" ? dialog.props.message : "";
      const row = doc.createElement("div");
      row.dataset.rsgDialogProgress = "";
      Object.assign(row.style, {
        display: "flex",
        alignItems: "center",
        gap: "24px",
      });
      row.appendChild(createSpinnerEl(doc, palette.text, 52));
      if (msg) {
        const p = doc.createElement("div");
        p.textContent = msg;
        Object.assign(p.style, {
          fontSize: "34px",
          lineHeight: "1.35",
          color: palette.text,
        });
        row.appendChild(p);
      }
      mainColumn.appendChild(row);
    } else if (kind === "legacy") {
      const msgColor = parseRsgColor(dialog.props.messageColor as string) ?? palette.text;
      if (typeof dialog.props.message === "string" && dialog.props.message) {
        for (const line of dialog.props.message.split(/\r?\n/)) {
          const p = doc.createElement("div");
          p.textContent = line;
          Object.assign(p.style, {
            fontSize: "34px",
            lineHeight: "1.35",
            color: msgColor,
          });
          mainColumn.appendChild(p);
        }
      }
      if (Array.isArray(dialog.props.bulletText) && dialog.props.bulletText.length > 0) {
        const numbered = dialog.props.numberedBullets === true;
        const bulletColor = parseRsgColor(dialog.props.bulletColor as string) ?? palette.text;
        const list = doc.createElement("div");
        list.dataset.rsgDialogBulletList = numbered ? "numbered" : "bullet";
        Object.assign(list.style, { display: "flex", flexDirection: "column", gap: "8px" });
        dialog.props.bulletText.forEach((raw, idx) => {
          if (typeof raw !== "string") return;
          const item = doc.createElement("div");
          item.textContent = numbered ? `${idx + 1}. ${raw}` : `• ${raw}`;
          Object.assign(item.style, { fontSize: "32px", lineHeight: "1.35", color: bulletColor });
          list.appendChild(item);
        });
        mainColumn.appendChild(list);
      }
      if (typeof dialog.props.graphicUri === "string" && dialog.props.graphicUri) {
        const img = doc.createElement("img");
        img.dataset.rsgDialogGraphicImg = "";
        img.src = resolveAssetUrl(dialog.props.graphicUri, pkgBaseUrl);
        const gw = typeof dialog.props.graphicWidth === "number" ? dialog.props.graphicWidth : 0;
        const gh = typeof dialog.props.graphicHeight === "number" ? dialog.props.graphicHeight : 0;
        Object.assign(img.style, {
          width: gw > 0 ? `${gw}px` : "auto",
          height: gh > 0 ? `${gh}px` : "auto",
          maxWidth: "100%",
          objectFit: "contain",
          alignSelf: "center",
        });
        mainColumn.appendChild(img);
      }
    } else {
      // Pre-built message lines (StandardMessageDialog / StandardKeyboardDialog / StandardPinPadDialog)
      const propLines: string[] = [];
      if (Array.isArray(dialog.props.message)) {
        for (const line of dialog.props.message) {
          if (typeof line === "string") propLines.push(line);
        }
      } else if (typeof dialog.props.message === "string" && dialog.props.message) {
        propLines.push(dialog.props.message);
      }
      for (const line of propLines) {
        const p = doc.createElement("div");
        p.textContent = line;
        Object.assign(p.style, {
          fontSize: "34px",
          lineHeight: "1.35",
          color: palette.text,
        });
        mainColumn.appendChild(p);
      }

      // Pre-built Keyboard / PinPad widget
      if (kind === "keyboard" || kind === "pinpad") {
        const kbFocusIdx = focusables.findIndex(
          (f) => f.kind === "keyboard" && f.targetRef === dialog.ref
        );
        if (kbFocusIdx >= 0) {
          const kbEntry = focusables[kbFocusIdx] as KeyboardFocusEntry;
          mainColumn.appendChild(
            renderDialogKeyboardWidget(kbEntry, dialog, session, palette, kbFocusIdx)
          );
        }
      }

      // StdDlgContentArea children (or direct content items)
      const contentChildren = contentArea ? contentArea.children : dialog.children;
      for (const child of contentChildren) {
        const rendered = renderDialogContentItem(
          child,
          dialog,
          session,
          palette,
          focusables,
          contentWidth
        );
        if (rendered) {
          mainColumn.appendChild(rendered);
        }
      }
    }

    // 3. Button Region
    if (buttons.length > 0) {
      const btnArea = doc.createElement("div");
      btnArea.dataset.rsgDialogButtons = "";
      Object.assign(btnArea.style, {
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        marginTop: "16px",
      });

      const focusedItem = focusables[session.focusedItemIndex];
      const focusedButtonIndex = focusedItem?.kind === "button" ? focusedItem.buttonIndex : -1;

      buttons.forEach((btn) => {
        const btnEl = doc.createElement("button");
        btnEl.type = "button";
        btnEl.dataset.rsgDialogButton = String(btn.index);
        if (btn.disabled) {
          btnEl.dataset.rsgDialogButtonDisabled = "true";
          btnEl.disabled = true;
        }
        const focused = !btn.disabled && btn.index === focusedButtonIndex;
        if (focused) {
          btnEl.dataset.rsgFocused = "true";
        }
        btnEl.textContent = btn.text;
        Object.assign(btnEl.style, {
          width: "100%",
          minWidth: "0",
          padding: "18px 28px",
          textAlign: "left",
          fontSize: "36px",
          fontWeight: focused ? "700" : "400",
          color: btn.disabled
            ? palette.secondaryText
            : focused
              ? palette.focusText
              : palette.text,
          opacity: btn.disabled ? "0.45" : "1",
          backgroundColor: focused ? palette.focusBg : "transparent",
          border: "none",
          borderRadius: "8px",
          cursor: btn.disabled ? "default" : "pointer",
          outline: "none",
        });

        if (!btn.disabled) {
          btnEl.addEventListener("click", () => {
            const focusIdx = focusables.findIndex(
              (f) => f.kind === "button" && f.buttonIndex === btn.index
            );
            if (focusIdx >= 0) {
              session.focusedItemIndex = focusIdx;
              emitButtonFocusedIfNeeded(dialog, session, focusables);
            }
            dispatchFieldChange(dialog.ref, "buttonSelected", btn.index);
            renderOverlay();
          });
        }
        btnArea.appendChild(btnEl);
      });

      mainColumn.appendChild(btnArea);
    }

    // 4. Side Card Area (non-focusable)
    if (sideCardArea) {
      const sideEl = doc.createElement("div");
      sideEl.dataset.rsgDialogSideCard =
        sideCardArea.props.horizAlign === "left" ? "left" : "right";
      const showDivider = sideCardArea.props.showDivider === true;
      const borderSide = sideCardArea.props.horizAlign === "left" ? "borderRight" : "borderLeft";
      Object.assign(sideEl.style, {
        width: `${sideCardWidth}px`,
        flexShrink: "0",
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        paddingLeft: sideCardArea.props.horizAlign === "left" ? "0" : showDivider ? "24px" : "0",
        paddingRight: sideCardArea.props.horizAlign === "left" && showDivider ? "24px" : "0",
        ...(showDivider ? { [borderSide]: "2px solid rgba(255,255,255,0.22)" } : {}),
      });
      for (const child of sideCardArea.children) {
        const rendered = renderVisualSubtreePreview(doc, child, pkgBaseUrl);
        if (rendered) sideEl.appendChild(rendered);
      }
      card.appendChild(sideEl);
    }

    layer.appendChild(card);
    attachKeyListener();
    notifyModalState(true);
  };

  const handleRemoteKey = (key: RemoteKeyName, press: boolean): boolean => {
    const top = getTopModalEntry();
    if (!top) {
      return false;
    }
    if (!press) {
      return true;
    }

    const { modal, dialog } = top;
    const kind = getDialogKind(dialog.tag);
    const buttons = collectButtons(dialog);
    const focusables = collectFocusableItems(dialog, kind, buttons);
    const session = getOrCreateSession(modal, dialog, kind, focusables);
    const focusedItem = focusables[session.focusedItemIndex];

    // Back key: closes all dialogs EXCEPT StandardProgressDialog (hardware-verified on Roku OS 16.0.4).
    if (key === "back") {
      if (kind !== "progress") {
        closeCurrentDialog(modal, dialog);
      }
      return true;
    }

    // Options (*) key: closes dialog when optionsDialog === true.
    if (key === "options") {
      if (dialog.props.optionsDialog === true) {
        closeCurrentDialog(modal, dialog);
      }
      return true;
    }

    if (focusables.length === 0) {
      return true;
    }

    // If focus is currently on an embedded keyboard or PIN pad inside the dialog
    if (focusedItem?.kind === "keyboard") {
      const kb = getOrCreateKeyboardState(session, focusedItem, dialog);
      const layout = getKeyboardLayout(focusedItem, kb);

      const lit = extractLiteralChar(key);
      if (lit !== null) {
        insertDialogKeyboardChars(focusedItem, kb, dialog, lit);
        renderOverlay();
        return true;
      }
      if (isBackspaceRemoteKey(key)) {
        const pos = Math.max(0, Math.min(kb.cursorPosition, kb.text.length));
        if (pos > 0) {
          const nextText = kb.text.slice(0, pos - 1) + kb.text.slice(pos);
          updateKeyboardText(focusedItem, kb, dialog, nextText, pos - 1);
          renderOverlay();
        }
        return true;
      }
      if (key === "left" || key === "right" || key === "up" || key === "down") {
        const horizWrap = focusedItem.layoutType === "keyboard";
        const nav = navigateKeyGrid(
          layout,
          kb.row,
          kb.col,
          key as "left" | "right" | "up" | "down",
          horizWrap,
          false
        );
        if (nav.moved) {
          kb.row = nav.row;
          kb.col = nav.col;
          renderOverlay();
          return true;
        }
        // Moving down past bottom row transitions focus to the next focusable item (e.g. buttons).
        if (key === "down" && session.focusedItemIndex < focusables.length - 1) {
          session.focusedItemIndex++;
          emitButtonFocusedIfNeeded(dialog, session, focusables);
          renderOverlay();
          return true;
        }
        if (key === "up" && session.focusedItemIndex > 0) {
          session.focusedItemIndex--;
          emitButtonFocusedIfNeeded(dialog, session, focusables);
          renderOverlay();
          return true;
        }
        return true;
      }
      if (key === "OK") {
        const activeKey = findKeyAtRowCol(layout, kb.row, kb.col);
        if (activeKey) {
          submitDialogGridKey(focusedItem, kb, dialog, activeKey);
          renderOverlay();
        }
        return true;
      }
      return true;
    }

    // Standard vertical focus navigation across action cards, custom items, and buttons
    if (key === "up") {
      if (session.focusedItemIndex > 0) {
        session.focusedItemIndex--;
        emitButtonFocusedIfNeeded(dialog, session, focusables);
        renderOverlay();
      }
      return true;
    }
    if (key === "down") {
      if (session.focusedItemIndex < focusables.length - 1) {
        session.focusedItemIndex++;
        emitButtonFocusedIfNeeded(dialog, session, focusables);
        renderOverlay();
      }
      return true;
    }
    if (key === "OK") {
      if (focusedItem?.kind === "button") {
        dispatchFieldChange(dialog.ref, "buttonSelected", focusedItem.buttonIndex);
        renderOverlay();
      } else if (focusedItem?.kind === "actionCard") {
        activateActionCard(focusedItem, session);
        renderOverlay();
      }
      return true;
    }

    return true;
  };

  const onKeyDown = (rawEvent: Event) => {
    const top = getTopModalEntry();
    if (!top) {
      return;
    }
    const event = rawEvent as KeyboardEvent;
    const { dialog } = top;
    const kind = getDialogKind(dialog.tag);
    const target = event.target as HTMLElement | null;
    const isInInput = Boolean(target && target.tagName === "INPUT");

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      handleRemoteKey("back", true);
      return;
    }

    if (event.key === "Backspace" && !isInInput) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (kind === "keyboard" || kind === "pinpad") {
        handleRemoteKey("Backspace", true);
      } else {
        handleRemoteKey("back", true);
      }
      return;
    }

    if (event.key === "*" && !isInInput) {
      event.preventDefault();
      event.stopImmediatePropagation();
      handleRemoteKey("options", true);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopImmediatePropagation();
      handleRemoteKey("up", true);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopImmediatePropagation();
      handleRemoteKey("down", true);
      return;
    }
    if (event.key === "ArrowLeft" && !isInInput) {
      event.preventDefault();
      event.stopImmediatePropagation();
      handleRemoteKey("left", true);
      return;
    }
    if (event.key === "ArrowRight" && !isInInput) {
      event.preventDefault();
      event.stopImmediatePropagation();
      handleRemoteKey("right", true);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopImmediatePropagation();
      handleRemoteKey("OK", true);
      return;
    }

    if (
      !isInInput &&
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const buttons = collectButtons(dialog);
      const focusables = collectFocusableItems(dialog, kind, buttons);
      const session = sessions.get(top.modal.ref);
      const focused = session ? focusables[session.focusedItemIndex] : focusables[0];
      if (focused?.kind === "keyboard") {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleRemoteKey(`Lit_${encodeURIComponent(event.key)}`, true);
      }
    }
  };

  const attachKeyListener = () => {
    if (keyListenerAttached || !win) {
      return;
    }
    // Capture phase ensures active modal dialogs consume navigation keys before the underlying app bridge.
    win.addEventListener("keydown", onKeyDown, true);
    keyListenerAttached = true;
  };

  const detachKeyListener = () => {
    if (!keyListenerAttached || !win) {
      return;
    }
    win.removeEventListener("keydown", onKeyDown, true);
    keyListenerAttached = false;
  };

  const applyVoiceInputToActiveDialog = (params: VoiceInputParams): boolean => {
    const top = getTopModalEntry();
    if (!top) {
      return false;
    }
    const { modal, dialog } = top;
    const kind = getDialogKind(dialog.tag);
    const buttons = collectButtons(dialog);
    const focusables = collectFocusableItems(dialog, kind, buttons);
    const session = getOrCreateSession(modal, dialog, kind, focusables);
    const kbEntry = focusables.find((f): f is KeyboardFocusEntry => f.kind === "keyboard");
    if (!kbEntry) {
      return false;
    }
    const kb = getOrCreateKeyboardState(session, kbEntry, dialog);
    const dictationEvent = (params as VoiceInputParams & { dictation_event?: string }).dictation_event;

    const commitVoiceText = (raw: string) => {
      const targetNode = findNodeInSubtree(dialog, kbEntry.targetRef);
      let filtered = applyVoiceRegexFilter(raw, targetNode?.props.voiceInputRegexFilter);
      if (kbEntry.layoutType === "pinpad" || dialog.props.keyboardDomain === "numeric") {
        filtered = filtered.replace(/[^0-9]/g, "");
      }
      const clamped = filtered.slice(0, kbEntry.maxLength);
      updateKeyboardText(kbEntry, kb, dialog, clamped, clamped.length);
    };

    if (params.command === "dictation" && dictationEvent) {
      if (dictationEvent === "start") {
        kb.isDictating = true;
        renderOverlay();
        return true;
      }
      if (dictationEvent === "text" && typeof params.text === "string") {
        commitVoiceText(params.text);
        renderOverlay();
        return true;
      }
      if (dictationEvent === "end") {
        kb.isDictating = false;
        renderOverlay();
        return true;
      }
    }

    if (typeof params.text === "string") {
      commitVoiceText(params.text);
      renderOverlay();
      return true;
    }

    return false;
  };

  const unsubscribeVoice = subscribeRuntimeVoiceInput(applyVoiceInputToActiveDialog);

  return {
    syncModalNode: (modalNode) => {
      activeModals.set(modalNode.ref, modalNode);
      const nextDialogRef =
        modalNode.props.dialog && typeof modalNode.props.dialog === "object" && "ref" in modalNode.props.dialog
          ? (modalNode.props.dialog as DialogTreeNode).ref
          : null;
      const nextOpen = modalNode.props.open !== false && modalNode.props.mounted === true;
      const prevDialogRef = lastModalDialogRef.get(modalNode.ref);
      const prevOpen = lastModalOpenProp.get(modalNode.ref) ?? false;

      if (nextDialogRef !== prevDialogRef || (nextOpen && !prevOpen)) {
        dismissedModals.delete(modalNode.ref);
        blockedModals.delete(modalNode.ref);
      }
      if (!nextOpen && prevOpen && presentedModals.has(modalNode.ref)) {
        const prevDialog = modalNode.props.dialog as DialogTreeNode | null | undefined;
        presentedModals.delete(modalNode.ref);
        sessions.delete(modalNode.ref);
        if (prevDialog && typeof prevDialog === "object" && "ref" in prevDialog) {
          dispatchFieldChange(prevDialog.ref, "wasClosed", null);
        }
        dispatchFieldChange(modalNode.ref, "wasClosed", true);
      }

      lastModalDialogRef.set(modalNode.ref, nextDialogRef);
      lastModalOpenProp.set(modalNode.ref, nextOpen);
      renderOverlay();
    },

    removeModalNode: (modalNode) => {
      if (presentedModals.has(modalNode.ref)) {
        const dialog = modalNode.props.dialog as DialogTreeNode | null | undefined;
        presentedModals.delete(modalNode.ref);
        if (dialog && typeof dialog === "object" && "ref" in dialog) {
          dispatchFieldChange(dialog.ref, "wasClosed", null);
        }
      }
      activeModals.delete(modalNode.ref);
      dismissedModals.delete(modalNode.ref);
      blockedModals.delete(modalNode.ref);
      lastModalDialogRef.delete(modalNode.ref);
      lastModalOpenProp.delete(modalNode.ref);
      sessions.delete(modalNode.ref);
      renderOverlay();
    },

    notifyDialogPropWritten: (node, propName, value) => {
      if (propName === "close" && isDialogNodeTag(node.tag)) {
        // Hardware-verified on Roku OS 16.0.4: writing ANY value (true or false)
        // to `dialog.close` dismisses the active dialog and emits `wasClosed`.
        for (const modal of activeModals.values()) {
          const dlg = resolveEffectiveDialog(modal);
          if (dlg && dlg.ref === node.ref) {
            closeCurrentDialog(modal, dlg);
            return;
          }
        }
        return;
      }

      if (propName === "text" || propName === "pin") {
        for (const [modalRef, session] of sessions.entries()) {
          const kb = session.keyboards.get(node.ref);
          if (kb && typeof value === "string" && value !== kb.text) {
            kb.text = value;
            kb.cursorPosition = value.length;
            const modal = activeModals.get(modalRef);
            if (modal) {
              renderOverlay();
            }
          }
        }
      }

      if (propName === "iconStatus" && typeof value === "boolean") {
        for (const session of sessions.values()) {
          if (session.actionCardStatuses.has(node.ref)) {
            session.actionCardStatuses.set(node.ref, value);
          }
        }
      }

      if (propName === "focusButton" && typeof value === "number") {
        const top = getTopModalEntry();
        if (top && top.dialog.ref === node.ref) {
          const kind = getDialogKind(top.dialog.tag);
          const buttons = collectButtons(top.dialog);
          const focusables = collectFocusableItems(top.dialog, kind, buttons);
          const session = getOrCreateSession(top.modal, top.dialog, kind, focusables);
          const idx = focusables.findIndex((f) => f.kind === "button" && f.buttonIndex === value);
          if (idx >= 0) {
            session.focusedItemIndex = idx;
            emitButtonFocusedIfNeeded(top.dialog, session, focusables);
            renderOverlay();
          }
        }
      }
    },

    handleRemoteKey,

    setStageSize: (width) => {
      stageWidth = width;
      if (getTopModalEntry()) {
        renderOverlay();
      }
    },

    isModalOpen: () => getTopModalEntry() !== null,

    dispose: () => {
      unsubscribeVoice();
      detachKeyListener();
      activeModals.clear();
      dismissedModals.clear();
      presentedModals.clear();
      blockedModals.clear();
      lastModalDialogRef.clear();
      lastModalOpenProp.clear();
      sessions.clear();
      layer.remove();
      notifyModalState(false);
    },
  };
}
