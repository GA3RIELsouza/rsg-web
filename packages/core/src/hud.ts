import {
  GraphicsPlatform,
  RemoteKey,
  type DeviceInfo,
  type RemoteKeyName,
} from "@roku-sdk/interfaces";

import { createDeepLinkSection } from "./hud/deepLinkSection.js";
import { createDiagnosticsTab } from "./hud/diagnosticsTab.js";
import { createFocusTab } from "./hud/focusTab.js";
import { createInspectorTab } from "./hud/inspectorTab.js";
import { createRegistryTab } from "./hud/registryTab.js";
import { createSafeAreaOverlay } from "./hud/safeAreaOverlay.js";
import { createShortcutsSection } from "./hud/shortcuts.js";
import { findFocusedNode, isNodeInTree } from "./hud/utils.js";
import type { KeyboardFocusBridge } from "./input/focusBridge.js";
import { measureNodeInStage } from "./layoutGroup.js";
import type { HostNode } from "./nodes.js";
import {
  getRuntimeDeviceInfo,
  updateRuntimeDeviceInfo,
  updateRuntimeResolution,
} from "./runtime/shims.js";
import {
  downloadStageScreenshot,
  type StageScreenshotDownloadResult,
} from "./screenshot.js";
import {
  DEFAULT_STAGE_HEIGHT,
  DEFAULT_STAGE_WIDTH,
  HD_STAGE_HEIGHT,
  HD_STAGE_WIDTH,
  type StageHandle,
} from "./stage.js";
import type { DomTreeHost } from "./treeApi.js";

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

export type StageResolutionPreset = "1080p" | "720p";

export type DevHudTab = "inspector" | "focus" | "registry" | "diagnostics";

export interface DevHudResolution {
  width: number;
  height: number;
  mode: string;
}

export interface DevHudStateSnapshot {
  isOpen: boolean;
  resolution: { width: number; height: number };
  activeProfileId: string;
  focusBoundsEnabled: boolean;
  safeAreaGuidesEnabled?: boolean;
  activeTab?: DevHudTab;
}

export interface DevHudOptions {
  stage: StageHandle;
  host: DomTreeHost;
  focusBridge?: KeyboardFocusBridge;
  defaultOpen?: boolean;
  defaultFocusBounds?: boolean;
  defaultSafeAreaGuides?: boolean;
  defaultTab?: DevHudTab;
  /** Optional saved HUD state snapshot to restore immediately (used across HMR remounts). */
  initialState?: Partial<DevHudStateSnapshot>;
  toggleKey?: string | null;
  profiles?: DeviceProfilePreset[];
  onProfileChange?: (profile: DeviceProfilePreset) => void;
  onResolutionChange?: (resolution: DevHudResolution) => void;
  onLaunchParams?: (params: Record<string, string>) => void;
  onInputParams?: (params: Record<string, string>) => void;
  onScreenshot?: (result: StageScreenshotDownloadResult) => void;
}

export interface DevHudHandle {
  element: HTMLDivElement;
  isOpen: () => boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  getActiveTab: () => DevHudTab;
  setActiveTab: (tab: DevHudTab) => void;
  isFocusBoundsEnabled: () => boolean;
  setFocusBoundsEnabled: (enabled: boolean) => void;
  isSafeAreaGuidesEnabled: () => boolean;
  setSafeAreaGuidesEnabled: (enabled: boolean) => void;
  isPickerActive: () => boolean;
  setPickerActive: (active: boolean) => void;
  getSelectedNode: () => HostNode | null;
  selectNode: (node: HostNode | null) => void;
  getResolution: () => DevHudResolution;
  setResolution: (target: StageResolutionPreset | { width: number; height: number }) => void;
  getActiveProfileId: () => string;
  setProfile: (profileId: string) => boolean;
  getState: () => DevHudStateSnapshot;
  restoreState: (state: Partial<DevHudStateSnapshot>) => void;
  refreshTree: () => void;
  destroy: () => void;
}

const REMOTE_HOLD_DELAY_MS = 350;
const REMOTE_REPEAT_INTERVAL_MS = 110;
const SCREENSHOT_FEEDBACK_MS = 1500;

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

interface RemoteButtonOptions {
  doc: Document;
  win: Window | null;
  label: string;
  key: RemoteKeyName;
  onClickTrigger: (key: RemoteKeyName) => void;
  onHoldKey?: (key: RemoteKeyName, press: boolean, repeat?: boolean) => void;
  disabled: boolean;
  accent?: boolean;
  repeatable?: boolean;
  registerCleanup?: (fn: () => void) => void;
}

