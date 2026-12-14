import {
  createSampleChannelStoreCatalog,
  type ChannelStoreController,
} from "../channelStore.js";

export interface ChannelStoreSectionHandle {
  element: HTMLDivElement;
  render: () => void;
  destroy: () => void;
}

function createSmallButton(doc: Document, label: string): HTMLButtonElement {
  const btn = doc.createElement("button");
  btn.type = "button";
  btn.tabIndex = -1;
  btn.textContent = label;
  Object.assign(btn.style, {
    padding: "3px 7px",
    borderRadius: "5px",
    border: "1px solid rgba(148, 163, 184, 0.28)",
    background: "rgba(30, 41, 59, 0.85)",
    color: "#cbd5e1",
    fontSize: "10px",
    fontWeight: "600",
    cursor: "pointer",
  });
  btn.addEventListener("mousedown", (e) => e.preventDefault());
  return btn;
}

function formatTime(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

function formatCompactJson(value: unknown, maxLen = 110): string {
  try {
    const str = JSON.stringify(value);
    if (!str) {
      return "";
    }
    return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
  } catch {
    return "[Object]";
  }
}

export function createChannelStoreSection(
  doc: Document,
  channelStore: ChannelStoreController
): ChannelStoreSectionHandle {
  const container = doc.createElement("div");
  container.dataset.rsgHudChannelStore = "";
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    paddingTop: "6px",
    borderTop: "1px solid rgba(148, 163, 184, 0.16)",
  });

  const controlsBox = doc.createElement("div");
  Object.assign(controlsBox.style, {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "6px 8px",
    borderRadius: "6px",
    background: "rgba(30, 41, 59, 0.5)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
  });

  const headerRow = doc.createElement("div");
  Object.assign(headerRow.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  });

  const titleEl = doc.createElement("div");
  titleEl.textContent = "ChannelStore Inspector";
  Object.assign(titleEl.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });

  const summaryBadge = doc.createElement("span");
  summaryBadge.dataset.rsgHudCsSummary = "";
  Object.assign(summaryBadge.style, {
    fontSize: "9px",
    padding: "1px 6px",
    borderRadius: "9999px",
    fontWeight: "700",
    background: "rgba(56, 189, 248, 0.18)",
    color: "#bae6fd",
  });

  headerRow.appendChild(titleEl);
  headerRow.appendChild(summaryBadge);
  controlsBox.appendChild(headerRow);

  const actionsRow = doc.createElement("div");
  Object.assign(actionsRow.style, { display: "flex", flexWrap: "wrap", gap: "4px" });

  const seedBtn = createSmallButton(doc, "Seed Catalog");
  seedBtn.dataset.rsgHudCsSeed = "";
  seedBtn.addEventListener("click", () => {
    channelStore.setFixtures({ catalog: createSampleChannelStoreCatalog() });
  });

  const rfiToggleBtn = createSmallButton(doc, "RFI: Allow");
  rfiToggleBtn.dataset.rsgHudCsRfiToggle = "";
  rfiToggleBtn.addEventListener("click", () => {
    const snap = channelStore.getSnapshot();
    channelStore.setFixtures({ userData: snap.rfiCancelled ? undefined : null });
  });

  const orderFailBtn = createSmallButton(doc, "Orders: OK");
  orderFailBtn.dataset.rsgHudCsOrderToggle = "";
  orderFailBtn.addEventListener("click", () => {
    const snap = channelStore.getSnapshot();
    channelStore.setFixtures({
      orderStatus: snap.orderFailureMode
        ? undefined
        : { status: 0, statusMessage: "Simulated order failure" },
    });
  });

  const resetBtn = createSmallButton(doc, "Reset");
  resetBtn.dataset.rsgHudCsReset = "";
  resetBtn.addEventListener("click", () => {
    channelStore.resetFixtures();
    channelStore.clearHistory();
  });

  actionsRow.appendChild(seedBtn);
  actionsRow.appendChild(rfiToggleBtn);
  actionsRow.appendChild(orderFailBtn);
  actionsRow.appendChild(resetBtn);
  controlsBox.appendChild(actionsRow);
  container.appendChild(controlsBox);

  // Command / Event Log
  const logHeader = doc.createElement("div");
  Object.assign(logHeader.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  });
  const logTitle = doc.createElement("div");
  logTitle.dataset.rsgHudCsLogTitle = "";
  Object.assign(logTitle.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });

  const clearLogBtn = createSmallButton(doc, "Clear");
  clearLogBtn.dataset.rsgHudCsClear = "";
  clearLogBtn.addEventListener("click", () => {
    channelStore.clearHistory();
  });

  logHeader.appendChild(logTitle);
  logHeader.appendChild(clearLogBtn);
  container.appendChild(logHeader);

  const logList = doc.createElement("div");
  logList.dataset.rsgHudCsLog = "";
  Object.assign(logList.style, {
    maxHeight: "100px",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    padding: "5px 6px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.78)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
    fontSize: "10px",
  });
  container.appendChild(logList);

  const styleToggle = (btn: HTMLButtonElement, active: boolean, activeColor = "#f87171") => {
    btn.style.border = active ? `1px solid ${activeColor}` : "1px solid rgba(148, 163, 184, 0.28)";
    btn.style.background = active ? "rgba(239, 68, 68, 0.2)" : "rgba(30, 41, 59, 0.85)";
    btn.style.color = active ? "#fecaca" : "#cbd5e1";
  };

  const render = () => {
    const snap = channelStore.getSnapshot();
    summaryBadge.textContent = `${snap.mountedNodeCount} node${snap.mountedNodeCount === 1 ? "" : "s"} · ${snap.catalogCount} cat · ${snap.purchasesCount} purch`;

    rfiToggleBtn.textContent = snap.rfiCancelled ? "RFI: Cancel" : "RFI: Allow";
    rfiToggleBtn.dataset.rsgHudCsRfiCancelled = String(snap.rfiCancelled);
    styleToggle(rfiToggleBtn, snap.rfiCancelled);

    orderFailBtn.textContent = snap.orderFailureMode ? "Orders: Fail" : "Orders: OK";
    orderFailBtn.dataset.rsgHudCsOrderFail = String(snap.orderFailureMode);
    styleToggle(orderFailBtn, snap.orderFailureMode);

    const history = channelStore.getHistory();
    logTitle.textContent =
      history.length > 0 ? `ChannelStore Activity (${history.length})` : "ChannelStore Activity";

    logList.innerHTML = "";
    if (history.length === 0) {
      const empty = doc.createElement("div");
      empty.dataset.rsgHudCsEmpty = "";
      empty.textContent = "No <ChannelStore> commands executed yet.";
      empty.style.color = "#64748b";
      logList.appendChild(empty);
      return;
    }

    for (let i = history.length - 1; i >= 0; i--) {
      const entry = history[i];
      const row = doc.createElement("div");
      row.dataset.rsgHudCsEntry = "";
      row.dataset.rsgHudCsCommand = entry.command;
      row.dataset.rsgHudCsField = entry.outputField;
      Object.assign(row.style, {
        display: "flex",
        flexDirection: "column",
        gap: "2px",
        padding: "3px 5px",
        borderRadius: "4px",
        background: "rgba(30, 41, 59, 0.65)",
      });

      const top = doc.createElement("div");
      Object.assign(top.style, {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "6px",
      });
      const cmdEl = doc.createElement("span");
      const nodeLabel = entry.nodeId ? `#${entry.nodeId} ` : "";
      const statusLabel = entry.status !== undefined ? ` [${entry.status}]` : "";
      cmdEl.textContent = `${nodeLabel}${entry.command} → ${entry.outputField}${statusLabel}`;
      cmdEl.style.color = "#7dd3fc";
      cmdEl.style.fontWeight = "600";

      const timeEl = doc.createElement("span");
      timeEl.textContent = formatTime(entry.timestamp);
      timeEl.style.color = "#94a3b8";
      timeEl.style.flexShrink = "0";

      top.appendChild(cmdEl);
      top.appendChild(timeEl);
      row.appendChild(top);

      const preview = formatCompactJson(entry.output);
      if (preview) {
        const previewEl = doc.createElement("div");
        previewEl.textContent = preview;
        Object.assign(previewEl.style, {
          color: "#cbd5e1",
          fontSize: "9px",
          wordBreak: "break-all",
        });
        row.appendChild(previewEl);
      }

      logList.appendChild(row);
    }
  };

  const unsubscribe = channelStore.subscribe(render);

  return {
    element: container,
    render,
    destroy: () => {
      unsubscribe();
    },
  };
}
