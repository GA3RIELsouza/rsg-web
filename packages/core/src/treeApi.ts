import { createSDHelper, stringInterner } from "@roku-sdk/common";
import {
  domNodeSymbol,
  type AnchorNode,
  type AnNodeRef,
  type NodeFieldChangeEvent,
  type RemoteKeyName,
  type StructuredDataApi,
  type TmArrayRef,
  type TmNodeRef,
  type TmObjectRef,
  type TmStringRef,
  type TreeManipulationApi,
} from "@roku-sdk/interfaces";

import { createAnimationController } from "./animation.js";
import { createAudioController, type AudioController } from "./audio.js";
import {
  cleanupBoundingTracker,
  syncBoundingTracker,
  type BoundingTrackerContext,
} from "./boundingTracker.js";
import {
  createChannelStoreController,
  isChannelStoreTag,
  type ChannelStoreController,
  type ChannelStoreFixtures,
} from "./channelStore.js";
import {
  createControlsAndPanelsController,
  isControlOrPanelTag,
} from "./controlsAndPanels.js";
import { createDialogManager, isDialogNodeTag } from "./dialog.js";
import {
  createDiagnosticsCollector,
  type DiagnosticsCollector,
  type DiagnosticsOptions,
  type RuntimeDiagnostic,
  type RuntimeDiagnosticInput,
} from "./diagnostics.js";
import {
  createSceneGraphFocusEngine,
  type SceneGraphFocusEngine,
  type SceneGraphKeyDispatchResult,
} from "./focusEngine.js";
import {
  createKeyboardsController,
  isKeyboardTag,
  type KeyboardsController,
} from "./keyboards.js";
import { cleanupLayoutGroup, syncLayoutGroup } from "./layoutGroup.js";
import { createListsAndGridsController, isListOrGridTag } from "./listsAndGrids.js";
import { cleanupMaskGroup, syncMaskGroup } from "./maskGroup.js";
import {
  createMediaHelpersController,
  isMediaHelperTag,
  isMediaHelperVisualTag,
} from "./mediaHelpers.js";
import {
  cleanupHostNode,
  createHostNode,
  isKnownNodeTag,
  syncNodeStyles,
  type HostNode,
  type HostPropValue,
  type SyncNodeContext,
} from "./nodes.js";
import { DEFAULT_STAGE_HEIGHT, DEFAULT_STAGE_WIDTH } from "./stage.js";
import { createTweenController, TWEEN_NODE_TAGS } from "./tweens.js";
import { createVideoController, type VideoController } from "./video.js";
import type { VideoStreamingAdapter } from "./videoAdapters.js";

export interface DomTreeHostOptions {
  stage?: HTMLElement;
  stageWidth?: number;
  stageHeight?: number;
  pkgBaseUrl?: string;
  defaultFontFamily?: string;
  onModalOpenChange?: (isOpen: boolean) => void;
  diagnostics?: DiagnosticsOptions;
  channelStore?: ChannelStoreFixtures;
  videoAdapters?: VideoStreamingAdapter[];
}

export interface DomTreeHostStats {
  commitCount: number;
  lastBatchOps: number;
  lastDirtyNodes: number;
  nodeCount: number;
}

export interface DomTreeHost {
  anchorNode: AnchorNode;
  anchorNodeRef: AnNodeRef;
  rootNode: HostNode;
  treeManipulationApi: TreeManipulationApi;
  setFieldChangeHandler: (handler: NodeFieldChangeEvent) => void;
  commitTransaction: () => void;
  resyncAll: () => void;
  setStageSize: (width: number, height: number) => void;
  getStats: () => DomTreeHostStats;
  onCommit: (listener: () => void) => () => void;
  getNode: (ref: object) => HostNode | undefined;
  getNodeByElement: (element: HTMLElement) => HostNode | undefined;
  findNodeById: (id: string) => HostNode | undefined;
  dispatchFieldChange: (nodeRef: TmNodeRef, fieldName: string, value: unknown) => boolean;
  isModalOpen: () => boolean;
  focusEngine: SceneGraphFocusEngine;
  getFocusedNode: () => HostNode | null;
  getFocusChain: () => HostNode[];
  dispatchRemoteKey: (key: RemoteKeyName, press: boolean) => SceneGraphKeyDispatchResult;
  channelStore: ChannelStoreController;
  videoController: VideoController;
  audioController: AudioController;
  diagnostics: DiagnosticsCollector;
  getDiagnostics: () => RuntimeDiagnostic[];
  clearDiagnostics: () => void;
  recordDiagnostic: (input: RuntimeDiagnosticInput) => RuntimeDiagnostic;
  onDiagnosticsChange: (listener: () => void) => () => void;
  dispose: () => void;
}

