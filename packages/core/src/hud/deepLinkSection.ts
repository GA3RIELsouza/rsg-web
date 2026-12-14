import { dispatchRuntimeInput, dispatchRuntimeLaunchParams } from "../runtime/shims.js";

export interface DeepLinkParamRow {
  key: string;
  value: string;
}

export interface DeepLinkSectionOptions {
  onLaunchParams?: (params: Record<string, string>) => void;
  onInputParams?: (params: Record<string, string>) => void;
}

export interface DeepLinkSectionHandle {
  element: HTMLDivElement;
  isOpen: () => boolean;
  setOpen: (open: boolean) => void;
  getParams: () => Record<string, string>;
  setRows: (rows: DeepLinkParamRow[]) => void;
  sendLaunch: () => Record<string, string>;
  sendInput: () => Record<string, string>;
}

const DEFAULT_ROWS: DeepLinkParamRow[] = [
  { key: "contentId", value: "" },
  { key: "mediaType", value: "" },
];

const QUICK_PRESETS: Array<{ id: string; label: string; rows: DeepLinkParamRow[] }> = [
  {
    id: "movie",
    label: "Movie",
    rows: [
      { key: "contentId", value: "movie-001" },
      { key: "mediaType", value: "movie" },
    ],
  },
  {
    id: "episode",
    label: "Episode",
    rows: [
      { key: "contentId", value: "episode-101" },
      { key: "mediaType", value: "episode" },
    ],
  },
  {
    id: "live",
    label: "Live",
    rows: [
      { key: "contentId", value: "live-01" },
      { key: "mediaType", value: "live" },
    ],
  },
];

function summarizeParams(params: Record<string, string>): string {
  const entries = Object.entries(params);
  if (entries.length === 0) {
    return "(empty)";
  }
  return entries.map(([k, v]) => `${k}=${v}`).join(", ");
}

