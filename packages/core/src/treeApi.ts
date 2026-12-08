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

import { createHostNode, syncNodeStyles, type HostNode, type HostPropValue } from "./nodes";

export interface DomTreeHost {
  anchorNode: AnchorNode;
  anchorNodeRef: AnNodeRef;
  rootNode: HostNode;
  treeManipulationApi: TreeManipulationApi;
  setFieldChangeHandler: (handler: NodeFieldChangeEvent) => void;
  commitTransaction: () => void;
  getNode: (ref: object) => HostNode | undefined;
  dispatchFieldChange: (nodeRef: TmNodeRef, fieldName: string, value: unknown) => boolean;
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
  _outgoingSDApi: StructuredDataApi
): DomTreeHost {
  const doc = stageRoot.ownerDocument;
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

  const commitTransaction = () => {
    if (queuedOps.length === 0 && dirtyNodes.size === 0) {
      return;
    }
    const ops = queuedOps;
    queuedOps = [];
    for (const op of ops) {
      op();
    }
    for (const node of dirtyNodes) {
      syncNodeStyles(node);
    }
    dirtyNodes.clear();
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
      node.props[propName] = value;
      dirtyNodes.add(node);
    });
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
          return;
        }
        parent.children.splice(index, 0, newChild);
        newChild.parent = parent;
        if (parent.element && newChild.element) {
          const nextDomSibling = findNextDomSibling(parent, index + 1);
          parent.element.insertBefore(newChild.element, nextDomSibling);
        }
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
        observedFields.delete(childRef);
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
        node.props[propName] = nodes.get(valueRef) ?? valueRef;
        dirtyNodes.add(node);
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
        delete node.props[propName];
        dirtyNodes.add(node);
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
        dirtyNodes.add(node);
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
        dirtyNodes.add(node);
      });
    },

    setFocus: (_anchorNodeRef, nodeRef, focus) => {
      queueOp(() => {
        const node = nodes.get(nodeRef);
        if (!node) {
          return;
        }
        node.focused = focus;
        dirtyNodes.add(node);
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
    dispatchFieldChange,
  };
}
