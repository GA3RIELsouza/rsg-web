import type { HostNode } from "../nodes.js";

export function findFocusedNode(node: HostNode): HostNode | null {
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

export function getFocusedAncestorChain(root: HostNode): HostNode[] {
  const focused = findFocusedNode(root);
  if (!focused) {
    return [];
  }
  const chain: HostNode[] = [];
  let curr: HostNode | null = focused;
  while (curr) {
    chain.push(curr);
    if (curr === root) {
      break;
    }
    curr = curr.parent;
  }
  chain.reverse();
  return chain;
}

export function isNodeInTree(root: HostNode, target: HostNode): boolean {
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

export function formatPropValue(value: unknown): string {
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

export function formatNodeLabel(node: HostNode): string {
  const id = typeof node.props.id === "string" && node.props.id ? `#${node.props.id}` : "";
  return `${node.tag}${id}`;
}

export function computeNodePath(node: HostNode): string {
  const segments: string[] = [];
  let curr: HostNode | null = node;
  while (curr) {
    if (!curr.parent) {
      segments.push(curr.tag);
    } else if (typeof curr.props.id === "string" && curr.props.id.length > 0) {
      segments.push(`${curr.tag}#${curr.props.id}`);
    } else {
      let sameTagIndex = 0;
      for (const sibling of curr.parent.children) {
        if (sibling === curr) {
          break;
        }
        if (sibling.tag === curr.tag) {
          sameTagIndex++;
        }
      }
      segments.push(`${curr.tag}[${sameTagIndex}]`);
    }
    curr = curr.parent;
  }
  segments.reverse();
  return segments.join(" > ");
}

export function nodeMatchesFilter(node: HostNode, normalizedQuery: string): boolean {
  if (!normalizedQuery) {
    return true;
  }
  if (node.tag.toLowerCase().includes(normalizedQuery)) {
    return true;
  }
  if (typeof node.props.id === "string" && node.props.id.toLowerCase().includes(normalizedQuery)) {
    return true;
  }
  if (
    typeof node.props.text === "string" &&
    node.props.text.toLowerCase().includes(normalizedQuery)
  ) {
    return true;
  }
  return false;
}

export interface TreeFilterResult {
  matched: Set<HostNode>;
  visible: Set<HostNode>;
}

export function buildTreeFilterResult(root: HostNode, rawQuery: string): TreeFilterResult {
  const normalized = rawQuery.trim().toLowerCase();
  const matched = new Set<HostNode>();
  const visible = new Set<HostNode>();

  if (!normalized) {
    return { matched, visible };
  }

  const visit = (node: HostNode): boolean => {
    const selfMatched = nodeMatchesFilter(node, normalized);
    if (selfMatched) {
      matched.add(node);
    }
    let childVisible = false;
    for (const child of node.children) {
      if (visit(child)) {
        childVisible = true;
      }
    }
    if (selfMatched || childVisible) {
      visible.add(node);
      return true;
    }
    return false;
  };

  for (const child of root.children) {
    visit(child);
  }

  return { matched, visible };
}

export async function copyTextToClipboard(text: string, doc: Document): Promise<boolean> {
  const nav = doc.defaultView?.navigator ?? (typeof navigator !== "undefined" ? navigator : null);
  if (nav?.clipboard && typeof nav.clipboard.writeText === "function") {
    try {
      await nav.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand fallback when clipboard permissions are unavailable.
    }
  }

  if (typeof doc.execCommand === "function" && doc.body) {
    try {
      const textarea = doc.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      Object.assign(textarea.style, {
        position: "fixed",
        opacity: "0",
        pointerEvents: "none",
      });
      doc.body.appendChild(textarea);
      textarea.select();
      const copied = doc.execCommand("copy");
      textarea.remove();
      return copied;
    } catch {
      return false;
    }
  }

  return false;
}