export function createDeepLinkSection(
  doc: Document,
  options: DeepLinkSectionOptions = {}
): DeepLinkSectionHandle {
  let open = false;
  let rows: DeepLinkParamRow[] = DEFAULT_ROWS.map((r) => ({ ...r }));

  const container = doc.createElement("div");
  container.dataset.rsgHudDeeplink = "";
  container.dataset.rsgHudDeeplinkOpen = "false";
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "6px 8px",
    borderRadius: "8px",
    background: "rgba(30, 41, 59, 0.55)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
  });

  const toggleBtn = doc.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.tabIndex = -1;
  toggleBtn.dataset.rsgHudDeeplinkToggle = "";
  toggleBtn.setAttribute("aria-expanded", "false");
  Object.assign(toggleBtn.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    padding: "2px 2px",
    border: "none",
    background: "transparent",
    color: "#cbd5e1",
    fontSize: "11px",
    fontWeight: "600",
    cursor: "pointer",
    textAlign: "left",
  });
  toggleBtn.addEventListener("mousedown", (e) => e.preventDefault());

  const body = doc.createElement("div");
  body.dataset.rsgHudDeeplinkBody = "";
  Object.assign(body.style, {
    display: "none",
    flexDirection: "column",
    gap: "6px",
  });

  // Quick presets row
  const presetsRow = doc.createElement("div");
  presetsRow.dataset.rsgHudDeeplinkPresets = "";
  Object.assign(presetsRow.style, {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "4px",
  });

  const presetsLabel = doc.createElement("span");
  presetsLabel.textContent = "Presets:";
  Object.assign(presetsLabel.style, { fontSize: "10px", color: "#94a3b8" });
  presetsRow.appendChild(presetsLabel);

  for (const preset of QUICK_PRESETS) {
    const presetBtn = doc.createElement("button");
    presetBtn.type = "button";
    presetBtn.tabIndex = -1;
    presetBtn.textContent = preset.label;
    presetBtn.dataset.rsgHudDeeplinkPreset = preset.id;
    Object.assign(presetBtn.style, {
      padding: "2px 6px",
      borderRadius: "9999px",
      border: "1px solid rgba(148, 163, 184, 0.28)",
      background: "rgba(15, 23, 42, 0.85)",
      color: "#cbd5e1",
      fontSize: "10px",
      fontWeight: "600",
      cursor: "pointer",
    });
    presetBtn.addEventListener("mousedown", (e) => e.preventDefault());
    presetBtn.addEventListener("click", () => {
      rows = preset.rows.map((r) => ({ ...r }));
      renderRows();
    });
    presetsRow.appendChild(presetBtn);
  }
  body.appendChild(presetsRow);

  // Key=value parameter rows
  const rowsContainer = doc.createElement("div");
  rowsContainer.dataset.rsgHudDeeplinkRows = "";
  Object.assign(rowsContainer.style, {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    maxHeight: "120px",
    overflowY: "auto",
  });
  body.appendChild(rowsContainer);

  const makeInput = (value: string, placeholder: string) => {
    const input = doc.createElement("input");
    input.type = "text";
    input.value = value;
    input.placeholder = placeholder;
    Object.assign(input.style, {
      minWidth: "0",
      padding: "3px 6px",
      borderRadius: "4px",
      border: "1px solid rgba(148, 163, 184, 0.28)",
      background: "#0f172a",
      color: "#f1f5f9",
      fontSize: "11px",
      outline: "none",
    });
    return input;
  };

  const renderRows = (focusLastKey = false) => {
    rowsContainer.innerHTML = "";
    let lastKeyInput: HTMLInputElement | null = null;

    rows.forEach((row, index) => {
      const rowEl = doc.createElement("div");
      rowEl.dataset.rsgHudDeeplinkRow = String(index);
      Object.assign(rowEl.style, {
        display: "grid",
        gridTemplateColumns: "1fr 1fr auto",
        gap: "4px",
        alignItems: "center",
      });

      const keyInput = makeInput(row.key, "key");
      keyInput.dataset.rsgHudDeeplinkKey = String(index);
      keyInput.addEventListener("input", () => {
        row.key = keyInput.value;
      });
      lastKeyInput = keyInput;

      const valueInput = makeInput(row.value, "value");
      valueInput.dataset.rsgHudDeeplinkValue = String(index);
      valueInput.addEventListener("input", () => {
        row.value = valueInput.value;
      });

      const removeBtn = doc.createElement("button");
      removeBtn.type = "button";
      removeBtn.tabIndex = -1;
      removeBtn.textContent = "×";
      removeBtn.title = "Remove parameter";
      removeBtn.dataset.rsgHudDeeplinkRemove = String(index);
      Object.assign(removeBtn.style, {
        padding: "2px 6px",
        borderRadius: "4px",
        border: "1px solid rgba(239, 68, 68, 0.35)",
        background: "rgba(127, 29, 29, 0.45)",
        color: "#fecaca",
        fontSize: "11px",
        fontWeight: "700",
        cursor: "pointer",
        lineHeight: "1.2",
      });
      removeBtn.addEventListener("mousedown", (e) => e.preventDefault());
      removeBtn.addEventListener("click", () => {
        rows.splice(index, 1);
        renderRows();
      });

      rowEl.appendChild(keyInput);
      rowEl.appendChild(valueInput);
      rowEl.appendChild(removeBtn);
      rowsContainer.appendChild(rowEl);
    });

    if (focusLastKey && lastKeyInput) {
      (lastKeyInput as HTMLInputElement).focus();
    }
  };

  // Actions row (+ Add Param, Send Launch, Send Input)
  const actionsRow = doc.createElement("div");
  Object.assign(actionsRow.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "4px",
    flexWrap: "wrap",
  });

  const addBtn = doc.createElement("button");
  addBtn.type = "button";
  addBtn.tabIndex = -1;
  addBtn.textContent = "+ Add Param";
  addBtn.dataset.rsgHudDeeplinkAdd = "";
  Object.assign(addBtn.style, {
    padding: "3px 7px",
    borderRadius: "5px",
    border: "1px solid rgba(148, 163, 184, 0.28)",
    background: "rgba(30, 41, 59, 0.85)",
    color: "#cbd5e1",
    fontSize: "10px",
    fontWeight: "600",
    cursor: "pointer",
  });
  addBtn.addEventListener("mousedown", (e) => e.preventDefault());
  addBtn.addEventListener("click", () => {
    rows.push({ key: "", value: "" });
    renderRows(true);
  });

  const sendGroup = doc.createElement("div");
  Object.assign(sendGroup.style, { display: "inline-flex", gap: "4px" });

  const makeActionBtn = (label: string, accentColor: string, accentBg: string) => {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.tabIndex = -1;
    btn.textContent = label;
    Object.assign(btn.style, {
      padding: "3px 8px",
      borderRadius: "5px",
      border: `1px solid ${accentColor}`,
      background: accentBg,
      color: "#f8fafc",
      fontSize: "10px",
      fontWeight: "600",
      cursor: "pointer",
    });
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    return btn;
  };

  const launchBtn = makeActionBtn(
    "Send Launch",
    "rgba(56, 189, 248, 0.55)",
    "rgba(14, 165, 233, 0.28)"
  );
  launchBtn.dataset.rsgHudDeeplinkLaunch = "";

  const inputBtn = makeActionBtn(
    "Send Input",
    "rgba(52, 211, 153, 0.55)",
    "rgba(16, 185, 129, 0.25)"
  );
  inputBtn.dataset.rsgHudDeeplinkInput = "";

  sendGroup.appendChild(launchBtn);
  sendGroup.appendChild(inputBtn);
  actionsRow.appendChild(addBtn);
  actionsRow.appendChild(sendGroup);
  body.appendChild(actionsRow);

  // Inline status readout
  const statusEl = doc.createElement("div");
  statusEl.dataset.rsgHudDeeplinkStatus = "";
  Object.assign(statusEl.style, {
    display: "none",
    padding: "4px 6px",
    borderRadius: "4px",
    background: "rgba(2, 6, 23, 0.78)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
    fontSize: "10px",
    lineHeight: "1.35",
    color: "#cbd5e1",
    wordBreak: "break-word",
  });
  body.appendChild(statusEl);

  const collectParams = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const row of rows) {
      const k = row.key.trim();
      if (k.length > 0) {
        out[k] = row.value;
      }
    }
    return out;
  };

  const updateStatus = (
    action: "launch" | "input",
    params: Record<string, string>,
    runtimeHandled: boolean,
    callbackHandled: boolean
  ) => {
    const handled = runtimeHandled || callbackHandled;
    const handlers: string[] = [];
    if (runtimeHandled) {
      handlers.push(action === "launch" ? "LaunchConfig" : "Input");
    }
    if (callbackHandled) {
      handlers.push("preview");
    }
    const handlerText =
      handlers.length > 0 ? `handled by ${handlers.join(" + ")}` : "no listener registered";
    const prefix = action === "launch" ? "Launch" : "Input";
    statusEl.style.display = "block";
    statusEl.dataset.rsgHudDeeplinkLastAction = action;
    statusEl.dataset.rsgHudDeeplinkLastHandled = String(handled);
    statusEl.style.color = handled ? "#6ee7b7" : "#fcd34d";
    statusEl.textContent = `${prefix} sent: ${summarizeParams(params)} · ${handlerText}`;
  };

  const sendLaunch = (): Record<string, string> => {
    const params = collectParams();
    const runtimeHandled = dispatchRuntimeLaunchParams(params);
    const hasCallback = typeof options.onLaunchParams === "function";
    if (hasCallback) {
      options.onLaunchParams!({ ...params });
    }
    updateStatus("launch", params, runtimeHandled, hasCallback);
    return params;
  };

  const sendInput = (): Record<string, string> => {
    const params = collectParams();
    const runtimeHandled = dispatchRuntimeInput(params);
    const hasCallback = typeof options.onInputParams === "function";
    if (hasCallback) {
      options.onInputParams!({ ...params });
    }
    updateStatus("input", params, runtimeHandled, hasCallback);
    return params;
  };

  launchBtn.addEventListener("click", () => {
    sendLaunch();
  });
  inputBtn.addEventListener("click", () => {
    sendInput();
  });

  const updateUi = () => {
    container.dataset.rsgHudDeeplinkOpen = String(open);
    toggleBtn.setAttribute("aria-expanded", String(open));
    toggleBtn.textContent = open ? "▾ Deep-Link & Input" : "▸ Deep-Link & Input";
    body.style.display = open ? "flex" : "none";
  };

  const setOpen = (next: boolean) => {
    open = next;
    updateUi();
  };

  toggleBtn.addEventListener("click", () => {
    setOpen(!open);
  });

  container.appendChild(toggleBtn);
  container.appendChild(body);
  renderRows();
  updateUi();

  return {
    element: container,
    isOpen: () => open,
    setOpen,
    getParams: collectParams,
    setRows: (nextRows) => {
      rows = nextRows.map((r) => ({ ...r }));
      renderRows();
    },
    sendLaunch,
    sendInput,
  };
}
