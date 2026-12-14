import type { HostNode } from "../nodes.js";
import type { DomTreeHost } from "../treeApi.js";
import {
  buildTreeFilterResult,
  computeNodePath,
  copyTextToClipboard,
  findFocusedNode,
  formatPropValue,
  isNodeInTree,
} from "./utils.js";

export interface InspectorTabOptions {
  doc: Document;
  host: DomTreeHost;
  getSelectedNode: () => HostNode | null;
  setSelectedNode: (node: HostNode | null) => void;
  onMutated: () => void;
}

export interface InspectorTabHandle {
  element: HTMLDivElement;
  render: () => void;
  destroy: () => void;
}

export function createInspectorTab(options: InspectorTabOptions): InspectorTabHandle {
  const { doc, host, getSelectedNode, setSelectedNode, onMutated } = options;
  let searchQuery = "";
  let copyFeedbackTimer: ReturnType<typeof setTimeout> | null = null;
  let activeInspectNode: HostNode | null = null;

  const container = doc.createElement("div");
  container.dataset.rsgHudInspectorPanel = "";
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    flex: "1 1 0",
    minHeight: "0",
  });

  const treeHeader = doc.createElement("div");
  Object.assign(treeHeader.style, {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  });

  const treeTitle = doc.createElement("div");
  treeTitle.textContent = "SceneGraph Tree";
  Object.assign(treeTitle.style, { fontSize: "11px", color: "#94a3b8", fontWeight: "600" });
  treeHeader.appendChild(treeTitle);

  const matchCountEl = doc.createElement("span");
  matchCountEl.dataset.rsgHudTreeMatchCount = "";
  Object.assign(matchCountEl.style, {
    fontSize: "10px",
    color: "#7dd3fc",
    display: "none",
  });
  treeHeader.appendChild(matchCountEl);
  container.appendChild(treeHeader);

  const searchRow = doc.createElement("div");
  Object.assign(searchRow.style, {
    display: "flex",
    alignItems: "center",
    gap: "4px",
  });

  const searchInput = doc.createElement("input");
  searchInput.type = "search";
  searchInput.placeholder = "Filter by tag, id, or text...";
  searchInput.dataset.rsgHudTreeSearch = "";
  Object.assign(searchInput.style, {
    flex: "1 1 0",
    minWidth: "0",
    padding: "4px 8px",
    borderRadius: "6px",
    border: "1px solid rgba(148, 163, 184, 0.28)",
    background: "#0f172a",
    color: "#f1f5f9",
    fontSize: "11px",
    outline: "none",
  });

  const clearSearchBtn = doc.createElement("button");
  clearSearchBtn.type = "button";
  clearSearchBtn.tabIndex = -1;
  clearSearchBtn.textContent = "Clear";
  clearSearchBtn.dataset.rsgHudTreeSearchClear = "";
  Object.assign(clearSearchBtn.style, {
    padding: "4px 7px",
    borderRadius: "6px",
    border: "1px solid rgba(148, 163, 184, 0.28)",
    background: "rgba(30, 41, 59, 0.85)",
    color: "#cbd5e1",
    fontSize: "10px",
    fontWeight: "600",
    cursor: "pointer",
    display: "none",
  });
  clearSearchBtn.addEventListener("mousedown", (e) => e.preventDefault());

  searchRow.appendChild(searchInput);
  searchRow.appendChild(clearSearchBtn);
  container.appendChild(searchRow);

  const treeList = doc.createElement("div");
  treeList.dataset.rsgHudTree = "";
  Object.assign(treeList.style, {
    flex: "1 1 0",
    minHeight: "90px",
    overflowY: "auto",
    padding: "6px",
    borderRadius: "6px",
    background: "rgba(2, 6, 23, 0.7)",
    border: "1px solid rgba(148, 163, 184, 0.16)",
  });
  container.appendChild(treeList);

  const actionsBar = doc.createElement("div");
  actionsBar.dataset.rsgHudNodeActions = "";
  Object.assign(actionsBar.style, {
    display: "flex",
    alignItems: "center",
    gap: "6px",
  });

  const makeActionButton = (label: string) => {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.tabIndex = -1;
    btn.textContent = label;
    Object.assign(btn.style, {
      padding: "3px 8px",
      borderRadius: "5px",
      border: "1px solid rgba(148, 163, 184, 0.28)",
      background: "rgba(30, 41, 59, 0.9)",
      color: "#e2e8f0",
      fontSize: "10px",
      fontWeight: "600",
      cursor: "pointer",
    });
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    return btn;
  };

  const toggleVisibleBtn = makeActionButton("Toggle Visible");
  toggleVisibleBtn.dataset.rsgHudActionToggleVisible = "";

  const copyPathBtn = makeActionButton("Copy Path");
  copyPathBtn.dataset.rsgHudActionCopyPath = "";

  actionsBar.appendChild(toggleVisibleBtn);
  actionsBar.appendChild(copyPathBtn);
  container.appendChild(actionsBar);

  const propsBox = doc.createElement("pre");
  propsBox.dataset.rsgHudProps = "";
  Object.assign(propsBox.style, {
    margin: "0",
    maxHeight: "150px",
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
  container.appendChild(propsBox);

  const updateActionButtons = (target: HostNode | null) => {
    const disabled = !target || target === host.rootNode;
    toggleVisibleBtn.disabled = disabled;
    copyPathBtn.disabled = !target;
    toggleVisibleBtn.style.opacity = disabled ? "0.45" : "1";
    toggleVisibleBtn.style.cursor = disabled ? "not-allowed" : "pointer";
    copyPathBtn.style.opacity = !target ? "0.45" : "1";
    copyPathBtn.style.cursor = !target ? "not-allowed" : "pointer";

    if (target && !disabled) {
      const isVisible = target.props.visible !== false;
      toggleVisibleBtn.dataset.rsgHudNodeVisible = String(isVisible);
      toggleVisibleBtn.textContent = isVisible ? "Hide Node" : "Show Node";
    } else {
      delete toggleVisibleBtn.dataset.rsgHudNodeVisible;
      toggleVisibleBtn.textContent = "Toggle Visible";
    }
  };

  const renderProps = (target: HostNode | null) => {
    activeInspectNode = target;
    updateActionButtons(target);

    if (!target) {
      delete propsBox.dataset.rsgHudHasRuntimeFields;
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

    const runtimeEntries = target.runtimeFields ? Object.entries(target.runtimeFields) : [];
    if (runtimeEntries.length > 0) {
      propsBox.dataset.rsgHudHasRuntimeFields = "true";
      lines.push("");
      lines.push("Runtime Fields:");
      for (const [k, v] of runtimeEntries) {
        lines.push(`  ${k}: ${formatPropValue(v)}`);
      }
    } else {
      propsBox.dataset.rsgHudHasRuntimeFields = "false";
    }

    propsBox.textContent = lines.join("\n");
  };

  const render = () => {
    treeList.innerHTML = "";

    let selected = getSelectedNode();
    if (selected && !isNodeInTree(host.rootNode, selected)) {
      selected = null;
      setSelectedNode(null);
    }

    const focused = findFocusedNode(host.rootNode);
    const currentInspectNode = selected ?? focused;
    const trimmedQuery = searchQuery.trim();
    const isFiltering = trimmedQuery.length > 0;
    const filterResult = isFiltering ? buildTreeFilterResult(host.rootNode, trimmedQuery) : null;

    clearSearchBtn.style.display = isFiltering ? "inline-block" : "none";
    if (filterResult) {
      const count = filterResult.matched.size;
      matchCountEl.style.display = "inline";
      matchCountEl.textContent = `${count} ${count === 1 ? "match" : "matches"}`;
    } else {
      matchCountEl.style.display = "none";
      matchCountEl.textContent = "";
    }

    const appendRows = (node: HostNode, depth: number) => {
      if (filterResult && !filterResult.visible.has(node)) {
        return;
      }

      const row = doc.createElement("div");
      const id = typeof node.props.id === "string" ? node.props.id : "";
      row.dataset.rsgHudNode = "";
      row.dataset.rsgHudNodeTag = node.tag;
      if (id) {
        row.dataset.rsgHudNodeId = id;
      }
      row.dataset.rsgHudNodeFocused = String(node.focused);

      const isSelected = node === currentInspectNode;
      row.dataset.rsgHudNodeSelected = String(isSelected);
      const isDirectMatch = Boolean(filterResult?.matched.has(node));
      if (isFiltering) {
        row.dataset.rsgHudNodeMatch = String(isDirectMatch);
      }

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
            : isDirectMatch
              ? "rgba(250, 204, 21, 0.12)"
              : "transparent",
        color:
          node.props.visible === false
            ? "#64748b"
            : isFiltering && !isDirectMatch
              ? "#94a3b8"
              : node.isMetadata
                ? "#a78bfa"
                : "#e2e8f0",
      });

      const labelSpan = doc.createElement("span");
      labelSpan.textContent = id ? `<${node.tag}> #${id}` : `<${node.tag}>`;
      row.appendChild(labelSpan);

      if (node.props.visible === false) {
        const hiddenBadge = doc.createElement("span");
        hiddenBadge.textContent = "HIDDEN";
        Object.assign(hiddenBadge.style, {
          fontSize: "9px",
          padding: "1px 4px",
          borderRadius: "3px",
          background: "rgba(100, 116, 139, 0.35)",
          color: "#cbd5e1",
          fontWeight: "600",
        });
        row.appendChild(hiddenBadge);
      }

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
        setSelectedNode(node);
        render();
      });

      treeList.appendChild(row);
      for (const child of node.children) {
        appendRows(child, depth + 1);
      }
    };

    for (const child of host.rootNode.children) {
      appendRows(child, 0);
    }

    if (isFiltering && filterResult && filterResult.matched.size === 0) {
      const emptyEl = doc.createElement("div");
      emptyEl.dataset.rsgHudTreeEmpty = "";
      emptyEl.textContent = `No nodes matching "${trimmedQuery}".`;
      Object.assign(emptyEl.style, {
        color: "#64748b",
        fontSize: "11px",
        padding: "8px 4px",
      });
      treeList.appendChild(emptyEl);
    }

    renderProps(currentInspectNode);
  };

  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value;
    render();
  });

  clearSearchBtn.addEventListener("click", () => {
    searchQuery = "";
    searchInput.value = "";
    render();
  });

  toggleVisibleBtn.addEventListener("click", () => {
    if (!activeInspectNode || activeInspectNode === host.rootNode) {
      return;
    }
    activeInspectNode.props.visible = activeInspectNode.props.visible === false ? true : false;
    host.resyncAll();
    onMutated();
  });

  copyPathBtn.addEventListener("click", () => {
    if (!activeInspectNode) {
      return;
    }
    const path = computeNodePath(activeInspectNode);
    copyPathBtn.dataset.rsgHudLastCopiedPath = path;
    void copyTextToClipboard(path, doc);

    copyPathBtn.textContent = "Copied";
    if (copyFeedbackTimer !== null) {
      clearTimeout(copyFeedbackTimer);
    }
    copyFeedbackTimer = setTimeout(() => {
      copyFeedbackTimer = null;
      copyPathBtn.textContent = "Copy Path";
    }, 1200);
  });

  return {
    element: container,
    render,
    destroy: () => {
      if (copyFeedbackTimer !== null) {
        clearTimeout(copyFeedbackTimer);
        copyFeedbackTimer = null;
      }
    },
  };
}
