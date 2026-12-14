import type { StageHandle } from "../stage.js";

export interface SafeAreaOverlayHandle {
  isEnabled: () => boolean;
  setEnabled: (enabled: boolean) => void;
  update: () => void;
  destroy: () => void;
}

const ACTION_SAFE_INSET_RATIO = 0.035; // 93% action-safe area (3.5% inset per side)
const TITLE_SAFE_INSET_RATIO = 0.05; // 90% title-safe area (5% inset per side)

function createGuideBox(
  doc: Document,
  kind: "action" | "title",
  percent: "93" | "90",
  labelText: string,
  borderColor: string,
  labelBg: string,
  labelColor: string
): HTMLDivElement {
  const box = doc.createElement("div");
  if (kind === "action") {
    box.dataset.rsgHudSafeAreaAction = "";
  } else {
    box.dataset.rsgHudSafeAreaTitle = "";
  }
  box.dataset.rsgHudSafeAreaPercent = percent;
  Object.assign(box.style, {
    position: "absolute",
    pointerEvents: "none",
    boxSizing: "border-box",
    border: `2px dashed ${borderColor}`,
  });

  const label = doc.createElement("span");
  label.dataset.rsgHudSafeAreaLabel = kind;
  label.textContent = labelText;
  Object.assign(label.style, {
    position: "absolute",
    left: "8px",
    top: "6px",
    padding: "2px 6px",
    borderRadius: "4px",
    background: labelBg,
    color: labelColor,
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    fontSize: "13px",
    fontWeight: "700",
    lineHeight: "1.2",
    letterSpacing: "0.02em",
    whiteSpace: "nowrap",
  });

  box.appendChild(label);
  return box;
}

export function createSafeAreaOverlay(
  stage: StageHandle,
  initialEnabled = false
): SafeAreaOverlayHandle {
  const doc = stage.stage.ownerDocument;
  let enabled = initialEnabled;
  let destroyed = false;
  let overlayEl: HTMLDivElement | null = null;
  let actionBox: HTMLDivElement | null = null;
  let titleBox: HTMLDivElement | null = null;

  const removeOverlay = () => {
    overlayEl?.remove();
    overlayEl = null;
    actionBox = null;
    titleBox = null;
  };

  const applyDimensions = () => {
    if (!overlayEl || !actionBox || !titleBox) {
      return;
    }
    const w = stage.width;
    const h = stage.height;
    overlayEl.dataset.rsgHudSafeAreaResolution = `${w}x${h}`;
    Object.assign(overlayEl.style, {
      width: `${w}px`,
      height: `${h}px`,
    });

    const actionInsetX = Math.round(w * ACTION_SAFE_INSET_RATIO);
    const actionInsetY = Math.round(h * ACTION_SAFE_INSET_RATIO);
    Object.assign(actionBox.style, {
      left: `${actionInsetX}px`,
      top: `${actionInsetY}px`,
      width: `${Math.max(0, w - actionInsetX * 2)}px`,
      height: `${Math.max(0, h - actionInsetY * 2)}px`,
    });

    const titleInsetX = Math.round(w * TITLE_SAFE_INSET_RATIO);
    const titleInsetY = Math.round(h * TITLE_SAFE_INSET_RATIO);
    Object.assign(titleBox.style, {
      left: `${titleInsetX}px`,
      top: `${titleInsetY}px`,
      width: `${Math.max(0, w - titleInsetX * 2)}px`,
      height: `${Math.max(0, h - titleInsetY * 2)}px`,
    });
  };

  const render = () => {
    if (destroyed || !enabled) {
      removeOverlay();
      return;
    }
    if (!overlayEl) {
      overlayEl = doc.createElement("div");
      overlayEl.dataset.rsgHudSafeAreaOverlay = "";
      Object.assign(overlayEl.style, {
        position: "absolute",
        left: "0px",
        top: "0px",
        pointerEvents: "none",
        zIndex: "9996",
        boxSizing: "border-box",
      });

      actionBox = createGuideBox(
        doc,
        "action",
        "93",
        "Action Safe 93%",
        "rgba(34, 211, 238, 0.85)",
        "rgba(8, 51, 68, 0.82)",
        "#67e8f9"
      );
      titleBox = createGuideBox(
        doc,
        "title",
        "90",
        "Title Safe 90%",
        "rgba(251, 191, 36, 0.9)",
        "rgba(69, 26, 3, 0.82)",
        "#fde68a"
      );

      overlayEl.appendChild(actionBox);
      overlayEl.appendChild(titleBox);
      stage.stage.appendChild(overlayEl);
    }

    applyDimensions();
  };

  const unsubscribeResolution = stage.onResolutionChange(() => {
    if (enabled && !destroyed) {
      applyDimensions();
    }
  });

  if (enabled) {
    render();
  }

  return {
    isEnabled: () => enabled,
    setEnabled: (next: boolean) => {
      if (destroyed) {
        return;
      }
      enabled = next;
      render();
    },
    update: () => {
      if (!destroyed && enabled) {
        applyDimensions();
      }
    },
    destroy: () => {
      if (destroyed) {
        return;
      }
      destroyed = true;
      enabled = false;
      unsubscribeResolution();
      removeOverlay();
    },
  };
}
