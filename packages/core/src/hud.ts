import {
  GraphicsPlatform,
  RemoteKey,
  type DeviceInfo,
  type RemoteKeyName,
} from "@roku-sdk/interfaces";

import type { KeyboardFocusBridge } from "./input/focusBridge";
import { measureNodeInStage } from "./layoutGroup";
import type { HostNode } from "./nodes";
import { getRuntimeDeviceInfo, updateRuntimeDeviceInfo } from "./runtime/shims";
import type { StageHandle } from "./stage";
import type { DomTreeHost } from "./treeApi";

export interface DeviceProfilePreset {
  id: string;
  label: string;
  deviceInfo: Partial<DeviceInfo>;
}

export const DEFAULT_DEVICE_PROFILES: DeviceProfilePreset[] = [
  {
    id: "os16-opengl",
    label: "OS 16 · FHD · OpenGL",
    deviceInfo: {
      model: "RSG-WEB-FHD",
      modelDisplayName: "RSG Web Preview (1080p)",
      videoMode: "1080p",
      graphicsPlatform: GraphicsPlatform.OpenGL,
      osVersion: { major: "16", minor: "0", revision: "0", build: "0000" },
    },
  },
  {
    id: "os15-opengl",
    label: "OS 15 · FHD · OpenGL",
    deviceInfo: {
      model: "RSG-WEB-OS15",
      modelDisplayName: "RSG Web Preview (OS 15)",
      videoMode: "1080p",
      graphicsPlatform: GraphicsPlatform.OpenGL,
      osVersion: { major: "15", minor: "0", revision: "0", build: "0000" },
    },
  },
  {
    id: "pre16-directfb",
    label: "Pre-16 · HD · Non-OpenGL",
    deviceInfo: {
      model: "RSG-WEB-DFB",
      modelDisplayName: "RSG Web Preview (Non-OpenGL)",
      videoMode: "720p",
      graphicsPlatform: GraphicsPlatform.DirectFB,
      osVersion: { major: "14", minor: "5", revision: "0", build: "0000" },
    },
  },
];

export interface DevHudOptions {
  stage: StageHandle;
  host: DomTreeHost;
  focusBridge?: KeyboardFocusBridge;
  defaultOpen?: boolean;
  defaultFocusBounds?: boolean;
  toggleKey?: string | null;
  profiles?: DeviceProfilePreset[];
  onProfileChange?: (profile: DeviceProfilePreset) => void;
}

export interface DevHudHandle {
  element: HTMLDivElement;
  isOpen: () => boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  isFocusBoundsEnabled: () => boolean;
  setFocusBoundsEnabled: (enabled: boolean) => void;
  getActiveProfileId: () => string;
  setProfile: (profileId: string) => boolean;
  refreshTree: () => void;
  destroy: () => void;
}

function findFocusedNode(node: HostNode): HostNode | null {
  if (node.focused) {
    return node;
  }
  for (const child of node.children) {
    const found = findFocusedNode(child);
    if (found) {
      return found;
    }
  }
  return null;
}

function isNodeInTree(root: HostNode, target: HostNode): boolean {
  if (root === target) {
    return true;
  }
  for (const child of root.children) {
    if (isNodeInTree(child, target)) {
      return true;
    }
  }
  return false;
}

