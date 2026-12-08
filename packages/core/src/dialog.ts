import { parseRsgColor } from "./color";

export interface DialogTreeNode {
  ref: object;
  tag: string;
  props: Record<string, unknown>;
  children: DialogTreeNode[];
}

export type DialogFieldDispatcher = (nodeRef: object, fieldName: string, value: unknown) => boolean;

export interface DialogManagerOptions {
  stage: HTMLElement;
  dispatchFieldChange: DialogFieldDispatcher;
  onModalOpenChange?: (isOpen: boolean) => void;
}

export interface DialogManager {
  syncModalNode: (modalNode: DialogTreeNode) => void;
  removeModalNode: (modalNode: DialogTreeNode) => void;
  isModalOpen: () => boolean;
  dispose: () => void;
}

interface PaletteColors {
  background: string;
  text: string;
  secondaryText: string;
  focusBg: string;
  focusText: string;
}

const DEFAULT_PALETTE: PaletteColors = {
  background: "#4A4A52",
  text: "#FFFFFF",
  secondaryText: "#D4D4D8",
  focusBg: "#FFFFFF",
  focusText: "#18181B",
};

function readPalette(dialogNode: DialogTreeNode): PaletteColors {
  const paletteNode = dialogNode.children.find((c) => c.tag === "rsgPalette");
  const colors = paletteNode?.props.colors as Record<string, unknown> | undefined;
  if (!colors) {
    return DEFAULT_PALETTE;
  }
  return {
    background: parseRsgColor(colors.dialogBackgroundColor as string) ?? DEFAULT_PALETTE.background,
    text: parseRsgColor(colors.dialogTextColor as string) ?? DEFAULT_PALETTE.text,
    secondaryText: parseRsgColor(colors.dialogSecondaryTextColor as string) ?? DEFAULT_PALETTE.secondaryText,
    focusBg: parseRsgColor(colors.dialogFocusColor as string) ?? DEFAULT_PALETTE.focusBg,
    focusText: parseRsgColor(colors.dialogFocusItemColor as string) ?? DEFAULT_PALETTE.focusText,
  };
}

function collectStandardDialogParts(dialogNode: DialogTreeNode) {
  let title = typeof dialogNode.props.title === "string" ? dialogNode.props.title : "";
  let subtitle = "";
  const bodyLines: string[] = [];
  const buttons: Array<{ id: string; text: string }> = [];

  if (Array.isArray(dialogNode.props.message)) {
    for (const line of dialogNode.props.message) {
      if (typeof line === "string") bodyLines.push(line);
    }
  } else if (typeof dialogNode.props.message === "string" && dialogNode.props.message) {
    bodyLines.push(dialogNode.props.message);
  }

  if (Array.isArray(dialogNode.props.buttons)) {
    for (const label of dialogNode.props.buttons) {
      if (typeof label === "string") buttons.push({ id: "", text: label });
    }
  }

  const walk = (node: DialogTreeNode) => {
    if (node.tag === "stdDlgTitleArea") {
      if (typeof node.props.primaryTitle === "string") title = node.props.primaryTitle;
      if (typeof node.props.secondaryTitle === "string") subtitle = node.props.secondaryTitle;
    } else if (node.tag === "stdDlgTextItem" || node.tag === "stdDlgMultiStyleTextItem") {
      if (typeof node.props.text === "string" && node.props.text) {
        bodyLines.push(node.props.text);
      }
    } else if (node.tag === "stdDlgBulletTextItem") {
      const items = Array.isArray(node.props.bulletText) ? node.props.bulletText : [];
      for (const item of items) {
        if (typeof item === "string") bodyLines.push(`• ${item}`);
      }
    } else if (node.tag === "stdDlgButton") {
      buttons.push({
        id: typeof node.props.id === "string" ? node.props.id : "",
        text: typeof node.props.text === "string" ? node.props.text : "",
      });
    }
    for (const child of node.children) {
      walk(child);
    }
  };

  for (const child of dialogNode.children) {
    walk(child);
  }

  return { title, subtitle, bodyLines, buttons };
}

