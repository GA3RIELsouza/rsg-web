import { createSDHelper, stringInterner } from "@roku-sdk/common";
import {
  domNodeSymbol,
  type AnchorNode,
  type AnNodeRef,
  type NodeFieldChangeEvent,
  type StructuredDataApi,
  type TmArrayRef,
  type TmNodeRef,
  type TmObjectRef,
  type TmStringRef,
  type TreeManipulationApi,
} from "@roku-sdk/interfaces";

import { createAnimationController } from "./animation";
import { createAudioController } from "./audio";
import { createDialogManager } from "./dialog";
import {
  cleanupHostNode,
  createHostNode,
  syncNodeStyles,
  type HostNode,
  type HostPropValue,
  type SyncNodeContext,
} from "./nodes";

export interface DomTreeHostOptions {
  stage?: HTMLElement;
  pkgBaseUrl?: string;
  onModalOpenChange?: (isOpen: boolean) => void;
}

export interface DomTreeHost {
  anchorNode: AnchorNode;
  anchorNodeRef: AnNodeRef;
  rootNode: HostNode;
  treeManipulationApi: TreeManipulationApi;
  setFieldChangeHandler: (handler: NodeFieldChangeEvent) => void;
  commitTransaction: () => void;
  getNode: (ref: object) => HostNode | undefined;
  findNodeById: (id: string) => HostNode | undefined;
  dispatchFieldChange: (nodeRef: TmNodeRef, fieldName: string, value: unknown) => boolean;
  isModalOpen: () => boolean;
  dispose: () => void;
}

const ANIMATION_TAGS = new Set(["animation", "sequentialAnimation", "parallelAnimation"]);
const MODAL_TAGS = new Set(["modal", "modal-dialog"]);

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
  const observedFields = new Map<TmNodeRef, Set<string>>();
  // Maps referenced metadata nodes (e.g., font, effect, dialog) to visual/modal nodes using them.
  const refDependents = new Map<object, Set<HostNode>>();
  let fieldChangeHandler: NodeFieldChangeEvent | undefined;
  let queuedOps: Array<() => void> = [];
  const dirtyNodes = new Set<HostNode>();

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

  const syncContext: SyncNodeContext = {
    pkgBaseUrl,
    dispatchFieldChange,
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
    },
    dispatchFieldChange,
  });

  const audioController = createAudioController(pkgBaseUrl, dispatchFieldChange);

  const dialogManager = createDialogManager({
    stage: stageEl,
    dispatchFieldChange,
    onModalOpenChange: options.onModalOpenChange,
  });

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
    // Dialog child updates (e.g. stdDlgButton text) bubble up to the owning modal node.
    let ancestor = node.parent;
    while (ancestor) {
      const ancestorDeps = refDependents.get(ancestor.ref);
      if (ancestorDeps) {
        for (const dep of ancestorDeps) {
          if (MODAL_TAGS.has(dep.tag)) {
            dirtyNodes.add(dep);
          }
        }
      }
      if (MODAL_TAGS.has(ancestor.tag) || ANIMATION_TAGS.has(ancestor.tag) || ancestor.tag === "audio") {
        dirtyNodes.add(ancestor);
      }
      ancestor = ancestor.parent;
    }
  };

  const commitTransaction = () => {
    if (queuedOps.length === 0 && dirtyNodes.size === 0) {
      return;
    }
    const ops = queuedOps;
    queuedOps = [];
    for (const op of ops) {
      op();
    }

    const toSync = Array.from(dirtyNodes);
    dirtyNodes.clear();

    for (const node of toSync) {
      if (node.element) {
        syncNodeStyles(node, syncContext);
      } else if (ANIMATION_TAGS.has(node.tag)) {
        animationController.syncAnimationNode(node);
      } else if (node.tag === "audio") {
        audioController.syncAudioNode(node);
      } else if (MODAL_TAGS.has(node.tag)) {
        dialogManager.syncModalNode(node);
      }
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
      markDirtyWithDependents(node);
    });
  };

  const cleanupSubtree = (node: HostNode) => {
    cleanupHostNode(node);
    if (ANIMATION_TAGS.has(node.tag)) {
      animationController.removeAnimationNode(node);
    } else if (node.tag === "audio") {
      audioController.removeAudioNode(node);
    } else if (MODAL_TAGS.has(node.tag)) {
      dialogManager.removeModalNode(node);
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
          const prevIdx = child.parent.children.indexOf(child);
          if (prevIdx !== -1) {
            child.parent.children.splice(prevIdx, 1);
          }
        }
        child.parent = parent;
        parent.children.push(child);
        if (parent.element && child.element) {
          parent.element.appendChild(child.element);
        }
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
          const prevIdx = newChild.parent.children.indexOf(newChild);
          if (prevIdx !== -1) {
            newChild.parent.children.splice(prevIdx, 1);
          }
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
        const index = parent.children.indexOf(child);
        if (index !== -1) {
          parent.children.splice(index, 1);
        }
        child.parent = null;
        child.element?.remove();
        cleanupSubtree(child);
        observedFields.delete(childRef);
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
        node.focused = focus;
        markDirtyWithDependents(node);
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
    getNode: (ref) => nodes.get(ref),
    findNodeById,
    dispatchFieldChange,
    isModalOpen: () => dialogManager.isModalOpen(),
    dispose: () => {
      animationController.dispose();
      audioController.dispose();
      dialogManager.dispose();
      for (const node of nodes.values()) {
        cleanupHostNode(node);
      }
      nodes.clear();
      observedFields.clear();
      refDependents.clear();
    },
  };
}
