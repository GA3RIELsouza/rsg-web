import { DEFAULT_KEY_MAP, type KeyboardFocusBridge } from "../input/focusBridge.js";

export interface ShortcutEntry {
  keys: string;
  action: string;
}

export interface ShortcutsSectionHandle {
  element: HTMLDivElement;
  isOpen: () => boolean;
  setOpen: (open: boolean) => void;
}

const KEY_DISPLAY_NAMES: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  " ": "Space",
  Escape: "Esc",
};

function formatDesktopKey(key: string): string {
  return KEY_DISPLAY_NAMES[key] ?? key;
}

export function buildShortcutEntries(
  focusBridge: KeyboardFocusBridge | undefined,
  toggleKey: string | null
): ShortcutEntry[] {
  const keyMap = focusBridge ? focusBridge.getKeyMap() : DEFAULT_KEY_MAP;
  const grouped = new Map<string, string[]>();

  for (const [desktopKey, remoteKey] of Object.entries(keyMap)) {
    if (!remoteKey) {
      continue;
    }
    const label = formatDesktopKey(desktopKey);
    const list = grouped.get(remoteKey) ?? [];
    if (!list.includes(label)) {
      list.push(label);
    }
    grouped.set(remoteKey, list);
  }

  const entries: ShortcutEntry[] = [];
  for (const [remoteKey, desktopKeys] of grouped.entries()) {
    entries.push({
      keys: desktopKeys.join(" / "),
      action: remoteKey,
    });
  }

  if (toggleKey) {
    entries.push({ keys: toggleKey, action: "Toggle Dev HUD" });
  }
  entries.push({ keys: "Esc", action: "Cancel Node Picker" });

  return entries;
}

export function createShortcutsSection(
  doc: Document,
  options: {
    focusBridge?: KeyboardFocusBridge;
    toggleKey: string | null;
  }
): ShortcutsSectionHandle {
  let open = false;

  const container = doc.createElement("div");
  container.dataset.rsgHudShortcuts = "";
  container.dataset.rsgHudShortcutsOpen = "false";
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    borderTop: "1px solid rgba(148, 163, 184, 0.16)",
    paddingTop: "6px",
  });

  const toggleBtn = doc.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.tabIndex = -1;
  toggleBtn.dataset.rsgHudShortcutsToggle = "";
  toggleBtn.setAttribute("aria-expanded", "false");
  Object.assign(toggleBtn.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    padding: "2px 4px",
    border: "none",
    background: "transparent",
    color: "#94a3b8",
    fontSize: "11px",
    fontWeight: "600",
    cursor: "pointer",
    textAlign: "left",
  });
  toggleBtn.addEventListener("mousedown", (e) => e.preventDefault());

  const list = doc.createElement("div");
  list.dataset.rsgHudShortcutsList = "";
  Object.assign(list.style, {
    display: "none",
    gridTemplateColumns: "1fr auto",
    gap: "3px 8px",
    padding: "6px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.72)",
    border: "1px solid rgba(148, 163, 184, 0.14)",
    fontSize: "10px",
    maxHeight: "120px",
    overflowY: "auto",
  });

  const entries = buildShortcutEntries(options.focusBridge, options.toggleKey);
  for (const entry of entries) {
    const keyEl = doc.createElement("span");
    keyEl.dataset.rsgHudShortcutKeys = entry.keys;
    keyEl.textContent = entry.keys;
    Object.assign(keyEl.style, {
      color: "#7dd3fc",
      fontWeight: "600",
    });

    const actionEl = doc.createElement("span");
    actionEl.dataset.rsgHudShortcutAction = entry.action;
    actionEl.textContent = entry.action;
    Object.assign(actionEl.style, {
      color: "#cbd5e1",
      textAlign: "right",
    });

    list.appendChild(keyEl);
    list.appendChild(actionEl);
  }

  const updateUi = () => {
    container.dataset.rsgHudShortcutsOpen = String(open);
    toggleBtn.setAttribute("aria-expanded", String(open));
    toggleBtn.textContent = open ? "▾ Keyboard Shortcuts" : "▸ Keyboard Shortcuts";
    list.style.display = open ? "grid" : "none";
  };

  const setOpen = (next: boolean) => {
    open = next;
    updateUi();
  };

  toggleBtn.addEventListener("click", () => {
    setOpen(!open);
  });

  container.appendChild(toggleBtn);
  container.appendChild(list);
  updateUi();

  return {
    element: container,
    isOpen: () => open,
    setOpen,
  };
}
