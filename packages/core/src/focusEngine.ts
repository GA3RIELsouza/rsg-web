import type { RemoteKeyName } from "@roku-sdk/interfaces";

import type { HostNode } from "./nodes.js";

export const KEY_HANDLER_TAGS = new Set<string>(["key-handler", "keyHandler"]);
export const FOCUSABLE_TAGS = new Set<string>(["focusable"]);
export const FOCUSABLE_GROUP_TAGS = new Set<string>(["focusable-group", "focusableGroup"]);

export interface SceneGraphKeyDispatchResult {
  handled: boolean;
  blockedByModal?: boolean;
  handledBy?: HostNode;
}

export interface SceneGraphFocusEngineOptions {
  rootNode: HostNode;
  isModalOpen: () => boolean;
  markNodeDirty: (node: HostNode) => void;
  dispatchFieldChange: (nodeRef: object, fieldName: string, value: unknown) => boolean;
  onNodeKeyEvent?: (node: HostNode, key: RemoteKeyName, press: boolean) => boolean;
  onFocusChanged?: (prevFocused: HostNode | null, nextFocused: HostNode | null) => void;
}

export interface SceneGraphFocusEngine {
  setFocus: (node: HostNode, focus: boolean) => void;
  getFocusedNode: () => HostNode | null;
  getFocusChain: () => HostNode[];
  isInFocusChain: (node: HostNode) => boolean;
  pickFocus: (groupNode: HostNode) => boolean;
  assignFocus: (groupNode: HostNode, nodeId: string, withinSameGroup?: boolean) => boolean;
  dispatchKey: (key: RemoteKeyName, press: boolean) => SceneGraphKeyDispatchResult;
  handleNodeRemoved: (removedRoot: HostNode, prevParent: HostNode | null) => void;
  dispose: () => void;
}

interface FocusableGroupState {
  lastFocusedNode: HostNode | null;
}

export function isKeyHandlerNode(node: HostNode): boolean {
  return KEY_HANDLER_TAGS.has(node.tag);
}

export function isFocusableNode(node: HostNode): boolean {
  return FOCUSABLE_TAGS.has(node.tag);
}

export function isFocusableGroupNode(node: HostNode): boolean {
  return FOCUSABLE_GROUP_TAGS.has(node.tag);
}

function isDescendantOrSelf(ancestor: HostNode, candidate: HostNode | null): boolean {
  let curr = candidate;
  while (curr) {
    if (curr === ancestor) {
      return true;
    }
    curr = curr.parent;
  }
  return false;
}

function buildChainFromNode(node: HostNode | null, rootNode: HostNode): HostNode[] {
  if (!node || node === rootNode) {
    return [];
  }
  const chain: HostNode[] = [];
  let curr: HostNode | null = node;
  while (curr && curr !== rootNode) {
    chain.push(curr);
    curr = curr.parent;
  }
  chain.reverse();
  return chain;
}

function getNodeIdString(node: HostNode): string {
  return typeof node.props.id === "string" ? node.props.id : "";
}

function collectDirectFocusableNodes(groupNode: HostNode): HostNode[] {
  const result: HostNode[] = [];
  const visit = (node: HostNode) => {
    for (const child of node.children) {
      if (isFocusableNode(child)) {
        result.push(child);
      } else {
        visit(child);
      }
    }
  };
  visit(groupNode);
  return result;
}

function findNodeByIdInSubtree(root: HostNode, nodeId: string): HostNode | undefined {
  if (root.props.id === nodeId) {
    return root;
  }
  for (const child of root.children) {
    const found = findNodeByIdInSubtree(child, nodeId);
    if (found) {
      return found;
    }
  }
  return undefined;
}

interface ClosestFocusableGroupSearchResult {
  nodeFound: boolean;
  focusableGroup: HostNode | null;
}

function findClosestFocusableGroup(
  rootNode: HostNode,
  nodeId: string,
  parentFocusableGroup: HostNode | null
): ClosestFocusableGroupSearchResult {
  const currentFocusableGroup = isFocusableGroupNode(rootNode) ? rootNode : parentFocusableGroup;

  if (rootNode.props.id === nodeId) {
    return {
      nodeFound: true,
      focusableGroup: currentFocusableGroup,
    };
  }

  for (const child of rootNode.children) {
    const childResult = findClosestFocusableGroup(child, nodeId, currentFocusableGroup);
    if (childResult.nodeFound) {
      return childResult;
    }
  }

  return {
    nodeFound: false,
    focusableGroup: null,
  };
}

function getNextFocusTargetId(node: HostNode, key: RemoteKeyName): string | undefined {
  // BrightScript field access item["nextFocus" + key] is case-insensitive
  // (e.g. "right" -> nextFocusRight, "OK" -> nextFocusOk).
  const targetLower = `nextfocus${key.toLowerCase()}`;
  for (const [propKey, propVal] of Object.entries(node.props)) {
    if (propKey.toLowerCase() === targetLower && typeof propVal === "string" && propVal.length > 0) {
      return propVal;
    }
  }
  return undefined;
}

