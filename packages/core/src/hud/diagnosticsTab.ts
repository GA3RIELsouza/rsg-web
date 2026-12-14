import type { RuntimeDiagnostic, RuntimeDiagnosticCategory } from "../diagnostics.js";
import type { HostNode } from "../nodes.js";
import type { DomTreeHost } from "../treeApi.js";
import { createChannelStoreSection } from "./channelStoreSection.js";
import { createSystemEventsSection } from "./systemEventsSection.js";
import { isNodeInTree } from "./utils.js";

export type DiagnosticsFilter = "all" | RuntimeDiagnosticCategory;

export interface DiagnosticsTabOptions {
  doc: Document;
  host: DomTreeHost;
  onInspectNode: (node: HostNode) => void;
}

export interface DiagnosticsTabHandle {
  element: HTMLDivElement;
  render: () => void;
  getActiveFilter: () => DiagnosticsFilter;
  setActiveFilter: (filter: DiagnosticsFilter) => void;
  destroy: () => void;
}

const FILTER_OPTIONS: Array<{ id: DiagnosticsFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "unknown-node", label: "Nodes" },
  { id: "poster-load", label: "Posters" },
  { id: "font-load", label: "Fonts" },
  { id: "unsupported-singleton", label: "Singletons" },
];

function categoryLabel(category: RuntimeDiagnosticCategory): string {
  switch (category) {
    case "unknown-node":
      return "Node";
    case "poster-load":
      return "Poster";
    case "font-load":
      return "Font";
    case "unsupported-singleton":
      return "Singleton";
  }
}

function buildMetadataText(entry: RuntimeDiagnostic): string {
  const parts: string[] = [];
  if (entry.tag) {
    parts.push(entry.nodeId ? `<${entry.tag}#${entry.nodeId}>` : `<${entry.tag}>`);
  } else if (entry.nodeId) {
    parts.push(`#${entry.nodeId}`);
  }
  if (entry.singletonName) {
    parts.push(`singleton: ${entry.singletonName}`);
  }
  if (entry.uri) {
    parts.push(`uri: ${entry.uri}`);
  }
  if (entry.resolvedUrl && entry.resolvedUrl !== entry.uri) {
    parts.push(`url: ${entry.resolvedUrl}`);
  }
  return parts.join(" · ");
}

