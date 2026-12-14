import type {
  KeyboardBridgeEventOutcome,
  KeyboardBridgeEventRecord,
  KeyboardFocusBridge,
} from "../input/focusBridge.js";
import type { HostNode } from "../nodes.js";
import type { DomTreeHost } from "../treeApi.js";
import { formatNodeLabel, getFocusedAncestorChain } from "./utils.js";

const MAX_KEY_LOG_ENTRIES = 50;

export interface FocusTabOptions {
  doc: Document;
  host: DomTreeHost;
  focusBridge?: KeyboardFocusBridge;
  onSelectNode: (node: HostNode) => void;
  onEventRecorded?: () => void;
}

export interface FocusTabHandle {
  element: HTMLDivElement;
  render: () => void;
  clearEvents: () => void;
  getEvents: () => KeyboardBridgeEventRecord[];
  destroy: () => void;
}

function formatTimestamp(ms: number): string {
  const date = new Date(ms);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  const frac = String(date.getMilliseconds()).padStart(3, "0");
  return `${hh}:${mm}:${ss}.${frac}`;
}

function outcomeStyle(outcome: KeyboardBridgeEventOutcome): {
  label: string;
  color: string;
  bg: string;
} {
  if (outcome === "handled") {
    return {
      label: "handled",
      color: "#6ee7b7",
      bg: "rgba(16, 185, 129, 0.16)",
    };
  }
  if (outcome === "blocked_focus_inactive") {
    return {
      label: "blocked (focusActive=false)",
      color: "#fca5a5",
      bg: "rgba(239, 68, 68, 0.16)",
    };
  }
  return {
    label: "unhandled (not in handledKeys)",
    color: "#fcd34d",
    bg: "rgba(245, 158, 11, 0.16)",
  };
}

