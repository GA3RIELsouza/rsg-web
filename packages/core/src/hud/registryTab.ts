import { getRuntimeRegistry } from "../runtime/shims.js";

export interface RegistryTabHandle {
  element: HTMLDivElement;
  render: () => void;
}

export function createRegistryTab(doc: Document): RegistryTabHandle {
  const container = doc.createElement("div");
  container.dataset.rsgHudRegistryPanel = "";
  Object.assign(container.style, {
    display: "none",
    flexDirection: "column",
    gap: "8px",
    flex: "1 1 0",
    minHeight: "0",
  });

  const headerRow = doc.createElement("div");
  Object.assign(headerRow.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  });

  const titleEl = doc.createElement("div");
  titleEl.textContent = "Registry Inspector";
  Object.assign(titleEl.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });

  const headerActions = doc.createElement("div");
  Object.assign(headerActions.style, { display: "inline-flex", gap: "4px" });

  const makeSmallBtn = (label: string, danger = false) => {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.tabIndex = -1;
    btn.textContent = label;
    Object.assign(btn.style, {
      padding: "2px 7px",
      borderRadius: "5px",
      border: danger ? "1px solid rgba(239, 68, 68, 0.4)" : "1px solid rgba(148, 163, 184, 0.28)",
      background: danger ? "rgba(127, 29, 29, 0.45)" : "rgba(30, 41, 59, 0.85)",
      color: danger ? "#fecaca" : "#cbd5e1",
      fontSize: "10px",
      fontWeight: "600",
      cursor: "pointer",
    });
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    return btn;
  };

  const refreshBtn = makeSmallBtn("Refresh");
  refreshBtn.dataset.rsgHudRegistryRefresh = "";

  const clearAllBtn = makeSmallBtn("Clear All", true);
  clearAllBtn.dataset.rsgHudRegistryClearAll = "";

  headerActions.appendChild(refreshBtn);
  headerActions.appendChild(clearAllBtn);
  headerRow.appendChild(titleEl);
  headerRow.appendChild(headerActions);
  container.appendChild(headerRow);

  // Add Entry Form
  const addForm = doc.createElement("form");
  addForm.dataset.rsgHudRegistryAddForm = "";
  Object.assign(addForm.style, {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "4px",
    padding: "6px",
    borderRadius: "6px",
    background: "rgba(30, 41, 59, 0.55)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
  });

  const makeInput = (placeholder: string) => {
    const input = doc.createElement("input");
    input.type = "text";
    input.placeholder = placeholder;
    Object.assign(input.style, {
      minWidth: "0",
      padding: "4px 6px",
      borderRadius: "4px",
      border: "1px solid rgba(148, 163, 184, 0.28)",
      background: "#0f172a",
      color: "#f1f5f9",
      fontSize: "11px",
      outline: "none",
    });
    return input;
  };

  const sectionInput = makeInput("Section");
  sectionInput.dataset.rsgHudRegistryAddSection = "";

  const keyInput = makeInput("Key");
  keyInput.dataset.rsgHudRegistryAddKey = "";

  const valueInput = makeInput("Value");
  valueInput.dataset.rsgHudRegistryAddValue = "";

  const addSubmitBtn = doc.createElement("button");
  addSubmitBtn.type = "submit";
  addSubmitBtn.tabIndex = -1;
  addSubmitBtn.textContent = "Add Entry";
  addSubmitBtn.dataset.rsgHudRegistryAddSubmit = "";
  Object.assign(addSubmitBtn.style, {
    padding: "4px 8px",
    borderRadius: "4px",
    border: "1px solid rgba(56, 189, 248, 0.45)",
    background: "rgba(14, 165, 233, 0.25)",
    color: "#f0f9ff",
    fontSize: "11px",
    fontWeight: "600",
    cursor: "pointer",
  });

  addForm.appendChild(sectionInput);
  addForm.appendChild(keyInput);
  addForm.appendChild(valueInput);
  addForm.appendChild(addSubmitBtn);
  container.appendChild(addForm);

  // Sections Container
  const sectionsList = doc.createElement("div");
  sectionsList.dataset.rsgHudRegistrySections = "";
  Object.assign(sectionsList.style, {
    flex: "1 1 0",
    minHeight: "100px",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "6px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.72)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
  });
  container.appendChild(sectionsList);

  const render = () => {
    sectionsList.innerHTML = "";
    const registry = getRuntimeRegistry();
    if (!registry) {
      const unavailable = doc.createElement("div");
      unavailable.dataset.rsgHudRegistryEmpty = "";
      unavailable.textContent = "Runtime Registry is not initialized.";
      unavailable.style.color = "#64748b";
      sectionsList.appendChild(unavailable);
      return;
    }

    const sections = registry
      .getSectionList()
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));

    if (sections.length === 0) {
      const empty = doc.createElement("div");
      empty.dataset.rsgHudRegistryEmpty = "";
      empty.textContent = "No registry entries stored.";
      Object.assign(empty.style, { color: "#64748b", fontSize: "11px", padding: "6px 2px" });
      sectionsList.appendChild(empty);
      return;
    }

    for (const section of sections) {
      const sectionCard = doc.createElement("div");
      sectionCard.dataset.rsgHudRegistrySection = section.name;
      Object.assign(sectionCard.style, {
        display: "flex",
        flexDirection: "column",
        gap: "4px",
        padding: "6px",
        borderRadius: "5px",
        background: "rgba(15, 23, 42, 0.85)",
        border: "1px solid rgba(148, 163, 184, 0.16)",
      });

      const keys = section.getKeyList().slice().sort((a, b) => a.localeCompare(b));

      const secHeader = doc.createElement("div");
      Object.assign(secHeader.style, {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "6px",
      });

      const secTitle = doc.createElement("span");
      secTitle.textContent = `${section.name} (${keys.length})`;
      Object.assign(secTitle.style, { fontSize: "11px", fontWeight: "700", color: "#7dd3fc" });

      const clearSecBtn = makeSmallBtn("Clear Section", true);
      clearSecBtn.dataset.rsgHudRegistryClearSection = section.name;
      clearSecBtn.addEventListener("click", () => {
        registry.delete(section.name);
        render();
      });

      secHeader.appendChild(secTitle);
      secHeader.appendChild(clearSecBtn);
      sectionCard.appendChild(secHeader);

      if (keys.length === 0) {
        const emptySec = doc.createElement("div");
        emptySec.textContent = "(empty section)";
        Object.assign(emptySec.style, { fontSize: "10px", color: "#64748b" });
        sectionCard.appendChild(emptySec);
      } else {
        for (const key of keys) {
          const entryRow = doc.createElement("div");
          entryRow.dataset.rsgHudRegistryEntry = "";
          entryRow.dataset.rsgHudRegistrySectionName = section.name;
          entryRow.dataset.rsgHudRegistryKey = key;
          Object.assign(entryRow.style, {
            display: "flex",
            alignItems: "center",
            gap: "4px",
          });

          const keyLabel = doc.createElement("span");
          keyLabel.textContent = key;
          keyLabel.title = key;
          Object.assign(keyLabel.style, {
            fontSize: "10px",
            color: "#cbd5e1",
            maxWidth: "90px",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            flexShrink: "0",
          });

          const editInput = doc.createElement("input");
          editInput.type = "text";
          editInput.value = section.read(key) ?? "";
          editInput.dataset.rsgHudRegistryValueInput = "";
          editInput.dataset.rsgHudRegistrySectionName = section.name;
          editInput.dataset.rsgHudRegistryKey = key;
          Object.assign(editInput.style, {
            flex: "1 1 0",
            minWidth: "0",
            padding: "2px 5px",
            borderRadius: "4px",
            border: "1px solid rgba(148, 163, 184, 0.25)",
            background: "#020617",
            color: "#f8fafc",
            fontSize: "10px",
            outline: "none",
          });

          const persistValue = () => {
            section.write(key, editInput.value);
          };
          editInput.addEventListener("input", persistValue);
          editInput.addEventListener("change", persistValue);

          const delBtn = makeSmallBtn("✕", true);
          delBtn.title = `Delete ${key}`;
          delBtn.dataset.rsgHudRegistryDeleteKey = key;
          delBtn.dataset.rsgHudRegistrySectionName = section.name;
          delBtn.addEventListener("click", () => {
            section.delete(key);
            render();
          });

          entryRow.appendChild(keyLabel);
          entryRow.appendChild(editInput);
          entryRow.appendChild(delBtn);
          sectionCard.appendChild(entryRow);
        }
      }

      sectionsList.appendChild(sectionCard);
    }
  };

  addForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const registry = getRuntimeRegistry();
    const sectionName = sectionInput.value.trim();
    const keyName = keyInput.value.trim();
    if (!registry || !sectionName || !keyName) {
      return;
    }
    registry.create(sectionName).write(keyName, valueInput.value);
    sectionInput.value = "";
    keyInput.value = "";
    valueInput.value = "";
    render();
  });

  refreshBtn.addEventListener("click", () => {
    render();
  });

  clearAllBtn.addEventListener("click", () => {
    const registry = getRuntimeRegistry();
    if (!registry) {
      return;
    }
    for (const section of registry.getSectionList()) {
      registry.delete(section.name);
    }
    render();
  });

  return {
    element: container,
    render,
  };
}