export function createDiagnosticsTab(options: DiagnosticsTabOptions): DiagnosticsTabHandle {
  const { doc, host, onInspectNode } = options;
  let activeFilter: DiagnosticsFilter = "all";

  const container = doc.createElement("div");
  container.dataset.rsgHudDiagnosticsPanel = "";
  Object.assign(container.style, {
    display: "none",
    flexDirection: "column",
    gap: "8px",
    flex: "1 1 0",
    minHeight: "0",
  });

  // Header row with title and Clear button
  const headerRow = doc.createElement("div");
  Object.assign(headerRow.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  });

  const titleEl = doc.createElement("div");
  titleEl.textContent = "Runtime Diagnostics";
  Object.assign(titleEl.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });

  const clearBtn = doc.createElement("button");
  clearBtn.type = "button";
  clearBtn.tabIndex = -1;
  clearBtn.textContent = "Clear";
  clearBtn.dataset.rsgHudDiagClear = "";
  Object.assign(clearBtn.style, {
    padding: "2px 8px",
    borderRadius: "5px",
    border: "1px solid rgba(148, 163, 184, 0.28)",
    background: "rgba(30, 41, 59, 0.85)",
    color: "#cbd5e1",
    fontSize: "10px",
    fontWeight: "600",
    cursor: "pointer",
  });
  clearBtn.addEventListener("mousedown", (e) => e.preventDefault());
  clearBtn.addEventListener("click", () => {
    host.clearDiagnostics();
    render();
  });

  headerRow.appendChild(titleEl);
  headerRow.appendChild(clearBtn);
  container.appendChild(headerRow);

  // Category filter pills
  const filterRow = doc.createElement("div");
  filterRow.dataset.rsgHudDiagFilters = "";
  Object.assign(filterRow.style, {
    display: "flex",
    flexWrap: "wrap",
    gap: "4px",
  });

  const filterButtons = new Map<DiagnosticsFilter, HTMLButtonElement>();
  for (const def of FILTER_OPTIONS) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.tabIndex = -1;
    btn.textContent = def.label;
    btn.dataset.rsgHudDiagFilter = def.id;
    Object.assign(btn.style, {
      padding: "2px 7px",
      borderRadius: "9999px",
      border: "1px solid rgba(148, 163, 184, 0.25)",
      background: "rgba(30, 41, 59, 0.85)",
      color: "#cbd5e1",
      fontSize: "10px",
      fontWeight: "600",
      cursor: "pointer",
    });
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      activeFilter = def.id;
      render();
    });
    filterButtons.set(def.id, btn);
    filterRow.appendChild(btn);
  }
  container.appendChild(filterRow);

  // Console warnings toggle
  const consoleRow = doc.createElement("label");
  Object.assign(consoleRow.style, {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    cursor: "pointer",
    fontSize: "11px",
    color: "#cbd5e1",
  });
  const consoleCheckbox = doc.createElement("input");
  consoleCheckbox.type = "checkbox";
  consoleCheckbox.checked = host.diagnostics.isConsoleWarningsEnabled();
  consoleCheckbox.dataset.rsgHudDiagConsoleToggle = "";
  consoleCheckbox.addEventListener("change", () => {
    host.diagnostics.setConsoleWarningsEnabled(consoleCheckbox.checked);
  });
  consoleRow.appendChild(consoleCheckbox);
  consoleRow.appendChild(doc.createTextNode("Log to Console"));
  container.appendChild(consoleRow);

  // Diagnostics list
  const listEl = doc.createElement("div");
  listEl.dataset.rsgHudDiagList = "";
  Object.assign(listEl.style, {
    flex: "1 1 0",
    minHeight: "110px",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "6px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.78)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
  });
  container.appendChild(listEl);

  const systemEventsSection = createSystemEventsSection(doc);
  container.appendChild(systemEventsSection.element);

  const channelStoreSection = createChannelStoreSection(doc, host.channelStore);
  container.appendChild(channelStoreSection.element);

  const render = () => {
    systemEventsSection.render();
    channelStoreSection.render();
    const all = host.getDiagnostics();
    consoleCheckbox.checked = host.diagnostics.isConsoleWarningsEnabled();

    const categoryCounts: Record<DiagnosticsFilter, number> = {
      all: 0,
      "unknown-node": 0,
      "poster-load": 0,
      "font-load": 0,
      "unsupported-singleton": 0,
    };
    for (const item of all) {
      categoryCounts.all += item.count;
      categoryCounts[item.category] += item.count;
    }

    for (const def of FILTER_OPTIONS) {
      const btn = filterButtons.get(def.id);
      if (!btn) {
        continue;
      }
      const isCurrent = activeFilter === def.id;
      const count = categoryCounts[def.id];
      btn.dataset.rsgHudDiagFilterActive = String(isCurrent);
      btn.textContent = count > 0 ? `${def.label} (${count})` : def.label;
      btn.style.border = isCurrent ? "1px solid #38bdf8" : "1px solid rgba(148, 163, 184, 0.25)";
      btn.style.background = isCurrent ? "rgba(14, 165, 233, 0.26)" : "rgba(30, 41, 59, 0.85)";
      btn.style.color = isCurrent ? "#f8fafc" : "#cbd5e1";
    }

    const filtered =
      activeFilter === "all" ? all : all.filter((item) => item.category === activeFilter);

    listEl.innerHTML = "";
    if (filtered.length === 0) {
      const empty = doc.createElement("div");
      empty.dataset.rsgHudDiagEmpty = "";
      empty.textContent =
        all.length === 0
          ? "No runtime warnings or asset errors recorded."
          : "No diagnostics in this category.";
      Object.assign(empty.style, {
        color: "#64748b",
        fontSize: "11px",
        padding: "8px 4px",
      });
      listEl.appendChild(empty);
      return;
    }

    for (let i = filtered.length - 1; i >= 0; i--) {
      const entry = filtered[i];
      const isError = entry.severity === "error";

      const card = doc.createElement("div");
      card.dataset.rsgHudDiagItem = "";
      card.dataset.rsgHudDiagId = entry.id;
      card.dataset.rsgHudDiagCategory = entry.category;
      card.dataset.rsgHudDiagSeverity = entry.severity;
      card.dataset.rsgHudDiagCount = String(entry.count);
      Object.assign(card.style, {
        display: "flex",
        flexDirection: "column",
        gap: "4px",
        padding: "6px 8px",
        borderRadius: "5px",
        background: isError ? "rgba(127, 29, 29, 0.24)" : "rgba(120, 53, 15, 0.24)",
        border: isError
          ? "1px solid rgba(248, 113, 113, 0.35)"
          : "1px solid rgba(251, 191, 36, 0.35)",
      });

      const topRow = doc.createElement("div");
      Object.assign(topRow.style, {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "6px",
        flexWrap: "wrap",
      });

      const badgesGroup = doc.createElement("div");
      Object.assign(badgesGroup.style, {
        display: "inline-flex",
        alignItems: "center",
        gap: "4px",
        flexWrap: "wrap",
      });

      const sevBadge = doc.createElement("span");
      sevBadge.textContent = isError ? "ERROR" : "WARN";
      Object.assign(sevBadge.style, {
        fontSize: "9px",
        padding: "1px 5px",
        borderRadius: "3px",
        fontWeight: "700",
        background: isError ? "rgba(239, 68, 68, 0.28)" : "rgba(245, 158, 11, 0.28)",
        color: isError ? "#fecaca" : "#fde68a",
      });
      badgesGroup.appendChild(sevBadge);

      const catBadge = doc.createElement("span");
      catBadge.textContent = categoryLabel(entry.category);
      Object.assign(catBadge.style, {
        fontSize: "9px",
        padding: "1px 5px",
        borderRadius: "3px",
        fontWeight: "600",
        background: "rgba(30, 41, 59, 0.9)",
        color: "#cbd5e1",
        border: "1px solid rgba(148, 163, 184, 0.25)",
      });
      badgesGroup.appendChild(catBadge);

      if (entry.count > 1) {
        const countBadge = doc.createElement("span");
        countBadge.dataset.rsgHudDiagCountBadge = "";
        countBadge.textContent = `×${entry.count}`;
        Object.assign(countBadge.style, {
          fontSize: "9px",
          padding: "1px 5px",
          borderRadius: "9999px",
          fontWeight: "700",
          background: "rgba(56, 189, 248, 0.22)",
          color: "#bae6fd",
        });
        badgesGroup.appendChild(countBadge);
      }

      topRow.appendChild(badgesGroup);

      const liveNode = entry.nodeRef ? host.getNode(entry.nodeRef) : undefined;
      if (liveNode && isNodeInTree(host.rootNode, liveNode)) {
        const inspectBtn = doc.createElement("button");
        inspectBtn.type = "button";
        inspectBtn.tabIndex = -1;
        inspectBtn.textContent = "Inspect Node";
        inspectBtn.dataset.rsgHudDiagInspect = "";
        Object.assign(inspectBtn.style, {
          padding: "2px 6px",
          borderRadius: "4px",
          border: "1px solid rgba(56, 189, 248, 0.45)",
          background: "rgba(14, 165, 233, 0.22)",
          color: "#e0f2fe",
          fontSize: "10px",
          fontWeight: "600",
          cursor: "pointer",
        });
        inspectBtn.addEventListener("mousedown", (e) => e.preventDefault());
        inspectBtn.addEventListener("click", () => {
          onInspectNode(liveNode);
        });
        topRow.appendChild(inspectBtn);
      }

      card.appendChild(topRow);

      const msgEl = doc.createElement("div");
      msgEl.dataset.rsgHudDiagMessage = "";
      msgEl.textContent = entry.message;
      Object.assign(msgEl.style, {
        fontSize: "11px",
        lineHeight: "1.35",
        color: "#f1f5f9",
        wordBreak: "break-word",
      });
      card.appendChild(msgEl);

      const metaText = buildMetadataText(entry);
      if (metaText) {
        const metaEl = doc.createElement("div");
        metaEl.dataset.rsgHudDiagMeta = "";
        metaEl.textContent = metaText;
        Object.assign(metaEl.style, {
          fontSize: "10px",
          color: "#94a3b8",
          wordBreak: "break-all",
        });
        card.appendChild(metaEl);
      }

      listEl.appendChild(card);
    }
  };

  return {
    element: container,
    render,
    getActiveFilter: () => activeFilter,
    setActiveFilter: (filter) => {
      activeFilter = filter;
      render();
    },
    destroy: () => {
      systemEventsSection.destroy();
      channelStoreSection.destroy();
    },
  };
}