export function createDialogManager(options: DialogManagerOptions): DialogManager {
  const { stage, dispatchFieldChange, onModalOpenChange } = options;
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
  let currentModalRef: object | null = null;
  let focusedButtonIndex = 0;
  let currentInputValue = "";
  let wasOpen = false;
  let keyListenerAttached = false;

  const notifyModalState = (isOpen: boolean) => {
    if (isOpen !== wasOpen) {
      wasOpen = isOpen;
      onModalOpenChange?.(isOpen);
    }
  };

  const getTopModal = (): DialogTreeNode | null => {
    let last: DialogTreeNode | null = null;
    for (const modal of activeModals.values()) {
      const dialog = modal.props.dialog as DialogTreeNode | null | undefined;
      if (modal.props.mounted === true && modal.props.open !== false && dialog && typeof dialog === "object") {
        last = modal;
      }
    }
    return last;
  };

  const closeCurrentDialog = (modal: DialogTreeNode, dialog: DialogTreeNode) => {
    dispatchFieldChange(dialog.ref, "wasClosed", true);
    dispatchFieldChange(modal.ref, "wasClosed", true);
  };

  const renderOverlay = () => {
    const modal = getTopModal();
    if (!modal) {
      currentModalRef = null;
      layer.style.display = "none";
      layer.innerHTML = "";
      detachKeyListener();
      notifyModalState(false);
      return;
    }

    const dialog = modal.props.dialog as DialogTreeNode;
    const isKeyboard = dialog.tag === "standardKeyboardDialogExt" || dialog.tag === "standardKeyboardDialog";
    const { title, subtitle, bodyLines, buttons } = collectStandardDialogParts(dialog);
    const palette = readPalette(dialog);

    if (currentModalRef !== modal.ref) {
      currentModalRef = modal.ref;
      const initialFocusId =
        typeof modal.props.initialFocusId === "string" ? modal.props.initialFocusId : "";
      const initialIdx = initialFocusId
        ? buttons.findIndex((b) => b.id === initialFocusId)
        : 0;
      focusedButtonIndex = initialIdx >= 0 ? initialIdx : 0;
      currentInputValue = typeof dialog.props.text === "string" ? dialog.props.text : "";
    }

    if (buttons.length > 0) {
      focusedButtonIndex = Math.max(0, Math.min(focusedButtonIndex, buttons.length - 1));
    }

    layer.style.display = "flex";
    layer.innerHTML = "";

    const card = doc.createElement("div");
    card.dataset.rsgDialog = dialog.tag;
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    Object.assign(card.style, {
      width: isKeyboard ? "1120px" : "1040px",
      padding: "56px 92px 64px",
      backgroundColor: palette.background,
      borderRadius: "10px",
      boxShadow: "0 24px 80px rgba(0, 0, 0, 0.55)",
      color: palette.text,
      fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      display: "flex",
      flexDirection: "column",
      gap: "24px",
      boxSizing: "border-box",
    });

    if (title) {
      const h = doc.createElement("div");
      h.dataset.rsgDialogTitle = "";
      h.textContent = title;
      Object.assign(h.style, {
        fontSize: "48px",
        fontWeight: "400",
        lineHeight: "1.2",
        color: palette.text,
      });
      card.appendChild(h);
    }

    if (subtitle) {
      const sub = doc.createElement("div");
      sub.textContent = subtitle;
      Object.assign(sub.style, {
        fontSize: "28px",
        color: palette.secondaryText,
      });
      card.appendChild(sub);
    }

    for (const line of bodyLines) {
      const p = doc.createElement("div");
      p.textContent = line;
      Object.assign(p.style, {
        fontSize: "34px",
        lineHeight: "1.35",
        color: palette.text,
      });
      card.appendChild(p);
    }

    if (isKeyboard) {
      const input = doc.createElement("input");
      input.type = dialog.props.keyboardDomain === "password" ? "password" : "text";
      input.value = currentInputValue;
      input.dataset.rsgDialogInput = "";
      Object.assign(input.style, {
        width: "100%",
        padding: "18px 24px",
        fontSize: "34px",
        borderRadius: "8px",
        border: "2px solid rgba(255,255,255,0.45)",
        backgroundColor: "rgba(0,0,0,0.35)",
        color: palette.text,
        outline: "none",
        boxSizing: "border-box",
      });
      input.addEventListener("input", () => {
        currentInputValue = input.value;
        dispatchFieldChange(dialog.ref, "text", currentInputValue);
      });
      card.appendChild(input);
    }

    if (buttons.length > 0) {
      const btnArea = doc.createElement("div");
      btnArea.dataset.rsgDialogButtons = "";
      Object.assign(btnArea.style, {
        display: "flex",
        flexDirection: isKeyboard ? "row" : "column",
        gap: "12px",
        marginTop: "16px",
      });

      buttons.forEach((btn, idx) => {
        const btnEl = doc.createElement("button");
        btnEl.type = "button";
        btnEl.dataset.rsgDialogButton = String(idx);
        if (idx === focusedButtonIndex) {
          btnEl.dataset.rsgFocused = "true";
        }
        btnEl.textContent = btn.text;
        const focused = idx === focusedButtonIndex;
        Object.assign(btnEl.style, {
          width: isKeyboard ? "auto" : "100%",
          minWidth: isKeyboard ? "220px" : "0",
          padding: "18px 28px",
          textAlign: isKeyboard ? "center" : "left",
          fontSize: "36px",
          fontWeight: focused ? "700" : "400",
          color: focused ? palette.focusText : palette.text,
          backgroundColor: focused ? palette.focusBg : "transparent",
          border: "none",
          borderRadius: "8px",
          cursor: "pointer",
          outline: "none",
        });
        btnEl.addEventListener("click", () => {
          focusedButtonIndex = idx;
          dispatchFieldChange(dialog.ref, "buttonSelected", idx);
          closeCurrentDialog(modal, dialog);
        });
        btnArea.appendChild(btnEl);
      });

      card.appendChild(btnArea);
    }

    layer.appendChild(card);
    attachKeyListener();
    notifyModalState(true);
  };

  const onKeyDown = (rawEvent: Event) => {
    const modal = getTopModal();
    if (!modal) {
      return;
    }
    const event = rawEvent as KeyboardEvent;
    const dialog = modal.props.dialog as DialogTreeNode;
    const isKeyboard = dialog.tag === "standardKeyboardDialogExt" || dialog.tag === "standardKeyboardDialog";
    const { buttons } = collectStandardDialogParts(dialog);

    if (event.key === "Escape" || (!isKeyboard && event.key === "Backspace")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeCurrentDialog(modal, dialog);
      return;
    }

    if (buttons.length === 0) {
      return;
    }

    const prevKey = isKeyboard ? "ArrowLeft" : "ArrowUp";
    const nextKey = isKeyboard ? "ArrowRight" : "ArrowDown";

    if (event.key === prevKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      focusedButtonIndex = Math.max(0, focusedButtonIndex - 1);
      renderOverlay();
    } else if (event.key === nextKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      focusedButtonIndex = Math.min(buttons.length - 1, focusedButtonIndex + 1);
      renderOverlay();
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchFieldChange(dialog.ref, "buttonSelected", focusedButtonIndex);
      closeCurrentDialog(modal, dialog);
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

  return {
    syncModalNode: (modalNode) => {
      activeModals.set(modalNode.ref, modalNode);
      renderOverlay();
    },
    removeModalNode: (modalNode) => {
      activeModals.delete(modalNode.ref);
      renderOverlay();
    },
    isModalOpen: () => getTopModal() !== null,
    dispose: () => {
      detachKeyListener();
      activeModals.clear();
      layer.remove();
      notifyModalState(false);
    },
  };
}