function createRemoteButton(opts: RemoteButtonOptions): HTMLButtonElement {
  const {
    doc,
    win,
    label,
    key,
    onClickTrigger,
    onHoldKey,
    disabled,
    accent = false,
    repeatable = false,
    registerCleanup,
  } = opts;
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

  if (!repeatable || !onHoldKey || disabled) {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      if (!disabled) {
        onClickTrigger(key);
      }
    });
    return btn;
  }

  let holding = false;
  let suppressNextClick = false;
  let holdDelayTimer: ReturnType<typeof setTimeout> | null = null;
  let repeatIntervalTimer: ReturnType<typeof setInterval> | null = null;

  const clearTimers = () => {
    if (holdDelayTimer !== null) {
      clearTimeout(holdDelayTimer);
      holdDelayTimer = null;
    }
    if (repeatIntervalTimer !== null) {
      clearInterval(repeatIntervalTimer);
      repeatIntervalTimer = null;
    }
  };

  const onWindowRelease = () => {
    stopHold(true, false);
  };

  const onWindowBlur = () => {
    stopHold(true, true);
  };

  const detachGlobalListeners = () => {
    if (!win) {
      return;
    }
    win.removeEventListener("pointerup", onWindowRelease);
    win.removeEventListener("mouseup", onWindowRelease);
    win.removeEventListener("blur", onWindowBlur);
  };

  const stopHold = (emitRelease: boolean, clearClickSuppression: boolean) => {
    clearTimers();
    detachGlobalListeners();
    if (clearClickSuppression) {
      suppressNextClick = false;
    }
    if (!holding) {
      return;
    }
    holding = false;
    if (emitRelease) {
      onHoldKey(key, false);
    }
  };

  const startHold = (event: Event) => {
    if ("button" in event && (event as MouseEvent).button !== 0) {
      return;
    }
    event.preventDefault();
    if (holding) {
      return;
    }
    holding = true;
    suppressNextClick = true;
    onHoldKey(key, true, false);

    if (win) {
      win.addEventListener("pointerup", onWindowRelease);
      win.addEventListener("mouseup", onWindowRelease);
      win.addEventListener("blur", onWindowBlur);
    }

    holdDelayTimer = setTimeout(() => {
      holdDelayTimer = null;
      if (!holding) {
        return;
      }
      onHoldKey(key, true, true);
      repeatIntervalTimer = setInterval(() => {
        if (!holding) {
          stopHold(false, true);
          return;
        }
        onHoldKey(key, true, true);
      }, REMOTE_REPEAT_INTERVAL_MS);
    }, REMOTE_HOLD_DELAY_MS);
  };

  btn.addEventListener("pointerdown", startHold);
  btn.addEventListener("mousedown", startHold);
  btn.addEventListener("pointerup", () => stopHold(true, false));
  btn.addEventListener("mouseup", () => stopHold(true, false));
  btn.addEventListener("pointerleave", () => stopHold(true, true));
  btn.addEventListener("pointercancel", () => stopHold(true, true));
  btn.addEventListener("click", () => {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    onClickTrigger(key);
  });

  registerCleanup?.(() => {
    stopHold(false, true);
  });

  return btn;
}

function findDeepestNodeAtPoint(
  node: HostNode,
  stageX: number,
  stageY: number
): HostNode | null {
  if (node.isMetadata || !node.element || node.props.visible === false) {
    return null;
  }

  // Search children in reverse paint order so top-most overlapping nodes win.
  for (let i = node.children.length - 1; i >= 0; i--) {
    const hit = findDeepestNodeAtPoint(node.children[i], stageX, stageY);
    if (hit) {
      return hit;
    }
  }

  if (node.tag === "anchor") {
    return null;
  }

  const rect = measureNodeInStage(node);
  if (
    rect.width > 0 &&
    rect.height > 0 &&
    stageX >= rect.x &&
    stageX <= rect.x + rect.width &&
    stageY >= rect.y &&
    stageY <= rect.y + rect.height
  ) {
    return node;
  }

  return null;
}

function getResolutionMode(width: number, height: number): string {
  if (width === HD_STAGE_WIDTH && height === HD_STAGE_HEIGHT) {
    return "720p";
  }
  if (width === DEFAULT_STAGE_WIDTH && height === DEFAULT_STAGE_HEIGHT) {
    return "1080p";
  }
  return `${width}x${height}`;
}