export function createFocusTab(options: FocusTabOptions): FocusTabHandle {
  const { doc, host, focusBridge, onSelectNode, onEventRecorded } = options;
  const events: KeyboardBridgeEventRecord[] = [];

  const container = doc.createElement("div");
  container.dataset.rsgHudFocusPanel = "";
  Object.assign(container.style, {
    display: "none",
    flexDirection: "column",
    gap: "8px",
    flex: "1 1 0",
    minHeight: "0",
    overflowY: "auto",
  });

  // 1. Focus Active Status Row
  const statusCard = doc.createElement("div");
  Object.assign(statusCard.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "6px 8px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.72)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
  });
  const statusLabel = doc.createElement("span");
  statusLabel.textContent = "Focus Active";
  Object.assign(statusLabel.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });

  const focusActiveBadge = doc.createElement("span");
  focusActiveBadge.dataset.rsgHudFocusActive = "true";
  Object.assign(focusActiveBadge.style, {
    fontSize: "10px",
    padding: "2px 8px",
    borderRadius: "9999px",
    fontWeight: "700",
  });

  statusCard.appendChild(statusLabel);
  statusCard.appendChild(focusActiveBadge);
  container.appendChild(statusCard);

  // 2. Handled Keys Section
  const handledSection = doc.createElement("div");
  Object.assign(handledSection.style, {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  });
  const handledTitle = doc.createElement("div");
  handledTitle.textContent = "Handled Keys";
  Object.assign(handledTitle.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });

  const handledKeysBox = doc.createElement("div");
  handledKeysBox.dataset.rsgHudHandledKeys = "";
  Object.assign(handledKeysBox.style, {
    display: "flex",
    flexWrap: "wrap",
    gap: "4px",
    padding: "6px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.72)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
    fontSize: "10px",
  });

  handledSection.appendChild(handledTitle);
  handledSection.appendChild(handledKeysBox);
  container.appendChild(handledSection);

  // 3. Focused Ancestor Chain Section
  const chainSection = doc.createElement("div");
  Object.assign(chainSection.style, {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  });
  const chainTitle = doc.createElement("div");
  chainTitle.textContent = "Focused Ancestor Chain";
  Object.assign(chainTitle.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });

  const chainBox = doc.createElement("div");
  chainBox.dataset.rsgHudFocusChain = "";
  Object.assign(chainBox.style, {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "4px",
    padding: "6px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.72)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
    fontSize: "10px",
  });

  chainSection.appendChild(chainTitle);
  chainSection.appendChild(chainBox);
  container.appendChild(chainSection);

  // 4. Remote Key Event Stream Section
  const streamHeader = doc.createElement("div");
  Object.assign(streamHeader.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  });
  const streamTitle = doc.createElement("div");
  streamTitle.textContent = "Remote Key Event Stream";
  Object.assign(streamTitle.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });

  const clearLogBtn = doc.createElement("button");
  clearLogBtn.type = "button";
  clearLogBtn.tabIndex = -1;
  clearLogBtn.textContent = "Clear";
  clearLogBtn.dataset.rsgHudKeyLogClear = "";
  Object.assign(clearLogBtn.style, {
    padding: "2px 8px",
    borderRadius: "5px",
    border: "1px solid rgba(148, 163, 184, 0.28)",
    background: "rgba(30, 41, 59, 0.85)",
    color: "#cbd5e1",
    fontSize: "10px",
    fontWeight: "600",
    cursor: "pointer",
  });
  clearLogBtn.addEventListener("mousedown", (e) => e.preventDefault());

  streamHeader.appendChild(streamTitle);
  streamHeader.appendChild(clearLogBtn);
  container.appendChild(streamHeader);

  const keyLogBox = doc.createElement("div");
  keyLogBox.dataset.rsgHudKeyLog = "";
  Object.assign(keyLogBox.style, {
    flex: "1 1 0",
    minHeight: "110px",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    padding: "6px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.82)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
    fontSize: "10px",
  });
  container.appendChild(keyLogBox);

  const render = () => {
    // Update focusActive badge
    const isActive = focusBridge ? focusBridge.getFocusActive() : !host.isModalOpen();
    focusActiveBadge.dataset.rsgHudFocusActive = String(isActive);
    focusActiveBadge.textContent = isActive
      ? "Active"
      : host.isModalOpen()
        ? "Paused (Modal)"
        : "Paused";
    Object.assign(focusActiveBadge.style, {
      color: isActive ? "#6ee7b7" : "#fca5a5",
      background: isActive ? "rgba(16, 185, 129, 0.18)" : "rgba(239, 68, 68, 0.18)",
      border: isActive
        ? "1px solid rgba(16, 185, 129, 0.4)"
        : "1px solid rgba(239, 68, 68, 0.4)",
    });

    // Update handledKeys display
    handledKeysBox.innerHTML = "";
    const handledKeys = focusBridge?.getHandledKeys();
    if (!handledKeys) {
      handledKeysBox.dataset.rsgHudHandledKeysMode = "unrestricted";
      const msg = doc.createElement("span");
      msg.textContent = "All keys allowed (unrestricted)";
      msg.style.color = "#94a3b8";
      handledKeysBox.appendChild(msg);
    } else {
      handledKeysBox.dataset.rsgHudHandledKeysMode = "restricted";
      const entries = Object.entries(handledKeys).sort(([a], [b]) => a.localeCompare(b));
      if (entries.length === 0) {
        const msg = doc.createElement("span");
        msg.textContent = "No keys allowed (all blocked)";
        msg.style.color = "#fcd34d";
        handledKeysBox.appendChild(msg);
      } else {
        for (const [key, allowed] of entries) {
          const chip = doc.createElement("span");
          chip.dataset.rsgHudHandledKey = key;
          chip.dataset.rsgHudHandledAllowed = String(Boolean(allowed));
          chip.textContent = allowed ? key : `${key} (blocked)`;
          Object.assign(chip.style, {
            padding: "2px 6px",
            borderRadius: "4px",
            fontWeight: "600",
            color: allowed ? "#6ee7b7" : "#94a3b8",
            background: allowed ? "rgba(16, 185, 129, 0.14)" : "rgba(100, 116, 139, 0.18)",
            border: allowed
              ? "1px solid rgba(16, 185, 129, 0.35)"
              : "1px solid rgba(148, 163, 184, 0.25)",
          });
          handledKeysBox.appendChild(chip);
        }
      }
    }

    // Update Focused Ancestor Chain
    chainBox.innerHTML = "";
    const chain = getFocusedAncestorChain(host.rootNode);
    if (chain.length === 0) {
      const empty = doc.createElement("span");
      empty.textContent = "No focused node";
      empty.style.color = "#64748b";
      chainBox.appendChild(empty);
    } else {
      chain.forEach((node, idx) => {
        if (idx > 0) {
          const sep = doc.createElement("span");
          sep.textContent = "›";
          sep.style.color = "#64748b";
          chainBox.appendChild(sep);
        }
        const crumb = doc.createElement("button");
        crumb.type = "button";
        crumb.tabIndex = -1;
        crumb.dataset.rsgHudFocusCrumb = "";
        crumb.dataset.rsgHudCrumbTag = node.tag;
        if (typeof node.props.id === "string" && node.props.id) {
          crumb.dataset.rsgHudCrumbId = node.props.id;
        }
        crumb.textContent = formatNodeLabel(node);
        const isTarget = idx === chain.length - 1;
        Object.assign(crumb.style, {
          padding: "2px 6px",
          borderRadius: "4px",
          border: isTarget
            ? "1px solid rgba(56, 189, 248, 0.55)"
            : "1px solid rgba(148, 163, 184, 0.25)",
          background: isTarget ? "rgba(14, 165, 233, 0.2)" : "rgba(30, 41, 59, 0.75)",
          color: isTarget ? "#e0f2fe" : "#cbd5e1",
          fontSize: "10px",
          fontWeight: isTarget ? "700" : "500",
          cursor: "pointer",
        });
        crumb.addEventListener("mousedown", (e) => e.preventDefault());
        crumb.addEventListener("click", () => {
          onSelectNode(node);
        });
        chainBox.appendChild(crumb);
      });
    }

    // Update Remote Key Event Stream
    keyLogBox.innerHTML = "";
    if (events.length === 0) {
      const empty = doc.createElement("div");
      empty.dataset.rsgHudKeyLogEmpty = "";
      empty.textContent = focusBridge
        ? "No key events recorded yet."
        : "Attach a focusBridge to inspect key events.";
      empty.style.color = "#64748b";
      keyLogBox.appendChild(empty);
    } else {
      for (let i = events.length - 1; i >= 0; i--) {
        const entry = events[i];
        const meta = outcomeStyle(entry.outcome);
        const row = doc.createElement("div");
        row.dataset.rsgHudKeyEvent = "";
        row.dataset.rsgHudKeyName = entry.key;
        row.dataset.rsgHudKeyPress = entry.press ? "down" : "up";
        row.dataset.rsgHudKeyOutcome = entry.outcome;
        row.dataset.rsgHudKeySource = entry.source;
        if (entry.repeat) {
          row.dataset.rsgHudKeyRepeat = "true";
        }
        if (entry.handledBy) {
          row.dataset.rsgHudKeyHandledBy = entry.handledBy;
        }
        Object.assign(row.style, {
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "4px",
          padding: "3px 5px",
          borderRadius: "4px",
          background: meta.bg,
        });

        const left = doc.createElement("span");
        const phaseLabel = entry.press ? (entry.repeat ? "down · repeat" : "down") : "up";
        left.textContent = `${formatTimestamp(entry.timestamp)} ${entry.key} (${phaseLabel})`;
        left.style.color = "#e2e8f0";

        const right = doc.createElement("span");
        right.textContent = entry.handledBy ? `${meta.label} · ${entry.handledBy}` : meta.label;
        Object.assign(right.style, {
          color: meta.color,
          fontWeight: "600",
        });

        row.appendChild(left);
        row.appendChild(right);
        keyLogBox.appendChild(row);
      }
    }
  };

  const clearEvents = () => {
    events.length = 0;
    render();
  };

  clearLogBtn.addEventListener("click", clearEvents);

  const unsubscribeAttempts = focusBridge?.onKeyAttempt((entry) => {
    events.push(entry);
    if (events.length > MAX_KEY_LOG_ENTRIES) {
      events.splice(0, events.length - MAX_KEY_LOG_ENTRIES);
    }
    onEventRecorded?.();
  });

  return {
    element: container,
    render,
    clearEvents,
    getEvents: () => [...events],
    destroy: () => {
      unsubscribeAttempts?.();
    },
  };
}