const ANIMATION_TAGS = new Set(["animation", "sequentialAnimation", "parallelAnimation"]);
const MODAL_TAGS = new Set(["modal", "modal-dialog"]);
const ANCESTOR_SYNC_TAGS = new Set([
  "layoutGroup",
  "maskGroup",
  "bounding-tracker",
  "panelSet",
  "listPanel",
  "managedListPanel",
  "buttonGroup",
  "targetGroup",
  "targetList",
]);

function getNodeDepth(node: HostNode): number {
  let depth = 0;
  let curr = node.parent;
  while (curr) {
    depth++;
    curr = curr.parent;
  }
  return depth;
}

function findNextDomSibling(parent: HostNode, fromIndex: number): HTMLElement | null {
  for (let i = fromIndex; i < parent.children.length; i++) {
    const siblingEl = parent.children[i]?.element;
    if (siblingEl && siblingEl.parentNode === parent.element) {
      return siblingEl;
    }
  }
  return null;
}

export function createDomTreeHost(
  stageRoot: HTMLElement,
  incomingSDApi: StructuredDataApi,
  _outgoingSDApi: StructuredDataApi,
  options: DomTreeHostOptions = {}
): DomTreeHost {
  const doc = stageRoot.ownerDocument;
  const stageEl = options.stage ?? stageRoot;
  const stageWidth = options.stageWidth ?? DEFAULT_STAGE_WIDTH;
  const stageHeight = options.stageHeight ?? DEFAULT_STAGE_HEIGHT;
  const pkgBaseUrl = options.pkgBaseUrl ?? "";
  const sdHelper = createSDHelper(incomingSDApi);
  const anchorNodeRef: AnNodeRef = {};

  const anchorNode: AnchorNode = {
    c: [],
    r: anchorNodeRef,
    o: {},
    n: {},
    isAnchor: true,
    canReceiveFocus: true,
    _s: domNodeSymbol,
  };

  const rootNode: HostNode = {
    ref: anchorNodeRef,
    tag: "anchor",
    isMetadata: false,
    element: stageRoot,
    props: {},
    parent: null,
    children: [],
    focused: false,
  };

  const nodes = new Map<object, HostNode>([[anchorNodeRef, rootNode]]);
  const elementToNode = new WeakMap<HTMLElement, HostNode>([[stageRoot, rootNode]]);
  const observedFields = new Map<TmNodeRef, Set<string>>();
  // Maps referenced metadata nodes (e.g., font, effect, dialog) to visual/modal nodes using them.
  const refDependents = new Map<object, Set<HostNode>>();
  let fieldChangeHandler: NodeFieldChangeEvent | undefined;
  let queuedOps: Array<() => void> = [];
  const dirtyNodes = new Set<HostNode>();
  const commitListeners = new Set<() => void>();
  const diagnostics = createDiagnosticsCollector(options.diagnostics);
  const reportedUnknownNodes = new WeakSet<object>();
  const reportedFontErrorsByNode = new WeakMap<object, Set<string>>();
  let commitCount = 0;
  let lastBatchOps = 0;
  let lastDirtyNodes = 0;
  let disposed = false;

  const queueOp = (op: () => void) => {
    queuedOps.push(op);
  };

  const resolveString = (ref: TmStringRef): string | undefined => {
    try {
      return stringInterner.getStringByInternedRef(ref);
    } catch {
      return undefined;
    }
  };

  const dispatchFieldChange = (nodeRef: TmNodeRef, fieldName: string, value: unknown): boolean => {
    const node = nodes.get(nodeRef);
    if (node) {
      if (!node.runtimeFields) {
        node.runtimeFields = {};
      }
      node.runtimeFields[fieldName] = value;
    }
    if (!fieldChangeHandler) {
      return false;
    }
    const fields = observedFields.get(nodeRef);
    if (!fields || !fields.has(fieldName)) {
      return false;
    }

    const propRef = stringInterner.internString(fieldName);

    if (value === undefined || value === null) {
      fieldChangeHandler.onNodeNullFieldChange(anchorNodeRef, nodeRef, propRef);
      return true;
    }

    switch (typeof value) {
      case "boolean":
        fieldChangeHandler.onNodeBoolFieldChange(anchorNodeRef, nodeRef, propRef, value);
        return true;
      case "number":
        if (Number.isInteger(value)) {
          fieldChangeHandler.onNodeIntFieldChange(anchorNodeRef, nodeRef, propRef, value);
        } else {
          fieldChangeHandler.onNodeFloatFieldChange(anchorNodeRef, nodeRef, propRef, value);
        }
        return true;
      case "string":
        fieldChangeHandler.onNodeStringFieldChange(anchorNodeRef, nodeRef, propRef, value);
        return true;
      case "object":
        if (Array.isArray(value)) {
          const arrayRef = sdHelper.createFullArray(value);
          fieldChangeHandler.onNodeArrayFieldChange(anchorNodeRef, nodeRef, propRef, arrayRef);
        } else {
          const objRef = sdHelper.createFullObject(value as Record<string, unknown>);
          fieldChangeHandler.onNodeObjectFieldChange(anchorNodeRef, nodeRef, propRef, objRef);
        }
        return true;
      default:
        return false;
    }
  };

  const syncAncestorsNow = (startNode: HostNode) => {
    if (disposed) {
      return;
    }
    const layouts: HostNode[] = [];
    const masks: HostNode[] = [];
    const trackers: HostNode[] = [];

    let curr: HostNode | null = startNode;
    while (curr) {
      if (curr.tag === "layoutGroup") {
        layouts.push(curr);
      } else if (curr.tag === "maskGroup") {
        masks.push(curr);
      } else if (curr.tag === "bounding-tracker") {
        trackers.push(curr);
      }
      curr = curr.parent;
    }

    for (const lg of layouts) {
      syncLayoutGroup(lg, handleAsyncResize);
    }
    for (const mg of masks) {
      syncMaskGroup(mg, pkgBaseUrl, dispatchFieldChange);
    }
    for (const bt of trackers) {
      syncBoundingTracker(bt, boundingTrackerContext);
    }
  };

  const handleAsyncResize = (node: HostNode) => {
    syncAncestorsNow(node);
  };

  const boundingTrackerContext: BoundingTrackerContext = {
    stage: stageEl,
    stageWidth,
    stageHeight,
    dispatchFieldChange,
    onChildResize: handleAsyncResize,
  };

  const syncContext: SyncNodeContext = {
    pkgBaseUrl,
    defaultFontFamily: options.defaultFontFamily,
    stageWidth,
    stageHeight,
    dispatchFieldChange,
    onIntrinsicSizeChange: (nodeRef) => {
      const node = nodes.get(nodeRef);
      if (node && node.parent) {
        syncAncestorsNow(node.parent);
      }
    },
    onFontLoaded: () => {
      if (!disposed) {
        resyncAll();
      }
    },
    onPosterError: ({ nodeRef, uri, resolvedUrl }) => {
      if (disposed) {
        return;
      }
      const node = nodes.get(nodeRef);
      const nodeId =
        node && typeof node.props.id === "string" && node.props.id ? node.props.id : undefined;
      const tag = node?.tag ?? "poster";
      diagnostics.record({
        category: "poster-load",
        severity: "error",
        tag,
        nodeId,
        nodeRef,
        uri,
        resolvedUrl,
        message: `Failed to load <${tag}>${nodeId ? `#${nodeId}` : ""} image "${uri || resolvedUrl}".`,
      });
    },
    onFontError: (node, uri, resolvedUrl, error) => {
      if (disposed) {
        return;
      }
      let reportedUrls = reportedFontErrorsByNode.get(node.ref);
      if (!reportedUrls) {
        reportedUrls = new Set();
        reportedFontErrorsByNode.set(node.ref, reportedUrls);
      }
      if (reportedUrls.has(resolvedUrl)) {
        return;
      }
      reportedUrls.add(resolvedUrl);
      const nodeId =
        typeof node.props.id === "string" && node.props.id ? node.props.id : undefined;
      const reason = error instanceof Error && error.message ? ` (${error.message})` : "";
      diagnostics.record({
        category: "font-load",
        severity: "error",
        tag: node.tag,
        nodeId,
        nodeRef: node.ref,
        uri,
        resolvedUrl,
        message: `Failed to load font "${uri || resolvedUrl}" on <${node.tag}>${nodeId ? `#${nodeId}` : ""}${reason}.`,
      });
    },
  };

  const findNodeById = (id: string): HostNode | undefined => {
    for (const node of nodes.values()) {
      if (node.props.id === id) {
        return node;
      }
    }
    return undefined;
  };

  const animationController = createAnimationController({
    findNodeById,
    applyFieldValue: (target, field, value) => {
      const hostNode = target as HostNode;
      hostNode.props[field] = value;
      syncNodeStyles(hostNode, syncContext);
      if (hostNode.parent) {
        syncAncestorsNow(hostNode.parent);
      }
    },
    dispatchFieldChange,
  });

  const tweenController = createTweenController({
    findNodeById,
    applyFieldValue: (target, field, value) => {
      target.props[field] = value;
      syncNodeStyles(target, syncContext);
      if (target.parent) {
        syncAncestorsNow(target.parent);
      }
    },
    animationController,
    dispatchFieldChange,
  });

  const audioController = createAudioController(pkgBaseUrl, dispatchFieldChange);
  const videoController = createVideoController(pkgBaseUrl, dispatchFieldChange, {
    stageWidth,
    stageHeight,
    adapters: options.videoAdapters,
  });

  const dialogManager = createDialogManager({
    stage: stageEl,
    pkgBaseUrl,
    stageWidth,
    dispatchFieldChange,
    onModalOpenChange: options.onModalOpenChange,
  });

  const channelStore = createChannelStoreController(dispatchFieldChange, options.channelStore);

  const trackDependent = (targetRef: object, owner: HostNode) => {
    let set = refDependents.get(targetRef);
    if (!set) {
      set = new Set();
      refDependents.set(targetRef, set);
    }
    set.add(owner);
  };

  const untrackDependent = (targetRef: object, owner: HostNode) => {
    const set = refDependents.get(targetRef);
    if (!set) {
      return;
    }
    set.delete(owner);
    if (set.size === 0) {
      refDependents.delete(targetRef);
    }
  };

  const markDirtyWithDependents = (node: HostNode) => {
    dirtyNodes.add(node);
    const deps = refDependents.get(node.ref);
    if (deps) {
      for (const dep of deps) {
        dirtyNodes.add(dep);
      }
    }
    // Referenced subtree updates (e.g. ContentNode children, TargetSet rects, dialog buttons)
    // bubble up to the owning host node.
    let ancestor = node.parent;
    while (ancestor) {
      const ancestorDeps = refDependents.get(ancestor.ref);
      if (ancestorDeps) {
        for (const dep of ancestorDeps) {
          dirtyNodes.add(dep);
        }
      }
      if (
        MODAL_TAGS.has(ancestor.tag) ||
        ANIMATION_TAGS.has(ancestor.tag) ||
        ANCESTOR_SYNC_TAGS.has(ancestor.tag) ||
        ancestor.tag === "audio" ||
        ancestor.tag === "video"
      ) {
        dirtyNodes.add(ancestor);
      }
      ancestor = ancestor.parent;
    }
  };

  let focusEngineRef: SceneGraphFocusEngine | null = null;

  const controlsAndPanelsController = createControlsAndPanelsController({
    pkgBaseUrl,
    stageWidth,
    stageHeight,
    defaultFontFamily: options.defaultFontFamily,
    dispatchFieldChange,
    markNodeDirty: markDirtyWithDependents,
    setFocus: (target, focus) => {
      focusEngineRef?.setFocus(target, focus);
    },
    isInFocusChain: (target) => focusEngineRef?.isInFocusChain(target) ?? false,
  });

  const listsAndGridsController = createListsAndGridsController({
    pkgBaseUrl,
    stageWidth,
    defaultFontFamily: options.defaultFontFamily,
    dispatchFieldChange,
    markNodeDirty: markDirtyWithDependents,
    onListEvent: (listNode, field, value) => {
      controlsAndPanelsController.notifyListEvent(listNode, field, value);
    },
  });

  const mediaHelpersController = createMediaHelpersController({
    pkgBaseUrl,
    stageWidth,
    defaultFontFamily: options.defaultFontFamily,
    dispatchFieldChange,
  });

  const keyboardsController: KeyboardsController = createKeyboardsController({
    pkgBaseUrl,
    stageWidth,
    defaultFontFamily: options.defaultFontFamily,
    dispatchFieldChange,
    markNodeDirty: markDirtyWithDependents,
    getFocusedNode: () => focusEngineRef?.getFocusedNode() ?? null,
  });

  const focusEngine = createSceneGraphFocusEngine({
    rootNode,
    isModalOpen: () => dialogManager.isModalOpen(),
    markNodeDirty: markDirtyWithDependents,
    dispatchFieldChange,
    onNodeKeyEvent: (node, key, press) => {
      if (node.tag === "video") {
        return videoController.handleKeyEvent(node, key, press);
      }
      if (isKeyboardTag(node.tag)) {
        return keyboardsController.handleKeyEvent(node, key, press);
      }
      if (isListOrGridTag(node.tag)) {
        return listsAndGridsController.handleKeyEvent(node, key, press);
      }
      if (isControlOrPanelTag(node.tag)) {
        return controlsAndPanelsController.handleKeyEvent(node, key, press);
      }
      return false;
    },
    onFocusChanged: (prevFocused, nextFocused) => {
      if (prevFocused) {
        if (isKeyboardTag(prevFocused.tag)) {
          keyboardsController.handleFocusChange(prevFocused, false);
        } else if (isListOrGridTag(prevFocused.tag)) {
          listsAndGridsController.handleFocusChange(prevFocused, false);
        } else if (isControlOrPanelTag(prevFocused.tag)) {
          controlsAndPanelsController.handleFocusChange(prevFocused, false);
        }
      }
      if (nextFocused) {
        if (isKeyboardTag(nextFocused.tag)) {
          keyboardsController.handleFocusChange(nextFocused, true);
        } else if (isListOrGridTag(nextFocused.tag)) {
          listsAndGridsController.handleFocusChange(nextFocused, true);
        } else if (isControlOrPanelTag(nextFocused.tag)) {
          controlsAndPanelsController.handleFocusChange(nextFocused, true);
        }
      }
    },
  });
  focusEngineRef = focusEngine;

  const notifyCommitListeners = () => {
    for (const listener of commitListeners) {
      try {
        listener();
      } catch {
        // Keep host commits resilient to observer errors.
      }
    }
  };

  const flushDirtyNodes = () => {
    const toSync = Array.from(dirtyNodes);
    dirtyNodes.clear();
    lastDirtyNodes = toSync.length;

    const layoutGroups: HostNode[] = [];
    const maskGroups: HostNode[] = [];
    const boundingTrackers: HostNode[] = [];
    const tweenNodes: HostNode[] = [];
    const panelSets: HostNode[] = [];

    for (const node of toSync) {
      if (!isKnownNodeTag(node.tag) && !reportedUnknownNodes.has(node.ref)) {
        reportedUnknownNodes.add(node.ref);
        const nodeId =
          typeof node.props.id === "string" && node.props.id ? node.props.id : undefined;
        diagnostics.record({
          category: "unknown-node",
          severity: "warning",
          tag: node.tag,
          nodeId,
          nodeRef: node.ref,
          message: `Unimplemented SceneGraph node <${node.tag}>${nodeId ? `#${nodeId}` : ""} rendered as a fallback container.`,
        });
      }
      if (node.element) {
        syncNodeStyles(node, syncContext);
        if (node.tag === "video") {
          videoController.syncVideoNode(node);
        } else if (isKeyboardTag(node.tag)) {
          keyboardsController.syncNode(node);
        } else if (isListOrGridTag(node.tag)) {
          listsAndGridsController.syncNode(node);
        } else if (node.tag === "panelSet") {
          panelSets.push(node);
        } else if (isControlOrPanelTag(node.tag)) {
          controlsAndPanelsController.syncNode(node);
        } else if (isMediaHelperVisualTag(node.tag)) {
          mediaHelpersController.syncNode(node);
        } else if (node.tag === "layoutGroup") {
          layoutGroups.push(node);
        } else if (node.tag === "maskGroup") {
          maskGroups.push(node);
        } else if (node.tag === "bounding-tracker") {
          boundingTrackers.push(node);
        }
      } else if (ANIMATION_TAGS.has(node.tag)) {
        animationController.syncAnimationNode(node);
      } else if (TWEEN_NODE_TAGS.has(node.tag)) {
        tweenNodes.push(node);
      } else if (node.tag === "audio") {
        audioController.syncAudioNode(node);
      } else if (node.tag === "soundEffect") {
        mediaHelpersController.syncNode(node);
      } else if (MODAL_TAGS.has(node.tag)) {
        dialogManager.syncModalNode(node);
      } else if (isChannelStoreTag(node.tag)) {
        channelStore.syncNode(node);
      }
    }

    for (const ps of panelSets) {
      controlsAndPanelsController.syncNode(ps);
    }

    for (const tn of tweenNodes) {
      tweenController.syncTweenNode(tn);
    }

    if (layoutGroups.length > 0) {
      // Lay out nested LayoutGroups deepest-first so parent groups measure final child bounds.
      layoutGroups.sort((a, b) => getNodeDepth(b) - getNodeDepth(a));
      const trackerSet = new Set(boundingTrackers);
      for (const lg of layoutGroups) {
        syncLayoutGroup(lg, handleAsyncResize);
        for (const child of lg.children) {
          if (child.tag === "bounding-tracker" && !trackerSet.has(child)) {
            trackerSet.add(child);
            boundingTrackers.push(child);
          }
        }
      }
    }

    for (const mg of maskGroups) {
      syncMaskGroup(mg, pkgBaseUrl, dispatchFieldChange);
    }

    for (const bt of boundingTrackers) {
      syncBoundingTracker(bt, boundingTrackerContext);
    }

    notifyCommitListeners();
  };

  const commitTransaction = () => {
    if (queuedOps.length === 0 && dirtyNodes.size === 0) {
      return;
    }
    const ops = queuedOps;
    queuedOps = [];
    commitCount++;
    lastBatchOps = ops.length;
    for (const op of ops) {
      op();
    }

    flushDirtyNodes();
  };

  const setStageSize = (width: number, height: number) => {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return;
    }
    syncContext.stageWidth = width;
    syncContext.stageHeight = height;
    boundingTrackerContext.stageWidth = width;
    boundingTrackerContext.stageHeight = height;
    videoController.setStageSize(width, height);
    listsAndGridsController.setStageSize(width);
    controlsAndPanelsController.setStageSize(width, height);
    mediaHelpersController.setStageSize(width);
    keyboardsController.setStageSize(width);
    dialogManager.setStageSize(width);
  };

  const resyncAll = () => {
    for (const node of nodes.values()) {
      if (node !== rootNode) {
        dirtyNodes.add(node);
      }
    }
    if (dirtyNodes.size > 0) {
      flushDirtyNodes();
    }
  };

  const setProp = (nodeRef: TmNodeRef, propNameRef: TmStringRef, value: HostPropValue) => {
    const propName = resolveString(propNameRef);
    if (!propName) {
      return;
    }
    queueOp(() => {
      const node = nodes.get(nodeRef);
      if (!node) {
        return;
      }
      const prev = node.props[propName];
      if (prev && typeof prev === "object" && "ref" in prev) {
        untrackDependent((prev as HostNode).ref, node);
      }
      node.props[propName] = value;
      if (propName === "id") {
        diagnostics.updateNodeId(node.ref, typeof value === "string" ? value : undefined);
      }
      if (node.tag === "video") {
        videoController.notifyPropWritten(node, propName, value);
      } else if (node.tag === "audio") {
        audioController.notifyPropWritten(node, propName, value);
      } else if (isChannelStoreTag(node.tag)) {
        channelStore.notifyPropWritten(node, propName, value);
      } else if (isMediaHelperTag(node.tag)) {
        mediaHelpersController.notifyPropWritten(node, propName, value);
      } else if (isControlOrPanelTag(node.tag)) {
        controlsAndPanelsController.notifyPropWritten(node, propName, value);
      } else if (isKeyboardTag(node.tag)) {
        keyboardsController.notifyPropWritten(node, propName, value);
      } else if (
        isDialogNodeTag(node.tag) ||
        node.tag === "stdDlgKeyboardItem" ||
        node.tag === "stdDlgActionCardItem"
      ) {
        dialogManager.notifyDialogPropWritten(node, propName, value);
      }
      markDirtyWithDependents(node);
    });
  };

  const cleanupSubtree = (node: HostNode) => {
    cleanupHostNode(node);
    if (node.tag === "layoutGroup") {
      cleanupLayoutGroup(node);
    } else if (node.tag === "maskGroup") {
      cleanupMaskGroup(node);
    } else if (node.tag === "bounding-tracker") {
      cleanupBoundingTracker(node);
    } else if (ANIMATION_TAGS.has(node.tag)) {
      animationController.removeAnimationNode(node);
    } else if (TWEEN_NODE_TAGS.has(node.tag)) {
      tweenController.removeTweenNode(node);
    } else if (node.tag === "audio") {
      audioController.removeAudioNode(node);
    } else if (node.tag === "video") {
      videoController.removeVideoNode(node);
    } else if (MODAL_TAGS.has(node.tag)) {
      dialogManager.removeModalNode(node);
    } else if (isChannelStoreTag(node.tag)) {
      channelStore.removeNode(node);
    } else if (isListOrGridTag(node.tag)) {
      listsAndGridsController.removeNode(node);
    } else if (isControlOrPanelTag(node.tag)) {
      controlsAndPanelsController.removeNode(node);
    } else if (isMediaHelperTag(node.tag)) {
      mediaHelpersController.removeNode(node);
    } else if (isKeyboardTag(node.tag)) {
      keyboardsController.removeNode(node);
    }
    for (const val of Object.values(node.props)) {
      if (val && typeof val === "object" && "ref" in val) {
        untrackDependent((val as HostNode).ref, node);
      }
    }
    for (const child of node.children) {
      cleanupSubtree(child);
    }
  };

  const treeManipulationApi: TreeManipulationApi = {
    createNode: (_anchorNodeRef, nodeNameRef) => {
      const nodeRef: TmNodeRef = {};
      const tag = resolveString(nodeNameRef) ?? "group";
      queueOp(() => {
        const hostNode = createHostNode(nodeRef, tag, doc);
        nodes.set(nodeRef, hostNode);
        if (hostNode.element) {
          elementToNode.set(hostNode.element, hostNode);
        }
        dirtyNodes.add(hostNode);
      });
      return nodeRef;
    },

    appendNode: (_anchorNodeRef, parentRef, childRef) => {
      queueOp(() => {
        const parent = nodes.get(parentRef);
        const child = nodes.get(childRef);
        if (!parent || !child) {
          return;
        }
        if (child.parent) {
          const prevParent = child.parent;
          const prevIdx = prevParent.children.indexOf(child);
          if (prevIdx !== -1) {
            prevParent.children.splice(prevIdx, 1);
          }
          if (prevParent.tag === "layoutGroup") {
            child.layoutTranslation = null;
            markDirtyWithDependents(child);
          }
          markDirtyWithDependents(prevParent);
        }
        child.parent = parent;
        parent.children.push(child);
        if (parent.element && child.element) {
          parent.element.appendChild(child.element);
        }
        markDirtyWithDependents(child);
        markDirtyWithDependents(parent);
      });
    },

    insertNodeBefore: (_anchorNodeRef, parentRef, newChildRef, existingChildRef) => {
      queueOp(() => {
        const parent = nodes.get(parentRef);
        const newChild = nodes.get(newChildRef);
        const existingChild = nodes.get(existingChildRef);
        if (!parent || !newChild || !existingChild) {
          return;
        }
        if (newChild.parent) {
          const prevParent = newChild.parent;
          const prevIdx = prevParent.children.indexOf(newChild);
          if (prevIdx !== -1) {
            prevParent.children.splice(prevIdx, 1);
          }
          if (prevParent.tag === "layoutGroup") {
            newChild.layoutTranslation = null;
            markDirtyWithDependents(newChild);
          }
          markDirtyWithDependents(prevParent);
        }
        const index = parent.children.indexOf(existingChild);
        if (index === -1) {
          parent.children.push(newChild);
          newChild.parent = parent;
          if (parent.element && newChild.element) {
            parent.element.appendChild(newChild.element);
          }
          markDirtyWithDependents(parent);
          return;
        }
        parent.children.splice(index, 0, newChild);
        newChild.parent = parent;
        if (parent.element && newChild.element) {
          const nextDomSibling = findNextDomSibling(parent, index + 1);
          parent.element.insertBefore(newChild.element, nextDomSibling);
        }
        markDirtyWithDependents(newChild);
        markDirtyWithDependents(parent);
      });
    },

    removeNode: (_anchorNodeRef, parentRef, childRef) => {
      queueOp(() => {
        const parent = nodes.get(parentRef);
        const child = nodes.get(childRef);
        if (!parent || !child) {
          return;
        }
        const prevParent = child.parent;
        const index = parent.children.indexOf(child);
        if (index !== -1) {
          parent.children.splice(index, 1);
        }
        child.parent = null;
        child.layoutTranslation = null;
        child.element?.remove();
        focusEngine.handleNodeRemoved(child, prevParent);
        cleanupSubtree(child);
        markDirtyWithDependents(parent);
      });
    },

    setNodePropNull: (_anchorNodeRef, nodeRef, propName) => {
      setProp(nodeRef, propName, null);
    },
    setNodePropBool: (_anchorNodeRef, nodeRef, propName, propValue) => {
      setProp(nodeRef, propName, propValue);
    },
    setNodePropInt: (_anchorNodeRef, nodeRef, propName, propValue) => {
      setProp(nodeRef, propName, propValue);
    },
    setNodePropFloat: (_anchorNodeRef, nodeRef, propName, propValue) => {
      setProp(nodeRef, propName, propValue);
    },
    setNodePropString: (_anchorNodeRef, nodeRef, propName, propValue) => {
      setProp(nodeRef, propName, propValue);
    },
    setNodePropObject: (_anchorNodeRef, nodeRef, propName, propValue: TmObjectRef) => {
      const obj = incomingSDApi.getObject(propValue);
      setProp(nodeRef, propName, obj);
    },
    setNodePropArray: (_anchorNodeRef, nodeRef, propName, propValue: TmArrayRef) => {
      const arr = incomingSDApi.getArray(propValue);
      setProp(nodeRef, propName, arr);
    },
    setNodePropNodeRef: (_anchorNodeRef, nodeRef, propNameRef, valueRef) => {
      const propName = resolveString(propNameRef);
      if (!propName) {
        return;
      }
      queueOp(() => {
        const node = nodes.get(nodeRef);
        if (!node) {
          return;
        }
        const prev = node.props[propName];
        if (prev && typeof prev === "object" && "ref" in prev) {
          untrackDependent((prev as HostNode).ref, node);
        }
        const target = nodes.get(valueRef);
        if (target) {
          node.props[propName] = target;
          trackDependent(target.ref, node);
        } else {
          node.props[propName] = valueRef;
        }
        markDirtyWithDependents(node);
      });
    },

    removeNodeProp: (_anchorNodeRef, nodeRef, propNameRef) => {
      const propName = resolveString(propNameRef);
      if (!propName) {
        return;
      }
      queueOp(() => {
        const node = nodes.get(nodeRef);
        if (!node) {
          return;
        }
        const prev = node.props[propName];
        if (prev && typeof prev === "object" && "ref" in prev) {
          untrackDependent((prev as HostNode).ref, node);
        }
        delete node.props[propName];
        markDirtyWithDependents(node);
      });
    },

    updateNodeProps: (_anchorNodeRef, nodeRef, propsRef) => {
      const entries = incomingSDApi.getObject(propsRef) as Record<string, HostPropValue>;
      queueOp(() => {
        const node = nodes.get(nodeRef);
        if (!node || !entries) {
          return;
        }
        Object.assign(node.props, entries);
        if ("id" in entries) {
          diagnostics.updateNodeId(
            node.ref,
            typeof entries.id === "string" ? entries.id : undefined
          );
        }
        if (node.tag === "video") {
          for (const [k, v] of Object.entries(entries)) {
            videoController.notifyPropWritten(node, k, v);
          }
        } else if (node.tag === "audio") {
          for (const [k, v] of Object.entries(entries)) {
            audioController.notifyPropWritten(node, k, v);
          }
        } else if (isChannelStoreTag(node.tag)) {
          for (const [k, v] of Object.entries(entries)) {
            channelStore.notifyPropWritten(node, k, v);
          }
        } else if (isMediaHelperTag(node.tag)) {
          for (const [k, v] of Object.entries(entries)) {
            mediaHelpersController.notifyPropWritten(node, k, v);
          }
        } else if (isControlOrPanelTag(node.tag)) {
          for (const [k, v] of Object.entries(entries)) {
            controlsAndPanelsController.notifyPropWritten(node, k, v);
          }
        } else if (isKeyboardTag(node.tag)) {
          for (const [k, v] of Object.entries(entries)) {
            keyboardsController.notifyPropWritten(node, k, v);
          }
        } else if (
          isDialogNodeTag(node.tag) ||
          node.tag === "stdDlgKeyboardItem" ||
          node.tag === "stdDlgActionCardItem"
        ) {
          for (const [k, v] of Object.entries(entries)) {
            dialogManager.notifyDialogPropWritten(node, k, v);
          }
        }
        markDirtyWithDependents(node);
      });
    },

    removeNodeProps: (_anchorNodeRef, nodeRef, propsRef) => {
      const entries = incomingSDApi.getObject(propsRef) as Record<string, unknown>;
      queueOp(() => {
        const node = nodes.get(nodeRef);
        if (!node || !entries) {
          return;
        }
        for (const key of Object.keys(entries)) {
          delete node.props[key];
        }
        markDirtyWithDependents(node);
      });
    },

    setFocus: (_anchorNodeRef, nodeRef, focus) => {
      queueOp(() => {
        const node = nodes.get(nodeRef);
        if (!node) {
          return;
        }
        focusEngine.setFocus(node, focus);
      });
    },

    registerFieldChangeHandler: (_anchorNodeRef, nodeRef, fieldRef) => {
      const fieldName = resolveString(fieldRef);
      if (!fieldName) {
        return;
      }
      let fields = observedFields.get(nodeRef);
      if (!fields) {
        fields = new Set();
        observedFields.set(nodeRef, fields);
      }
      fields.add(fieldName);
      if (
        fieldName === "boundsChange" ||
        fieldName === "isTextEllipsized" ||
        fieldName === "wrappedLines"
      ) {
        queueOp(() => {
          const node = nodes.get(nodeRef);
          if (node) {
            dirtyNodes.add(node);
          }
        });
      }
    },

    unregisterFieldHandler: (_anchorNodeRef, nodeRef, fieldRef) => {
      const fieldName = resolveString(fieldRef);
      if (!fieldName) {
        return;
      }
      const fields = observedFields.get(nodeRef);
      fields?.delete(fieldName);
      if (fields && fields.size === 0) {
        observedFields.delete(nodeRef);
      }
    },
  };

  return {
    anchorNode,
    anchorNodeRef,
    rootNode,
    treeManipulationApi,
    setFieldChangeHandler: (handler) => {
      fieldChangeHandler = handler;
    },
    commitTransaction,
    resyncAll,
    setStageSize,
    getStats: () => ({
      commitCount,
      lastBatchOps,
      lastDirtyNodes,
      nodeCount: Math.max(0, nodes.size - 1),
    }),
    onCommit: (listener) => {
      commitListeners.add(listener);
      return () => {
        commitListeners.delete(listener);
      };
    },
    getNode: (ref) => nodes.get(ref),
    getNodeByElement: (element) => elementToNode.get(element),
    findNodeById,
    dispatchFieldChange,
    isModalOpen: () => dialogManager.isModalOpen(),
    focusEngine,
    getFocusedNode: () => focusEngine.getFocusedNode(),
    getFocusChain: () => focusEngine.getFocusChain(),
    dispatchRemoteKey: (key, press) => {
      if (dialogManager.isModalOpen()) {
        dialogManager.handleRemoteKey(key, press);
        if (dirtyNodes.size > 0) {
          flushDirtyNodes();
        }
        return { handled: false, blockedByModal: true };
      }
      const result = focusEngine.dispatchKey(key, press);
      if (dirtyNodes.size > 0) {
        flushDirtyNodes();
      }
      return result;
    },
    channelStore,
    videoController,
    audioController,
    diagnostics,
    getDiagnostics: () => diagnostics.getDiagnostics(),
    clearDiagnostics: () => diagnostics.clear(),
    recordDiagnostic: (input) => diagnostics.record(input),
    onDiagnosticsChange: (listener) => diagnostics.subscribe(listener),
    dispose: () => {
      disposed = true;
      diagnostics.dispose();
      commitListeners.clear();
      tweenController.dispose();
      animationController.dispose();
      audioController.dispose();
      videoController.dispose();
      dialogManager.dispose();
      focusEngine.dispose();
      channelStore.dispose();
      listsAndGridsController.dispose();
      controlsAndPanelsController.dispose();
      mediaHelpersController.dispose();
      keyboardsController.dispose();
      for (const node of nodes.values()) {
        cleanupHostNode(node);
        if (node.tag === "layoutGroup") {
          cleanupLayoutGroup(node);
        } else if (node.tag === "maskGroup") {
          cleanupMaskGroup(node);
        } else if (node.tag === "bounding-tracker") {
          cleanupBoundingTracker(node);
        }
      }
      nodes.clear();
      observedFields.clear();
      refDependents.clear();
    },
  };
}