export function attachDevHud(options: DevHudOptions): DevHudHandle {
  const { stage, host, focusBridge } = options;
  const doc = stage.wrapper.ownerDocument;
  const win = doc.defaultView;
  const toggleKey = options.toggleKey === undefined ? "F12" : options.toggleKey;
  const profiles =
    options.profiles && options.profiles.length > 0 ? options.profiles : DEFAULT_DEVICE_PROFILES;

  let open = options.defaultOpen === true;
  let activeTab: DevHudTab = options.defaultTab ?? "inspector";
  let focusBoundsEnabled = options.defaultFocusBounds === true;
  let pickerActive = false;
  let activeProfileId = detectInitialProfileId(profiles);
  let selectedNode: HostNode | null = null;
  let focusRingEl: HTMLDivElement | null = null;
  let pickHighlightEl: HTMLDivElement | null = null;
  let prevStageCursor = "";
  let screenshotFeedbackTimer: ReturnType<typeof setTimeout> | null = null;
  const remoteHoldCleanups = new Set<() => void>();
  let destroyed = false;
  let ownsHostAttachment = false;
  if (focusBridge && !focusBridge.getHost()) {
    focusBridge.attachHost(host);
    ownsHostAttachment = true;
  }

  const safeAreaOverlay = createSafeAreaOverlay(stage, options.defaultSafeAreaGuides === true);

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
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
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
  const toggleLabelSpan = doc.createElement("span");
  const toggleWarningBadge = doc.createElement("span");
  toggleWarningBadge.dataset.rsgHudToggleBadge = "";
  Object.assign(toggleWarningBadge.style, {
    display: "none",
    alignItems: "center",
    justifyContent: "center",
    minWidth: "16px",
    height: "16px",
    padding: "0 5px",
    borderRadius: "9999px",
    fontSize: "10px",
    fontWeight: "700",
    lineHeight: "1",
  });
  toggleBtn.appendChild(toggleLabelSpan);
  toggleBtn.appendChild(toggleWarningBadge);
  toggleBtn.addEventListener("mousedown", (e) => e.preventDefault());
  toggleBtn.addEventListener("click", () => toggle());

  const panel = doc.createElement("aside");
  panel.dataset.rsgHudPanel = "";
  Object.assign(panel.style, {
    position: "absolute",
    top: "12px",
    right: "12px",
    bottom: "52px",
    width: "380px",
    maxWidth: "calc(100% - 24px)",
    pointerEvents: "auto",
    display: open ? "flex" : "none",
    flexDirection: "column",
    gap: "8px",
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
    gap: "8px",
    borderBottom: "1px solid rgba(148, 163, 184, 0.2)",
    paddingBottom: "8px",
  });
  const titleEl = doc.createElement("span");
  titleEl.textContent = "rsg-web Inspector";
  Object.assign(titleEl.style, { fontWeight: "700", fontSize: "13px", color: "#f8fafc" });
  header.appendChild(titleEl);

  const commitsBadge = doc.createElement("span");
  commitsBadge.dataset.rsgHudCommits = "";
  Object.assign(commitsBadge.style, {
    fontSize: "10px",
    padding: "2px 6px",
    borderRadius: "9999px",
    border: "1px solid rgba(56, 189, 248, 0.35)",
    background: "rgba(14, 165, 233, 0.14)",
    color: "#7dd3fc",
    fontWeight: "600",
    whiteSpace: "nowrap",
  });
  header.appendChild(commitsBadge);
  panel.appendChild(header);

  const controlsSection = doc.createElement("div");
  Object.assign(controlsSection.style, {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  });

  const toolbarRow = doc.createElement("div");
  Object.assign(toolbarRow.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  });

  const resolutionGroup = doc.createElement("div");
  resolutionGroup.dataset.rsgHudResolution = "";
  Object.assign(resolutionGroup.style, {
    display: "inline-flex",
    gap: "4px",
  });

  const makeResolutionButton = (preset: StageResolutionPreset, label: string) => {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.tabIndex = -1;
    btn.textContent = label;
    btn.dataset.rsgHudRes = preset;
    Object.assign(btn.style, {
      padding: "4px 8px",
      borderRadius: "6px",
      border: "1px solid rgba(148, 163, 184, 0.3)",
      background: "rgba(30, 41, 59, 0.85)",
      color: "#cbd5e1",
      fontSize: "11px",
      fontWeight: "600",
      cursor: "pointer",
    });
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      setResolution(preset);
    });
    return btn;
  };

  const res1080Btn = makeResolutionButton("1080p", "1080p");
  const res720Btn = makeResolutionButton("720p", "720p");
  resolutionGroup.appendChild(res1080Btn);
  resolutionGroup.appendChild(res720Btn);
  toolbarRow.appendChild(resolutionGroup);

  const toolbarActions = doc.createElement("div");
  Object.assign(toolbarActions.style, {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
  });

  const pickBtn = doc.createElement("button");
  pickBtn.type = "button";
  pickBtn.tabIndex = -1;
  pickBtn.dataset.rsgHudPick = "";
  pickBtn.textContent = "Pick Node";
  Object.assign(pickBtn.style, {
    padding: "4px 8px",
    borderRadius: "6px",
    border: "1px solid rgba(148, 163, 184, 0.3)",
    background: "rgba(30, 41, 59, 0.85)",
    color: "#e2e8f0",
    fontSize: "11px",
    fontWeight: "600",
    cursor: "pointer",
  });
  pickBtn.addEventListener("mousedown", (e) => e.preventDefault());
  pickBtn.addEventListener("click", () => {
    setPickerActive(!pickerActive);
  });

  const screenshotBtn = doc.createElement("button");
  screenshotBtn.type = "button";
  screenshotBtn.tabIndex = -1;
  screenshotBtn.dataset.rsgHudScreenshot = "";
  screenshotBtn.textContent = "Save PNG";
  Object.assign(screenshotBtn.style, {
    padding: "4px 8px",
    borderRadius: "6px",
    border: "1px solid rgba(148, 163, 184, 0.3)",
    background: "rgba(30, 41, 59, 0.85)",
    color: "#e2e8f0",
    fontSize: "11px",
    fontWeight: "600",
    cursor: "pointer",
  });
  screenshotBtn.addEventListener("mousedown", (e) => e.preventDefault());
  screenshotBtn.addEventListener("click", () => {
    if (destroyed) {
      return;
    }
    const result = downloadStageScreenshot(host, stage);
    options.onScreenshot?.(result);
    screenshotBtn.textContent = "Saved!";
    screenshotBtn.dataset.rsgHudScreenshotStatus = "saved";
    screenshotBtn.style.border = "1px solid #34d399";
    screenshotBtn.style.background = "rgba(16, 185, 129, 0.25)";
    screenshotBtn.style.color = "#ecfdf5";
    if (screenshotFeedbackTimer !== null) {
      clearTimeout(screenshotFeedbackTimer);
    }
    screenshotFeedbackTimer = setTimeout(() => {
      screenshotFeedbackTimer = null;
      if (destroyed) {
        return;
      }
      screenshotBtn.textContent = "Save PNG";
      delete screenshotBtn.dataset.rsgHudScreenshotStatus;
      screenshotBtn.style.border = "1px solid rgba(148, 163, 184, 0.3)";
      screenshotBtn.style.background = "rgba(30, 41, 59, 0.85)";
      screenshotBtn.style.color = "#e2e8f0";
    }, SCREENSHOT_FEEDBACK_MS);
  });

  toolbarActions.appendChild(pickBtn);
  toolbarActions.appendChild(screenshotBtn);
  toolbarRow.appendChild(toolbarActions);
  controlsSection.appendChild(toolbarRow);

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

  const safeAreaLabel = doc.createElement("label");
  Object.assign(safeAreaLabel.style, {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    cursor: "pointer",
    fontSize: "12px",
    color: "#cbd5e1",
  });
  const safeAreaCheckbox = doc.createElement("input");
  safeAreaCheckbox.type = "checkbox";
  safeAreaCheckbox.checked = safeAreaOverlay.isEnabled();
  safeAreaCheckbox.dataset.rsgHudSafeAreaToggle = "";
  safeAreaCheckbox.addEventListener("change", () => {
    setSafeAreaGuidesEnabled(safeAreaCheckbox.checked);
  });
  safeAreaLabel.appendChild(safeAreaCheckbox);
  safeAreaLabel.appendChild(doc.createTextNode("Show TV safe-area guides (90% / 93%)"));
  controlsSection.appendChild(safeAreaLabel);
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

  const dispatchRemoteHoldKey = (key: RemoteKeyName, press: boolean, repeat = false) => {
    if (!focusBridge || destroyed) {
      return;
    }
    focusBridge.dispatchKey(key, press, repeat ? { repeat: true } : undefined);
  };

  const registerHoldCleanup = (fn: () => void) => {
    remoteHoldCleanups.add(fn);
  };

  const remoteDisabled = !focusBridge;
  const dpadGrid = doc.createElement("div");
  Object.assign(dpadGrid.style, {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: "4px",
  });

  const makeRemoteBtn = (
    label: string,
    key: RemoteKeyName,
    extra: { accent?: boolean; repeatable?: boolean } = {}
  ) =>
    createRemoteButton({
      doc,
      win,
      label,
      key,
      onClickTrigger: triggerRemoteKey,
      onHoldKey: extra.repeatable ? dispatchRemoteHoldKey : undefined,
      disabled: remoteDisabled,
      accent: extra.accent,
      repeatable: extra.repeatable,
      registerCleanup: extra.repeatable ? registerHoldCleanup : undefined,
    });

  const makeSpacer = () => doc.createElement("div");
  dpadGrid.appendChild(makeSpacer());
  dpadGrid.appendChild(makeRemoteBtn("▲", RemoteKey.Up, { repeatable: true }));
  dpadGrid.appendChild(makeSpacer());
  dpadGrid.appendChild(makeRemoteBtn("◀", RemoteKey.Left, { repeatable: true }));
  dpadGrid.appendChild(makeRemoteBtn("OK", RemoteKey.Select, { accent: true }));
  dpadGrid.appendChild(makeRemoteBtn("▶", RemoteKey.Right, { repeatable: true }));
  dpadGrid.appendChild(makeSpacer());
  dpadGrid.appendChild(makeRemoteBtn("▼", RemoteKey.Down, { repeatable: true }));
  dpadGrid.appendChild(makeSpacer());
  remoteSection.appendChild(dpadGrid);

  const utilRow = doc.createElement("div");
  Object.assign(utilRow.style, {
    display: "grid",
    gridTemplateColumns: "repeat(5, 1fr)",
    gap: "4px",
  });
  utilRow.appendChild(makeRemoteBtn("Back", RemoteKey.Back));
  utilRow.appendChild(makeRemoteBtn("*", RemoteKey.Info));
  utilRow.appendChild(makeRemoteBtn("↺", RemoteKey.InstantReplay));
  utilRow.appendChild(makeRemoteBtn("⏯", RemoteKey.Play));
  utilRow.appendChild(makeRemoteBtn("-", "Lit_-"));
  remoteSection.appendChild(utilRow);

  const shortcutsSection = createShortcutsSection(doc, { focusBridge, toggleKey });
  remoteSection.appendChild(shortcutsSection.element);
  panel.appendChild(remoteSection);

  const deepLinkSection = createDeepLinkSection(doc, {
    onLaunchParams: options.onLaunchParams,
    onInputParams: options.onInputParams,
  });
  panel.appendChild(deepLinkSection.element);

  // Navigation Tabs (Inspector / Focus / Registry / Diagnostics)
  const tabsBar = doc.createElement("div");
  tabsBar.dataset.rsgHudTabs = "";
  tabsBar.setAttribute("role", "tablist");
  Object.assign(tabsBar.style, {
    display: "grid",
    gridTemplateColumns: "repeat(4, 1fr)",
    gap: "4px",
  });

  const tabDefinitions: Array<{ id: DevHudTab; label: string }> = [
    { id: "inspector", label: "Inspector" },
    { id: "focus", label: "Focus" },
    { id: "registry", label: "Registry" },
    { id: "diagnostics", label: "Diagnostics" },
  ];
  const tabButtons = new Map<DevHudTab, HTMLButtonElement>();
  let diagTabBadge: HTMLSpanElement | null = null;

  for (const def of tabDefinitions) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.tabIndex = -1;
    btn.setAttribute("role", "tab");
    btn.dataset.rsgHudTab = def.id;
    Object.assign(btn.style, {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "4px",
      padding: "5px 4px",
      borderRadius: "6px",
      border: "1px solid rgba(148, 163, 184, 0.25)",
      background: "rgba(30, 41, 59, 0.85)",
      color: "#cbd5e1",
      fontSize: "10.5px",
      fontWeight: "600",
      cursor: "pointer",
      whiteSpace: "nowrap",
    });
    const labelSpan = doc.createElement("span");
    labelSpan.textContent = def.label;
    btn.appendChild(labelSpan);

    if (def.id === "diagnostics") {
      diagTabBadge = doc.createElement("span");
      diagTabBadge.dataset.rsgHudDiagTabBadge = "";
      Object.assign(diagTabBadge.style, {
        display: "none",
        alignItems: "center",
        justifyContent: "center",
        minWidth: "15px",
        height: "15px",
        padding: "0 4px",
        borderRadius: "9999px",
        fontSize: "9px",
        fontWeight: "700",
        lineHeight: "1",
      });
      btn.appendChild(diagTabBadge);
    }

    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      setActiveTab(def.id);
    });
    tabButtons.set(def.id, btn);
    tabsBar.appendChild(btn);
  }
  panel.appendChild(tabsBar);

  // Tab Panels
  const inspectorTab = createInspectorTab({
    doc,
    host,
    getSelectedNode: () => selectedNode,
    setSelectedNode: (node) => {
      selectedNode = node;
    },
    onMutated: () => {
      refreshTree();
    },
  });

  const focusTab = createFocusTab({
    doc,
    host,
    focusBridge,
    onSelectNode: (node) => {
      selectedNode = isNodeInTree(host.rootNode, node) ? node : null;
      setActiveTab("inspector");
    },
    onEventRecorded: () => {
      if (!destroyed && open && activeTab === "focus") {
        focusTab.render();
      }
    },
  });

  const registryTab = createRegistryTab(doc);

  const diagnosticsTab = createDiagnosticsTab({
    doc,
    host,
    onInspectNode: (node) => {
      selectedNode = isNodeInTree(host.rootNode, node) ? node : null;
      setActiveTab("inspector");
    },
  });

  panel.appendChild(inspectorTab.element);
  panel.appendChild(focusTab.element);
  panel.appendChild(registryTab.element);
  panel.appendChild(diagnosticsTab.element);

  hudRoot.appendChild(panel);
  hudRoot.appendChild(toggleBtn);
  stage.wrapper.appendChild(hudRoot);

  const updateTabUi = () => {
    panel.dataset.rsgHudActiveTab = activeTab;
    for (const [id, btn] of tabButtons.entries()) {
      const isCurrent = id === activeTab;
      btn.dataset.rsgHudTabActive = String(isCurrent);
      btn.setAttribute("aria-selected", String(isCurrent));
      btn.style.border = isCurrent ? "1px solid #38bdf8" : "1px solid rgba(148, 163, 184, 0.25)";
      btn.style.background = isCurrent ? "rgba(14, 165, 233, 0.26)" : "rgba(30, 41, 59, 0.85)";
      btn.style.color = isCurrent ? "#f8fafc" : "#cbd5e1";
    }
    inspectorTab.element.style.display = activeTab === "inspector" ? "flex" : "none";
    focusTab.element.style.display = activeTab === "focus" ? "flex" : "none";
    registryTab.element.style.display = activeTab === "registry" ? "flex" : "none";
    diagnosticsTab.element.style.display = activeTab === "diagnostics" ? "flex" : "none";
  };

  const renderActiveTab = (includeRegistry: boolean) => {
    if (activeTab === "inspector") {
      inspectorTab.render();
    } else if (activeTab === "focus") {
      focusTab.render();
    } else if (activeTab === "diagnostics") {
      diagnosticsTab.render();
    } else if (includeRegistry) {
      registryTab.render();
    }
  };

  const setActiveTab = (tab: DevHudTab) => {
    if (destroyed) {
      return;
    }
    activeTab = tab;
    updateTabUi();
    if (open) {
      renderActiveTab(true);
    }
  };

  const updateCommitStats = () => {
    const stats = host.getStats();
    commitsBadge.dataset.rsgHudCommitCount = String(stats.commitCount);
    commitsBadge.dataset.rsgHudLastOps = String(stats.lastBatchOps);
    commitsBadge.dataset.rsgHudLastDirty = String(stats.lastDirtyNodes);
    commitsBadge.textContent = `Commits: ${stats.commitCount} (${stats.lastBatchOps} ops · ${stats.lastDirtyNodes} dirty)`;
    commitsBadge.title = `Total commits: ${stats.commitCount} | Last batch: ${stats.lastBatchOps} ops, ${stats.lastDirtyNodes} dirty nodes | Total nodes: ${stats.nodeCount}`;
  };

  const updateResolutionButtons = () => {
    const mode = getResolutionMode(stage.width, stage.height);
    const styleBtn = (btn: HTMLButtonElement, active: boolean) => {
      btn.dataset.rsgHudResActive = String(active);
      btn.style.border = active ? "1px solid #38bdf8" : "1px solid rgba(148, 163, 184, 0.3)";
      btn.style.background = active ? "rgba(14, 165, 233, 0.28)" : "rgba(30, 41, 59, 0.85)";
      btn.style.color = active ? "#f8fafc" : "#cbd5e1";
    };
    styleBtn(res1080Btn, mode === "1080p");
    styleBtn(res720Btn, mode === "720p");
  };

  const clearPickHighlight = () => {
    pickHighlightEl?.remove();
    pickHighlightEl = null;
  };

  const renderPickHighlight = (node: HostNode | null) => {
    if (!pickerActive || !node) {
      clearPickHighlight();
      return;
    }
    const rect = measureNodeInStage(node);
    if (!pickHighlightEl) {
      pickHighlightEl = doc.createElement("div");
      pickHighlightEl.dataset.rsgHudPickHighlight = "";
      Object.assign(pickHighlightEl.style, {
        position: "absolute",
        pointerEvents: "none",
        border: "2px dashed #34d399",
        background: "rgba(52, 211, 153, 0.14)",
        boxSizing: "border-box",
        zIndex: "9997",
        fontSize: "14px",
        color: "#6ee7b7",
        fontFamily: "ui-monospace, monospace",
        fontWeight: "700",
        textShadow: "0 1px 3px #000",
      });
      stage.stage.appendChild(pickHighlightEl);
    }
    const idText = typeof node.props.id === "string" && node.props.id ? `#${node.props.id}` : "";
    pickHighlightEl.dataset.rsgHudPickNodeId = typeof node.props.id === "string" ? node.props.id : "";
    Object.assign(pickHighlightEl.style, {
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    pickHighlightEl.textContent = `${node.tag}${idText} (${Math.round(rect.width)}×${Math.round(rect.height)})`;
  };

  const resolvePickedNode = (event: MouseEvent): HostNode | null => {
    const rawTarget = event.target;
    let curr: HTMLElement | null =
      rawTarget && typeof rawTarget === "object" && "nodeType" in rawTarget
        ? (rawTarget as Node).nodeType === 1
          ? (rawTarget as HTMLElement)
          : (rawTarget as Node).parentElement
        : null;

    while (curr && curr !== stage.stage && curr !== stage.wrapper) {
      const candidate = host.getNodeByElement(curr);
      if (
        candidate &&
        candidate !== host.rootNode &&
        !candidate.isMetadata &&
        candidate.props.visible !== false
      ) {
        return candidate;
      }
      curr = curr.parentElement;
    }

    const stageRect = stage.stage.getBoundingClientRect();
    if (stageRect.width > 0 && stageRect.height > 0) {
      const stageX = ((event.clientX - stageRect.left) / stageRect.width) * stage.width;
      const stageY = ((event.clientY - stageRect.top) / stageRect.height) * stage.height;
      return findDeepestNodeAtPoint(host.rootNode, stageX, stageY);
    }

    return null;
  };

  const isInsideHud = (target: EventTarget | null): boolean => {
    return Boolean(
      target && typeof target === "object" && "nodeType" in target && hudRoot.contains(target as Node)
    );
  };

  const onStagePickMove = (event: MouseEvent) => {
    if (!pickerActive || isInsideHud(event.target)) {
      return;
    }
    const hovered = resolvePickedNode(event);
    renderPickHighlight(hovered);
  };

  const onStagePickBlockPointer = (event: MouseEvent) => {
    if (!pickerActive || isInsideHud(event.target)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const onStagePickClick = (event: MouseEvent) => {
    if (!pickerActive || isInsideHud(event.target)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const picked = resolvePickedNode(event);
    setPickerActive(false);
    if (picked) {
      selectedNode = picked;
      activeTab = "inspector";
      updateTabUi();
      if (!open) {
        setOpen(true);
      } else {
        inspectorTab.render();
      }
    }
  };

  const updatePickerUi = () => {
    pickBtn.dataset.rsgHudPickActive = String(pickerActive);
    pickBtn.textContent = pickerActive ? "Picking… (Esc)" : "Pick Node";
    pickBtn.style.border = pickerActive ? "1px solid #34d399" : "1px solid rgba(148, 163, 184, 0.3)";
    pickBtn.style.background = pickerActive ? "rgba(16, 185, 129, 0.25)" : "rgba(30, 41, 59, 0.85)";
    pickBtn.style.color = pickerActive ? "#ecfdf5" : "#e2e8f0";
  };

  const setPickerActive = (active: boolean) => {
    if (destroyed || pickerActive === active) {
      updatePickerUi();
      return;
    }
    pickerActive = active;
    if (pickerActive) {
      prevStageCursor = stage.stage.style.cursor;
      stage.stage.style.cursor = "crosshair";
      stage.wrapper.addEventListener("mousemove", onStagePickMove, true);
      stage.wrapper.addEventListener("mousedown", onStagePickBlockPointer, true);
      stage.wrapper.addEventListener("mouseup", onStagePickBlockPointer, true);
      stage.wrapper.addEventListener("click", onStagePickClick, true);
    } else {
      stage.stage.style.cursor = prevStageCursor;
      stage.wrapper.removeEventListener("mousemove", onStagePickMove, true);
      stage.wrapper.removeEventListener("mousedown", onStagePickBlockPointer, true);
      stage.wrapper.removeEventListener("mouseup", onStagePickBlockPointer, true);
      stage.wrapper.removeEventListener("click", onStagePickClick, true);
      clearPickHighlight();
    }
    updatePickerUi();
  };

  const updateDiagnosticsBadges = () => {
    const entries = host.getDiagnostics();
    const totalCount = host.diagnostics.getTotalCount();
    const uniqueCount = host.diagnostics.getUniqueCount();
    const hasError = entries.some((entry) => entry.severity === "error");

    const badgeBg = hasError ? "#dc2626" : "#d97706";
    const badgeColor = "#ffffff";

    if (diagTabBadge) {
      if (totalCount > 0) {
        diagTabBadge.style.display = "inline-flex";
        diagTabBadge.style.background = badgeBg;
        diagTabBadge.style.color = badgeColor;
        diagTabBadge.textContent = String(totalCount);
        diagTabBadge.dataset.rsgHudDiagTotalCount = String(totalCount);
        diagTabBadge.dataset.rsgHudDiagUniqueCount = String(uniqueCount);
      } else {
        diagTabBadge.style.display = "none";
        diagTabBadge.textContent = "";
        delete diagTabBadge.dataset.rsgHudDiagTotalCount;
        delete diagTabBadge.dataset.rsgHudDiagUniqueCount;
      }
    }

    if (totalCount > 0) {
      toggleWarningBadge.style.display = "inline-flex";
      toggleWarningBadge.style.background = badgeBg;
      toggleWarningBadge.style.color = badgeColor;
      toggleWarningBadge.textContent = String(totalCount);
      toggleWarningBadge.dataset.rsgHudDiagTotalCount = String(totalCount);
      toggleWarningBadge.dataset.rsgHudDiagUniqueCount = String(uniqueCount);
      toggleBtn.dataset.rsgHudWarningCount = String(totalCount);
      toggleBtn.style.border = hasError
        ? "1px solid rgba(248, 113, 113, 0.7)"
        : "1px solid rgba(251, 191, 36, 0.7)";
      toggleBtn.title = `${totalCount} runtime diagnostic${totalCount === 1 ? "" : "s"} (${uniqueCount} unique)`;
    } else {
      toggleWarningBadge.style.display = "none";
      toggleWarningBadge.textContent = "";
      delete toggleWarningBadge.dataset.rsgHudDiagTotalCount;
      delete toggleWarningBadge.dataset.rsgHudDiagUniqueCount;
      delete toggleBtn.dataset.rsgHudWarningCount;
      toggleBtn.style.border = "1px solid rgba(148, 163, 184, 0.35)";
      toggleBtn.title = "";
    }
  };

  const updateToggleLabel = () => {
    const keySuffix = toggleKey ? ` (${toggleKey})` : "";
    toggleLabelSpan.textContent = open ? `Hide HUD${keySuffix}` : `RSG HUD${keySuffix}`;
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

    const idText =
      typeof focused.props.id === "string" && focused.props.id ? `#${focused.props.id}` : "";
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

  const refreshTree = () => {
    if (destroyed) {
      return;
    }
    updateCommitStats();
    updateResolutionButtons();
    renderFocusRing();
    if (open) {
      // Avoid rebuilding Registry inline editor inputs on unrelated SceneGraph commits.
      renderActiveTab(false);
    }
  };

  const setOpen = (next: boolean) => {
    open = next;
    updateToggleLabel();
    if (open) {
      renderActiveTab(true);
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

  const setSafeAreaGuidesEnabled = (enabled: boolean) => {
    if (destroyed) {
      return;
    }
    safeAreaOverlay.setEnabled(enabled);
    safeAreaCheckbox.checked = safeAreaOverlay.isEnabled();
  };

  const selectNode = (node: HostNode | null) => {
    selectedNode = node && isNodeInTree(host.rootNode, node) ? node : null;
    if (open && activeTab === "inspector") {
      inspectorTab.render();
    }
  };

  const setResolution = (
    target: StageResolutionPreset | { width: number; height: number }
  ) => {
    const dims =
      target === "720p"
        ? { width: HD_STAGE_WIDTH, height: HD_STAGE_HEIGHT }
        : target === "1080p"
          ? { width: DEFAULT_STAGE_WIDTH, height: DEFAULT_STAGE_HEIGHT }
          : target;
    stage.setResolution(dims.width, dims.height);
    updateRuntimeResolution(stage.width, stage.height);
    host.resyncAll();
    const nextRes: DevHudResolution = {
      width: stage.width,
      height: stage.height,
      mode: getResolutionMode(stage.width, stage.height),
    };
    options.onResolutionChange?.(nextRes);
    refreshTree();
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
    if (pickerActive && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setPickerActive(false);
      return;
    }
    if (toggleKey && event.key === toggleKey) {
      event.preventDefault();
      toggle();
    }
  };

  if (win) {
    win.addEventListener("keydown", onWindowKeyDown, true);
  }

  const unsubscribeCommit = host.onCommit(() => {
    refreshTree();
  });

  const unsubscribeDiagnostics = host.onDiagnosticsChange(() => {
    if (destroyed) {
      return;
    }
    updateDiagnosticsBadges();
    if (open && activeTab === "diagnostics") {
      diagnosticsTab.render();
    }
  });

  const unsubscribeStageResolution = stage.onResolutionChange(() => {
    updateResolutionButtons();
    renderFocusRing();
  });

  const getState = (): DevHudStateSnapshot => {
    const snapshot: DevHudStateSnapshot = {
      isOpen: open,
      resolution: { width: stage.width, height: stage.height },
      activeProfileId,
      focusBoundsEnabled,
    };
    if (safeAreaOverlay.isEnabled()) {
      snapshot.safeAreaGuidesEnabled = true;
    }
    if (activeTab !== "inspector") {
      snapshot.activeTab = activeTab;
    }
    return snapshot;
  };

  const restoreState = (state: Partial<DevHudStateSnapshot>) => {
    if (destroyed || !state) {
      return;
    }
    // Apply profile before resolution so a custom resolution override (e.g. 1080p on a 720p profile) is preserved.
    if (typeof state.activeProfileId === "string" && state.activeProfileId) {
      setProfile(state.activeProfileId);
    }
    if (
      state.resolution &&
      typeof state.resolution.width === "number" &&
      typeof state.resolution.height === "number" &&
      state.resolution.width > 0 &&
      state.resolution.height > 0
    ) {
      setResolution(state.resolution);
    }
    if (typeof state.focusBoundsEnabled === "boolean") {
      setFocusBoundsEnabled(state.focusBoundsEnabled);
    }
    if (typeof state.safeAreaGuidesEnabled === "boolean") {
      setSafeAreaGuidesEnabled(state.safeAreaGuidesEnabled);
    }
    if (
      state.activeTab === "inspector" ||
      state.activeTab === "focus" ||
      state.activeTab === "registry" ||
      state.activeTab === "diagnostics"
    ) {
      setActiveTab(state.activeTab);
    }
    if (typeof state.isOpen === "boolean") {
      setOpen(state.isOpen);
    }
  };

  updateTabUi();

  if (options.initialState) {
    restoreState(options.initialState);
  }

  updateToggleLabel();
  updateDiagnosticsBadges();
  updatePickerUi();
  refreshTree();
  if (open && activeTab === "registry") {
    registryTab.render();
  }

  return {
    element: hudRoot,
    isOpen: () => open,
    setOpen,
    toggle,
    getActiveTab: () => activeTab,
    setActiveTab,
    isFocusBoundsEnabled: () => focusBoundsEnabled,
    setFocusBoundsEnabled,
    isSafeAreaGuidesEnabled: () => safeAreaOverlay.isEnabled(),
    setSafeAreaGuidesEnabled,
    isPickerActive: () => pickerActive,
    setPickerActive,
    getSelectedNode: () => selectedNode,
    selectNode,
    getResolution: () => ({
      width: stage.width,
      height: stage.height,
      mode: getResolutionMode(stage.width, stage.height),
    }),
    setResolution,
    getActiveProfileId: () => activeProfileId,
    setProfile,
    getState,
    restoreState,
    refreshTree,
    destroy: () => {
      if (destroyed) {
        return;
      }
      setPickerActive(false);
      destroyed = true;
      if (screenshotFeedbackTimer !== null) {
        clearTimeout(screenshotFeedbackTimer);
        screenshotFeedbackTimer = null;
      }
      for (const cleanupHold of remoteHoldCleanups) {
        cleanupHold();
      }
      remoteHoldCleanups.clear();
      safeAreaOverlay.destroy();
      if (ownsHostAttachment && focusBridge?.getHost() === host) {
        focusBridge.attachHost(null);
      }
      inspectorTab.destroy();
      focusTab.destroy();
      diagnosticsTab.destroy();
      unsubscribeCommit();
      unsubscribeDiagnostics();
      unsubscribeStageResolution();
      if (win) {
        win.removeEventListener("keydown", onWindowKeyDown, true);
      }
      focusRingEl?.remove();
      focusRingEl = null;
      clearPickHighlight();
      hudRoot.remove();
    },
  };
}