export function createSceneGraphFocusEngine(
  options: SceneGraphFocusEngineOptions
): SceneGraphFocusEngine {
  const {
    rootNode,
    isModalOpen,
    markNodeDirty,
    dispatchFieldChange,
    onNodeKeyEvent,
    onFocusChanged,
  } = options;
  const groupStates = new Map<object, FocusableGroupState>();
  const pickingGroups = new Set<object>();
  let focusedNode: HostNode | null = null;

  const getOrCreateGroupState = (groupNode: HostNode): FocusableGroupState => {
    let state = groupStates.get(groupNode.ref);
    if (!state) {
      state = { lastFocusedNode: null };
      groupStates.set(groupNode.ref, state);
    }
    return state;
  };

  const getFocusChain = (): HostNode[] => {
    return buildChainFromNode(focusedNode, rootNode);
  };

  const isInFocusChain = (node: HostNode): boolean => {
    return focusedNode !== null && isDescendantOrSelf(node, focusedNode);
  };

  const notifyFocusTransition = (oldChain: HostNode[], newChain: HostNode[]) => {
    const newChainSet = new Set<HostNode>(newChain);

    for (const node of oldChain) {
      if (!newChainSet.has(node)) {
        dispatchFieldChange(node.ref, "focusedChild", null);
      }
    }

    for (let i = 0; i < newChain.length; i++) {
      const node = newChain[i];
      const childInChain = i + 1 < newChain.length ? newChain[i + 1] : node;
      dispatchFieldChange(node.ref, "focusedChild", getNodeIdString(childInChain));
    }
  };

  const setFocus = (node: HostNode, focus: boolean): void => {
    if (!focus) {
      if (focusedNode === node) {
        const oldChain = getFocusChain();
        const prevFocused = focusedNode;
        node.focused = false;
        focusedNode = null;
        markNodeDirty(node);
        notifyFocusTransition(oldChain, []);
        onFocusChanged?.(prevFocused, null);
      } else if (node.focused) {
        node.focused = false;
        markNodeDirty(node);
      }
      return;
    }

    if (node === rootNode) {
      if (focusedNode) {
        const oldChain = getFocusChain();
        const prevFocused = focusedNode;
        focusedNode.focused = false;
        markNodeDirty(focusedNode);
        focusedNode = null;
        notifyFocusTransition(oldChain, []);
        onFocusChanged?.(prevFocused, null);
      }
      return;
    }

    const oldChain = getFocusChain();
    const prevFocused = focusedNode;

    if (prevFocused && prevFocused !== node) {
      prevFocused.focused = false;
      markNodeDirty(prevFocused);
    }

    focusedNode = node;
    node.focused = true;
    markNodeDirty(node);

    const newChain = getFocusChain();
    notifyFocusTransition(oldChain, newChain);
    if (prevFocused !== node) {
      onFocusChanged?.(prevFocused, node);
    }

    // Matches focusable-group.brs onFocusedChild: when focus is set directly on the group,
    // delegate via pickFocus().
    if (focusedNode === node && isFocusableGroupNode(node) && !pickingGroups.has(node.ref)) {
      pickingGroups.add(node.ref);
      try {
        pickFocus(node);
      } finally {
        pickingGroups.delete(node.ref);
      }
    }
  };

  const pickFocus = (groupNode: HostNode): boolean => {
    const state = getOrCreateGroupState(groupNode);
    const rememberLastFocus = groupNode.props.rememberLastFocus !== false;

    if (
      rememberLastFocus &&
      state.lastFocusedNode &&
      isDescendantOrSelf(groupNode, state.lastFocusedNode)
    ) {
      setFocus(state.lastFocusedNode, true);
      return true;
    }

    const focusables = collectDirectFocusableNodes(groupNode);
    if (focusables.length === 0) {
      return false;
    }

    const firstFocusable =
      focusables.find((item) => item.props.hasPreferredFocus === true) ?? focusables[0];
    const firstChild = firstFocusable.children[0];

    if (firstChild) {
      if (isFocusableGroupNode(firstChild)) {
        return pickFocus(firstChild);
      }
      state.lastFocusedNode = firstChild;
      setFocus(firstChild, true);
      return true;
    }

    state.lastFocusedNode = firstFocusable;
    setFocus(firstFocusable, true);
    return true;
  };

  const assignFocus = (
    groupNode: HostNode,
    nodeId: string,
    withinSameGroup = false
  ): boolean => {
    const state = getOrCreateGroupState(groupNode);
    const rememberLastFocus = groupNode.props.rememberLastFocus !== false;

    if (
      state.lastFocusedNode &&
      rememberLastFocus &&
      !withinSameGroup &&
      isDescendantOrSelf(groupNode, state.lastFocusedNode)
    ) {
      setFocus(state.lastFocusedNode, true);
    }

    const foundNode = findNodeByIdInSubtree(groupNode, nodeId);
    if (foundNode) {
      state.lastFocusedNode = foundNode;
      setFocus(foundNode, true);
      return true;
    }
    return false;
  };

  const handleKeyHandlerKey = (node: HostNode, key: RemoteKeyName, press: boolean): boolean => {
    if (node.props.handleAllKeys === true) {
      dispatchFieldChange(node.ref, "keyEvent", { key, press });
      return true;
    }

    const keys = Array.isArray(node.props.keys) ? (node.props.keys as unknown[]) : [];
    const keyMatched = keys.includes(key);
    const bubbleUnhandledKeys = node.props.bubbleUnhandledKeys !== false;

    if (!keyMatched && bubbleUnhandledKeys) {
      return false;
    }

    // Verified on Roku OS 16.0.4 (KeyHandler.brs): when bubbleUnhandledKeys=false,
    // even unlisted keys still fire keyEvent and stop bubbling.
    dispatchFieldChange(node.ref, "keyEvent", { key, press });
    return true;
  };

  const handleFocusableGroupKey = (
    groupNode: HostNode,
    key: RemoteKeyName,
    press: boolean
  ): boolean => {
    if (!press) {
      return false;
    }

    const focusables = collectDirectFocusableNodes(groupNode);
    const inPath = focusables.filter((item) => isInFocusChain(item));
    if (inPath.length === 0) {
      return false;
    }

    const currentFocusable = inPath[0];
    const nextNodeId = getNextFocusTargetId(currentFocusable, key);
    if (!nextNodeId) {
      return false;
    }

    const otherFocusables = focusables.filter((item) => !isInFocusChain(item));
    for (const candidate of otherFocusables) {
      const searchResult = findClosestFocusableGroup(candidate, nextNodeId, null);
      if (searchResult.focusableGroup && searchResult.focusableGroup.props.id === nextNodeId) {
        return pickFocus(searchResult.focusableGroup);
      }
      if (searchResult.nodeFound) {
        if (searchResult.focusableGroup) {
          return assignFocus(searchResult.focusableGroup, nextNodeId, false);
        }
        return assignFocus(groupNode, nextNodeId, true);
      }
    }

    return false;
  };

  const dispatchKey = (key: RemoteKeyName, press: boolean): SceneGraphKeyDispatchResult => {
    if (isModalOpen()) {
      return { handled: false, blockedByModal: true };
    }
    if (!focusedNode) {
      return { handled: false };
    }

    let curr: HostNode | null = focusedNode;
    while (curr && curr !== rootNode) {
      if (isKeyHandlerNode(curr)) {
        if (handleKeyHandlerKey(curr, key, press)) {
          return { handled: true, handledBy: curr };
        }
      } else if (isFocusableGroupNode(curr)) {
        if (handleFocusableGroupKey(curr, key, press)) {
          return { handled: true, handledBy: curr };
        }
      } else if (onNodeKeyEvent && onNodeKeyEvent(curr, key, press)) {
        return { handled: true, handledBy: curr };
      }
      curr = curr.parent;
    }

    return { handled: false };
  };

  const handleNodeRemoved = (removedRoot: HostNode, prevParent: HostNode | null): void => {
    // Clean up lastFocusedNode references pointing into the removed subtree,
    // and clean up state entries for any removed focusable-groups.
    const cleanupStates = (node: HostNode) => {
      groupStates.delete(node.ref);
      for (const child of node.children) {
        cleanupStates(child);
      }
    };
    cleanupStates(removedRoot);

    for (const state of groupStates.values()) {
      if (state.lastFocusedNode && isDescendantOrSelf(removedRoot, state.lastFocusedNode)) {
        state.lastFocusedNode = null;
      }
    }

    if (focusedNode && isDescendantOrSelf(removedRoot, focusedNode)) {
      const oldAncestors = buildChainFromNode(prevParent, rootNode);
      const removedChain: HostNode[] = [];
      let curr: HostNode | null = focusedNode;
      while (curr) {
        removedChain.push(curr);
        if (curr === removedRoot) {
          break;
        }
        curr = curr.parent;
      }
      removedChain.reverse();

      const prevFocused = focusedNode;
      focusedNode.focused = false;
      focusedNode = null;

      notifyFocusTransition([...oldAncestors, ...removedChain], []);
      onFocusChanged?.(prevFocused, null);
    }
  };

  const dispose = (): void => {
    groupStates.clear();
    pickingGroups.clear();
    focusedNode = null;
  };

  return {
    setFocus,
    getFocusedNode: () => focusedNode,
    getFocusChain,
    isInFocusChain,
    pickFocus,
    assignFocus,
    dispatchKey,
    handleNodeRemoved,
    dispose,
  };
}