function formatPropValue(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (value === undefined) {
    return "undefined";
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (typeof value === "object") {
    if ("tag" in value && "ref" in value && "props" in value) {
      const node = value as HostNode;
      const id = typeof node.props.id === "string" && node.props.id ? `#${node.props.id}` : "";
      return `<${node.tag}${id}>`;
    }
    try {
      return JSON.stringify(value);
    } catch {
      return "[Object]";
    }
  }
  return String(value);
}

function detectInitialProfileId(profiles: DeviceProfilePreset[]): string {
  const current = getRuntimeDeviceInfo();
  if (current) {
    const match = profiles.find(
      (p) =>
        p.deviceInfo.graphicsPlatform === current.graphicsPlatform &&
        (!p.deviceInfo.osVersion?.major ||
          p.deviceInfo.osVersion.major === current.osVersion?.major)
    );
    if (match) {
      return match.id;
    }
  }
  return profiles[0]?.id ?? "os16-opengl";
}

function createRemoteButton(
  doc: Document,
  label: string,
  key: RemoteKeyName,
  onTrigger: (key: RemoteKeyName) => void,
  disabled: boolean,
  accent = false
): HTMLButtonElement {
  const btn = doc.createElement("button");
  btn.type = "button";
  btn.tabIndex = -1;
  btn.textContent = label;
  btn.dataset.rsgHudKey = key;
  btn.disabled = disabled;
  Object.assign(btn.style, {
    padding: "6px 8px",
    borderRadius: "6px",
    border: accent ? "1px solid #38bdf8" : "1px solid rgba(148, 163, 184, 0.25)",
    background: accent ? "rgba(14, 165, 233, 0.25)" : "rgba(30, 41, 59, 0.9)",
    color: disabled ? "#64748b" : "#f1f5f9",
    fontSize: "12px",
    fontWeight: "600",
    cursor: disabled ? "not-allowed" : "pointer",
    lineHeight: "1.2",
  });
  btn.addEventListener("mousedown", (e) => e.preventDefault());
  btn.addEventListener("click", () => {
    if (!disabled) {
      onTrigger(key);
    }
  });
  return btn;
}

export function attachDevHud(options: DevHudOptions): DevHudHandle {
  const { stage, host, focusBridge } = options;
  const doc = stage.wrapper.ownerDocument;
  const win = doc.defaultView;
  const toggleKey = options.toggleKey === undefined ? "F12" : options.toggleKey;
  const profiles =
    options.profiles && options.profiles.length > 0 ? options.profiles : DEFAULT_DEVICE_PROFILES;

  let open = options.defaultOpen === true;
  let focusBoundsEnabled = options.defaultFocusBounds === true;
  let activeProfileId = detectInitialProfileId(profiles);
  let selectedNode: HostNode | null = null;
  let focusRingEl: HTMLDivElement | null = null;
  let destroyed = false;

  const hudRoot = doc.createElement("div");
  hudRoot.dataset.rsgHud = "";
  hudRoot.dataset.rsgHudOpen = String(open);
  Object.assign(hudRoot.style, {
    position: "absolute",
    inset: "0",
    pointerEvents: "none",
    zIndex: "9999",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    fontSize: "12px",
    color: "#e2e8f0",
  });

  const toggleBtn = doc.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.tabIndex = -1;
  toggleBtn.dataset.rsgHudToggle = "";
  Object.assign(toggleBtn.style, {
    position: "absolute",
    right: "14px",
    bottom: "14px",
    pointerEvents: "auto",
    padding: "6px 12px",
    borderRadius: "9999px",
    border: "1px solid rgba(148, 163, 184, 0.35)",
    background: "rgba(15, 23, 42, 0.88)",
    color: "#e2e8f0",
    fontSize: "11px",
    fontWeight: "600",
    letterSpacing: "0.02em",
    cursor: "pointer",
    boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)",
  });
  toggleBtn.addEventListener("mousedown", (e) => e.preventDefault());
  toggleBtn.addEventListener("click", () => toggle());

  const panel = doc.createElement("aside");
  panel.dataset.rsgHudPanel = "";
  Object.assign(panel.style, {
    position: "absolute",
    top: "12px",
    right: "12px",
    bottom: "52px",
    width: "340px",
    maxWidth: "calc(100% - 24px)",
    pointerEvents: "auto",
    display: open ? "flex" : "none",
    flexDirection: "column",
    gap: "10px",
    padding: "12px",
    borderRadius: "10px",
    border: "1px solid rgba(148, 163, 184, 0.25)",
    background: "rgba(15, 23, 42, 0.94)",
    boxShadow: "0 16px 40px rgba(0, 0, 0, 0.6)",
    overflow: "hidden",
    boxSizing: "border-box",
  });

  const header = doc.createElement("div");
  Object.assign(header.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottom: "1px solid rgba(148, 163, 184, 0.2)",
    paddingBottom: "8px",
  });
  const titleEl = doc.createElement("span");
  titleEl.textContent = "rsg-web Inspector";
  Object.assign(titleEl.style, { fontWeight: "700", fontSize: "13px", color: "#f8fafc" });
  header.appendChild(titleEl);
  panel.appendChild(header);

  const controlsSection = doc.createElement("div");
  Object.assign(controlsSection.style, {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  });

  const profileRow = doc.createElement("label");
  Object.assign(profileRow.style, {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    fontSize: "11px",
    color: "#94a3b8",
  });
  profileRow.textContent = "Device Profile";

  const profileSelect = doc.createElement("select");
  profileSelect.dataset.rsgHudProfile = "";
  Object.assign(profileSelect.style, {
    padding: "5px 8px",
    borderRadius: "6px",
    border: "1px solid rgba(148, 163, 184, 0.3)",
    background: "#0f172a",
    color: "#f1f5f9",
    fontSize: "12px",
  });
  for (const p of profiles) {
    const opt = doc.createElement("option");
    opt.value = p.id;
    opt.textContent = p.label;
    opt.selected = p.id === activeProfileId;
    profileSelect.appendChild(opt);
  }
  profileSelect.addEventListener("change", () => {
    setProfile(profileSelect.value);
  });
  profileRow.appendChild(profileSelect);
  controlsSection.appendChild(profileRow);

  const focusLabel = doc.createElement("label");
  Object.assign(focusLabel.style, {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    cursor: "pointer",
    fontSize: "12px",
    color: "#cbd5e1",
  });
  const focusCheckbox = doc.createElement("input");
  focusCheckbox.type = "checkbox";
  focusCheckbox.checked = focusBoundsEnabled;
  focusCheckbox.dataset.rsgHudFocusToggle = "";
  focusCheckbox.addEventListener("change", () => {
    setFocusBoundsEnabled(focusCheckbox.checked);
  });
  focusLabel.appendChild(focusCheckbox);
  focusLabel.appendChild(doc.createTextNode("Show focus bounds overlay"));
  controlsSection.appendChild(focusLabel);
  panel.appendChild(controlsSection);

  const remoteSection = doc.createElement("div");
  remoteSection.dataset.rsgHudRemote = "";
  Object.assign(remoteSection.style, {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "8px",
    borderRadius: "8px",
    background: "rgba(30, 41, 59, 0.55)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
  });

  const triggerRemoteKey = (key: RemoteKeyName) => {
    if (!focusBridge) {
      return;
    }
    focusBridge.dispatchKey(key, true);
    focusBridge.dispatchKey(key, false);
  };

  const remoteDisabled = !focusBridge;
  const dpadGrid = doc.createElement("div");
  Object.assign(dpadGrid.style, {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: "4px",
  });

  const makeSpacer = () => doc.createElement("div");
  dpadGrid.appendChild(makeSpacer());
  dpadGrid.appendChild(createRemoteButton(doc, "▲", RemoteKey.Up, triggerRemoteKey, remoteDisabled));
  dpadGrid.appendChild(makeSpacer());
  dpadGrid.appendChild(
    createRemoteButton(doc, "◀", RemoteKey.Left, triggerRemoteKey, remoteDisabled)
  );
  dpadGrid.appendChild(
    createRemoteButton(doc, "OK", RemoteKey.Select, triggerRemoteKey, remoteDisabled, true)
  );
  dpadGrid.appendChild(
    createRemoteButton(doc, "▶", RemoteKey.Right, triggerRemoteKey, remoteDisabled)
  );
  dpadGrid.appendChild(makeSpacer());
  dpadGrid.appendChild(
    createRemoteButton(doc, "▼", RemoteKey.Down, triggerRemoteKey, remoteDisabled)
  );
  dpadGrid.appendChild(makeSpacer());
  remoteSection.appendChild(dpadGrid);

  const utilRow = doc.createElement("div");
  Object.assign(utilRow.style, {
    display: "grid",
    gridTemplateColumns: "repeat(5, 1fr)",
    gap: "4px",
  });
  utilRow.appendChild(
    createRemoteButton(doc, "Back", RemoteKey.Back, triggerRemoteKey, remoteDisabled)
  );
  utilRow.appendChild(
    createRemoteButton(doc, "*", RemoteKey.Info, triggerRemoteKey, remoteDisabled)
  );
  utilRow.appendChild(
    createRemoteButton(doc, "↺", RemoteKey.InstantReplay, triggerRemoteKey, remoteDisabled)
  );
  utilRow.appendChild(
    createRemoteButton(doc, "⏯", RemoteKey.Play, triggerRemoteKey, remoteDisabled)
  );
  utilRow.appendChild(createRemoteButton(doc, "-", "Lit_-", triggerRemoteKey, remoteDisabled));
  remoteSection.appendChild(utilRow);
  panel.appendChild(remoteSection);

  const treeTitle = doc.createElement("div");
  treeTitle.textContent = "SceneGraph Tree";
  Object.assign(treeTitle.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });
  panel.appendChild(treeTitle);

  const treeList = doc.createElement("div");
  treeList.dataset.rsgHudTree = "";
  Object.assign(treeList.style, {
    flex: "1 1 0",
    minHeight: "100px",
    overflowY: "auto",
    padding: "6px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.7)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
  });
  panel.appendChild(treeList);

  const propsBox = doc.createElement("pre");
  propsBox.dataset.rsgHudProps = "";
  Object.assign(propsBox.style, {
    margin: "0",
    maxHeight: "130px",
    overflowY: "auto",
    padding: "8px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.85)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
    fontSize: "11px",
    lineHeight: "1.35",
    color: "#cbd5e1",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  });
  panel.appendChild(propsBox);

  hudRoot.appendChild(panel);
  hudRoot.appendChild(toggleBtn);
  stage.wrapper.appendChild(hudRoot);

  const updateToggleLabel = () => {
    const keySuffix = toggleKey ? ` (${toggleKey})` : "";
    toggleBtn.textContent = open ? `Hide HUD${keySuffix}` : `RSG HUD${keySuffix}`;
    hudRoot.dataset.rsgHudOpen = String(open);
    panel.style.display = open ? "flex" : "none";
  };

  const renderFocusRing = () => {
    if (!focusBoundsEnabled) {
      focusRingEl?.remove();
      focusRingEl = null;
      return;
    }

    const focused = findFocusedNode(host.rootNode);
    if (!focused) {
      focusRingEl?.remove();
      focusRingEl = null;
      return;
    }

    const rect = measureNodeInStage(focused);
    if (!focusRingEl) {
      focusRingEl = doc.createElement("div");
      focusRingEl.dataset.rsgHudFocusRing = "";
      Object.assign(focusRingEl.style, {
        position: "absolute",
        pointerEvents: "none",
        border: "2px solid #38bdf8",
        boxShadow: "0 0 0 2px rgba(56, 189, 248, 0.25)",
        boxSizing: "border-box",
        zIndex: "9998",
      });
      stage.stage.appendChild(focusRingEl);
    }

    const idText = typeof focused.props.id === "string" && focused.props.id ? `#${focused.props.id}` : "";
    focusRingEl.dataset.rsgHudFocusedId =
      typeof focused.props.id === "string" ? focused.props.id : "";
    Object.assign(focusRingEl.style, {
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    focusRingEl.textContent = `${focused.tag}${idText} (${Math.round(rect.width)}×${Math.round(rect.height)})`;
    Object.assign(focusRingEl.style, {
      fontSize: "14px",
      color: "#38bdf8",
      fontFamily: "ui-monospace, monospace",
      fontWeight: "700",
      textShadow: "0 1px 3px #000",
    });
  };

  const renderProps = (target: HostNode | null) => {
    if (!target) {
      propsBox.textContent = "Select a node to inspect props.";
      return;
    }
    const id = typeof target.props.id === "string" && target.props.id ? `#${target.props.id}` : "";
    const lines: string[] = [`<${target.tag}${id}>${target.focused ? " [FOCUSED]" : ""}`];
    const entries = Object.entries(target.props);
    if (entries.length === 0) {
      lines.push("  (no props)");
    } else {
      for (const [k, v] of entries) {
        lines.push(`  ${k}: ${formatPropValue(v)}`);
      }
    }
    propsBox.textContent = lines.join("\n");
  };

  const renderTree = () => {
    treeList.innerHTML = "";
    if (selectedNode && !isNodeInTree(host.rootNode, selectedNode)) {
      selectedNode = null;
    }

    const focused = findFocusedNode(host.rootNode);
    const activeInspectNode = selectedNode ?? focused;

    const appendRows = (node: HostNode, depth: number) => {
      const row = doc.createElement("div");
      const id = typeof node.props.id === "string" ? node.props.id : "";
      row.dataset.rsgHudNode = "";
      row.dataset.rsgHudNodeTag = node.tag;
      if (id) {
        row.dataset.rsgHudNodeId = id;
      }
      row.dataset.rsgHudNodeFocused = String(node.focused);

      const isSelected = node === activeInspectNode;
      Object.assign(row.style, {
        padding: "2px 6px",
        paddingLeft: `${6 + depth * 12}px`,
        borderRadius: "4px",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        gap: "6px",
        background: node.focused
          ? "rgba(56, 189, 248, 0.22)"
          : isSelected
            ? "rgba(148, 163, 184, 0.18)"
            : "transparent",
        color: node.props.visible === false ? "#64748b" : node.isMetadata ? "#a78bfa" : "#e2e8f0",
      });

      const labelSpan = doc.createElement("span");
      labelSpan.textContent = id ? `<${node.tag}> #${id}` : `<${node.tag}>`;
      row.appendChild(labelSpan);

      if (node.focused) {
        const badge = doc.createElement("span");
        badge.textContent = "FOCUSED";
        Object.assign(badge.style, {
          fontSize: "9px",
          padding: "1px 4px",
          borderRadius: "3px",
          background: "#0284c7",
          color: "#ffffff",
          fontWeight: "700",
        });
        row.appendChild(badge);
      }

      row.addEventListener("click", () => {
        selectedNode = node;
        renderTree();
      });

      treeList.appendChild(row);
      for (const child of node.children) {
        appendRows(child, depth + 1);
      }
    };

    for (const child of host.rootNode.children) {
      appendRows(child, 0);
    }

    renderProps(activeInspectNode);
  };

  const refreshTree = () => {
    if (destroyed) {
      return;
    }
    renderFocusRing();
    if (open) {
      renderTree();
    }
  };

  const setOpen = (next: boolean) => {
    open = next;
    updateToggleLabel();
    if (open) {
      renderTree();
    }
  };

  const toggle = () => {
    setOpen(!open);
  };

  const setFocusBoundsEnabled = (enabled: boolean) => {
    focusBoundsEnabled = enabled;
    focusCheckbox.checked = enabled;
    renderFocusRing();
  };

  const setProfile = (profileId: string): boolean => {
    const profile = profiles.find((p) => p.id === profileId);
    if (!profile) {
      return false;
    }
    activeProfileId = profile.id;
    profileSelect.value = profile.id;
    updateRuntimeDeviceInfo(profile.deviceInfo);
    host.resyncAll();
    options.onProfileChange?.(profile);
    refreshTree();
    return true;
  };

  const onWindowKeyDown = (event: KeyboardEvent) => {
    if (toggleKey && event.key === toggleKey) {
      event.preventDefault();
      toggle();
    }
  };

  if (win && toggleKey) {
    win.addEventListener("keydown", onWindowKeyDown);
  }

  const unsubscribeCommit = host.onCommit(() => {
    refreshTree();
  });

  updateToggleLabel();
  refreshTree();

  return {
    element: hudRoot,
    isOpen: () => open,
    setOpen,
    toggle,
    isFocusBoundsEnabled: () => focusBoundsEnabled,
    setFocusBoundsEnabled,
    getActiveProfileId: () => activeProfileId,
    setProfile,
    refreshTree,
    destroy: () => {
      if (destroyed) {
        return;
      }
      destroyed = true;
      unsubscribeCommit();
      if (win && toggleKey) {
        win.removeEventListener("keydown", onWindowKeyDown);
      }
      focusRingEl?.remove();
      focusRingEl = null;
      hudRoot.remove();
    },
  };
}
