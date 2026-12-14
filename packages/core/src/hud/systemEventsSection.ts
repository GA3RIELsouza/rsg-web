import {
  clearRecordedBeacons,
  clearSpeechLog,
  dispatchRuntimeInternetStatus,
  dispatchRuntimeLinkStatus,
  dispatchRuntimeLowGeneralMemory,
  dispatchRuntimeMemoryWarning,
  dispatchRuntimeResume,
  dispatchRuntimeScreensaverExited,
  dispatchRuntimeSuspend,
  getRecordedBeacons,
  getRuntimeSystemEventState,
  getSpeechLog,
  MEMORY_LEVEL,
  subscribeRuntimeSystemEvents,
  subscribeSignalBeacons,
  subscribeSpeechLog,
} from "../runtime/shims.js";

export interface SystemEventsSectionHandle {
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

export function createSystemEventsSection(doc: Document): SystemEventsSectionHandle {
  const container = doc.createElement("div");
  container.dataset.rsgHudSystemEvents = "";
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    paddingTop: "6px",
    borderTop: "1px solid rgba(148, 163, 184, 0.16)",
  });

  // ─── System Events Controls ────────────────────────────────────────────────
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

  const controlsHeader = doc.createElement("div");
  Object.assign(controlsHeader.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  });
  const controlsTitle = doc.createElement("div");
  controlsTitle.textContent = "System Events & Lifecycle";
  Object.assign(controlsTitle.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });

  const lifecycleBadge = doc.createElement("span");
  lifecycleBadge.dataset.rsgHudLifecycleState = "active";
  Object.assign(lifecycleBadge.style, {
    fontSize: "9px",
    padding: "1px 6px",
    borderRadius: "9999px",
    fontWeight: "700",
    background: "rgba(34, 197, 94, 0.22)",
    color: "#86efac",
  });

  controlsHeader.appendChild(controlsTitle);
  controlsHeader.appendChild(lifecycleBadge);
  controlsBox.appendChild(controlsHeader);

  // Lifecycle buttons
  const lifecycleRow = doc.createElement("div");
  Object.assign(lifecycleRow.style, { display: "flex", flexWrap: "wrap", gap: "4px" });

  const suspendHomeBtn = createSmallButton(doc, "Suspend (Home)");
  suspendHomeBtn.dataset.rsgHudLifecycleSuspend = "home";
  suspendHomeBtn.addEventListener("click", () => {
    dispatchRuntimeSuspend("home");
    render();
  });

  const suspendScreensaverBtn = createSmallButton(doc, "Suspend (Screensaver)");
  suspendScreensaverBtn.dataset.rsgHudLifecycleSuspend = "screensaver";
  suspendScreensaverBtn.addEventListener("click", () => {
    dispatchRuntimeSuspend("screensaver");
    render();
  });

  const resumeBtn = createSmallButton(doc, "Resume");
  resumeBtn.dataset.rsgHudLifecycleResume = "";
  resumeBtn.addEventListener("click", () => {
    dispatchRuntimeResume();
    render();
  });

  lifecycleRow.appendChild(suspendHomeBtn);
  lifecycleRow.appendChild(suspendScreensaverBtn);
  lifecycleRow.appendChild(resumeBtn);
  controlsBox.appendChild(lifecycleRow);

  // Network + Screensaver toggles
  const deviceRow = doc.createElement("div");
  Object.assign(deviceRow.style, { display: "flex", flexWrap: "wrap", gap: "4px" });

  const linkBtn = createSmallButton(doc, "Link: Up");
  linkBtn.dataset.rsgHudEventLink = "";
  linkBtn.addEventListener("click", () => {
    const state = getRuntimeSystemEventState();
    dispatchRuntimeLinkStatus(!state.linkStatus);
    render();
  });

  const internetBtn = createSmallButton(doc, "Internet: Up");
  internetBtn.dataset.rsgHudEventInternet = "";
  internetBtn.addEventListener("click", () => {
    const state = getRuntimeSystemEventState();
    dispatchRuntimeInternetStatus(!state.internetStatus);
    render();
  });

  const ssExitBtn = createSmallButton(doc, "Screensaver Exit");
  ssExitBtn.dataset.rsgHudEventScreensaverExit = "";
  ssExitBtn.addEventListener("click", () => {
    dispatchRuntimeScreensaverExited(true);
    render();
  });

  deviceRow.appendChild(linkBtn);
  deviceRow.appendChild(internetBtn);
  deviceRow.appendChild(ssExitBtn);
  controlsBox.appendChild(deviceRow);

  // Memory level + warning triggers
  const memoryRow = doc.createElement("div");
  Object.assign(memoryRow.style, { display: "flex", flexWrap: "wrap", gap: "4px" });

  const memNormalBtn = createSmallButton(doc, "Mem: Normal");
  memNormalBtn.dataset.rsgHudEventMemoryLevel = "normal";
  memNormalBtn.addEventListener("click", () => {
    dispatchRuntimeLowGeneralMemory(MEMORY_LEVEL.NORMAL);
    render();
  });

  const memLowBtn = createSmallButton(doc, "Mem: Low");
  memLowBtn.dataset.rsgHudEventMemoryLevel = "low";
  memLowBtn.addEventListener("click", () => {
    dispatchRuntimeLowGeneralMemory(MEMORY_LEVEL.LOW);
    render();
  });

  const memCritBtn = createSmallButton(doc, "Mem: Critical");
  memCritBtn.dataset.rsgHudEventMemoryLevel = "critical";
  memCritBtn.addEventListener("click", () => {
    dispatchRuntimeLowGeneralMemory(MEMORY_LEVEL.CRITICAL);
    render();
  });

  const memWarnBtn = createSmallButton(doc, "Warn 90%");
  memWarnBtn.dataset.rsgHudEventMemoryWarning = "";
  memWarnBtn.addEventListener("click", () => {
    dispatchRuntimeMemoryWarning({ memoryUsagePercent: 90 });
    render();
  });

  memoryRow.appendChild(memNormalBtn);
  memoryRow.appendChild(memLowBtn);
  memoryRow.appendChild(memCritBtn);
  memoryRow.appendChild(memWarnBtn);
  controlsBox.appendChild(memoryRow);

  container.appendChild(controlsBox);

  // ─── Signal Beacons Log ────────────────────────────────────────────────────
  const beaconsBox = doc.createElement("div");
  beaconsBox.dataset.rsgHudBeaconsSection = "";
  Object.assign(beaconsBox.style, {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  });

  const beaconsHeader = doc.createElement("div");
  Object.assign(beaconsHeader.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  });
  const beaconsTitle = doc.createElement("div");
  beaconsTitle.dataset.rsgHudBeaconsTitle = "";
  Object.assign(beaconsTitle.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });

  const beaconsClearBtn = createSmallButton(doc, "Clear");
  beaconsClearBtn.dataset.rsgHudBeaconsClear = "";
  beaconsClearBtn.addEventListener("click", () => {
    clearRecordedBeacons();
    render();
  });

  beaconsHeader.appendChild(beaconsTitle);
  beaconsHeader.appendChild(beaconsClearBtn);
  beaconsBox.appendChild(beaconsHeader);

  const beaconsList = doc.createElement("div");
  beaconsList.dataset.rsgHudBeaconsList = "";
  Object.assign(beaconsList.style, {
    maxHeight: "90px",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "3px",
    padding: "5px 6px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.78)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
    fontSize: "10px",
  });
  beaconsBox.appendChild(beaconsList);
  container.appendChild(beaconsBox);

  // ─── Speech Log (AudioGuide / TTS) ─────────────────────────────────────────
  const speechBox = doc.createElement("div");
  speechBox.dataset.rsgHudSpeechSection = "";
  Object.assign(speechBox.style, {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  });

  const speechHeader = doc.createElement("div");
  Object.assign(speechHeader.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  });
  const speechTitle = doc.createElement("div");
  speechTitle.dataset.rsgHudSpeechTitle = "";
  Object.assign(speechTitle.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });

  const speechClearBtn = createSmallButton(doc, "Clear");
  speechClearBtn.dataset.rsgHudSpeechClear = "";
  speechClearBtn.addEventListener("click", () => {
    clearSpeechLog();
    render();
  });

  speechHeader.appendChild(speechTitle);
  speechHeader.appendChild(speechClearBtn);
  speechBox.appendChild(speechHeader);

  const speechList = doc.createElement("div");
  speechList.dataset.rsgHudSpeechList = "";
  Object.assign(speechList.style, {
    maxHeight: "90px",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "3px",
    padding: "5px 6px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.78)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
    fontSize: "10px",
  });
  speechBox.appendChild(speechList);
  container.appendChild(speechBox);

  const styleToggle = (btn: HTMLButtonElement, active: boolean, activeColor = "#38bdf8") => {
    btn.style.border = active ? `1px solid ${activeColor}` : "1px solid rgba(148, 163, 184, 0.28)";
    btn.style.background = active ? "rgba(14, 165, 233, 0.24)" : "rgba(30, 41, 59, 0.85)";
    btn.style.color = active ? "#f8fafc" : "#cbd5e1";
  };

  const render = () => {
    const state = getRuntimeSystemEventState();

    lifecycleBadge.dataset.rsgHudLifecycleState = state.lifecycleState;
    lifecycleBadge.textContent = state.lifecycleState.toUpperCase();
    if (state.lifecycleState === "active") {
      lifecycleBadge.style.background = "rgba(34, 197, 94, 0.22)";
      lifecycleBadge.style.color = "#86efac";
    } else if (state.lifecycleState === "suspended") {
      lifecycleBadge.style.background = "rgba(239, 68, 68, 0.24)";
      lifecycleBadge.style.color = "#fecaca";
    } else {
      lifecycleBadge.style.background = "rgba(245, 158, 11, 0.24)";
      lifecycleBadge.style.color = "#fde68a";
    }

    linkBtn.textContent = state.linkStatus ? "Link: Up" : "Link: Down";
    linkBtn.dataset.rsgHudEventLinkActive = String(state.linkStatus);
    styleToggle(linkBtn, !state.linkStatus, "#f87171");

    internetBtn.textContent = state.internetStatus ? "Internet: Up" : "Internet: Down";
    internetBtn.dataset.rsgHudEventInternetActive = String(state.internetStatus);
    styleToggle(internetBtn, !state.internetStatus, "#f87171");

    styleToggle(memNormalBtn, state.generalMemoryLevel === MEMORY_LEVEL.NORMAL, "#38bdf8");
    styleToggle(memLowBtn, state.generalMemoryLevel === MEMORY_LEVEL.LOW, "#fbbf24");
    styleToggle(memCritBtn, state.generalMemoryLevel === MEMORY_LEVEL.CRITICAL, "#f87171");

    // Signal Beacons list
    const beacons = getRecordedBeacons();
    beaconsTitle.textContent =
      beacons.length > 0 ? `Signal Beacons (${beacons.length})` : "Signal Beacons";
    beaconsList.innerHTML = "";
    if (beacons.length === 0) {
      const empty = doc.createElement("div");
      empty.textContent = "No beacons signaled yet.";
      empty.style.color = "#64748b";
      beaconsList.appendChild(empty);
    } else {
      for (let i = beacons.length - 1; i >= 0; i--) {
        const entry = beacons[i];
        const row = doc.createElement("div");
        row.dataset.rsgHudBeaconItem = "";
        row.dataset.rsgHudBeaconName = entry.name;
        Object.assign(row.style, {
          display: "flex",
          justifyContent: "space-between",
          gap: "6px",
          color: "#e2e8f0",
          fontFamily: "ui-monospace, monospace",
        });
        const nameEl = doc.createElement("span");
        nameEl.textContent = entry.name;
        nameEl.style.color = "#7dd3fc";
        const timeEl = doc.createElement("span");
        timeEl.textContent = formatTime(entry.timestamp);
        timeEl.style.color = "#94a3b8";
        row.appendChild(nameEl);
        row.appendChild(timeEl);
        beaconsList.appendChild(row);
      }
    }

    // Speech log list
    const utterances = getSpeechLog();
    speechTitle.textContent =
      utterances.length > 0 ? `Speech Log (${utterances.length})` : "Speech Log (AudioGuide / TTS)";
    speechList.innerHTML = "";
    if (utterances.length === 0) {
      const empty = doc.createElement("div");
      empty.textContent = "No AudioGuide or TTS utterances captured.";
      empty.style.color = "#64748b";
      speechList.appendChild(empty);
    } else {
      for (let i = utterances.length - 1; i >= 0; i--) {
        const entry = utterances[i];
        const row = doc.createElement("div");
        row.dataset.rsgHudSpeechItem = "";
        row.dataset.rsgHudSpeechSource = entry.source;
        row.dataset.rsgHudSpeechType = entry.type;
        Object.assign(row.style, {
          display: "flex",
          justifyContent: "space-between",
          gap: "6px",
          color: "#e2e8f0",
        });
        const label = doc.createElement("span");
        const prefix = entry.source === "audioGuide" ? "AG" : "TTS";
        const detail =
          entry.type === "say"
            ? `"${entry.text ?? ""}"`
            : entry.type === "silence"
              ? `silence(${entry.durationMs ?? 0}ms)`
              : "flush()";
        label.textContent = `[${prefix}] ${detail}`;
        label.style.wordBreak = "break-word";
        const timeEl = doc.createElement("span");
        timeEl.textContent = formatTime(entry.timestamp);
        timeEl.style.color = "#94a3b8";
        timeEl.style.flexShrink = "0";
        row.appendChild(label);
        row.appendChild(timeEl);
        speechList.appendChild(row);
      }
    }
  };

  const unsubSystem = subscribeRuntimeSystemEvents(render);
  const unsubBeacons = subscribeSignalBeacons(render);
  const unsubSpeech = subscribeSpeechLog(render);

  return {
    element: container,
    render,
    destroy: () => {
      unsubSystem();
      unsubBeacons();
      unsubSpeech();
    },
  };
}
