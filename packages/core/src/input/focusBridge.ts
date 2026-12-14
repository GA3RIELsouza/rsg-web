import { RemoteKey, type RemoteKeyEvent, type RemoteKeyName } from "@roku-sdk/interfaces";

import { isTextInputKeyboardTag } from "../keyboards.js";
import type { HostNode } from "../nodes.js";
import type { SceneGraphKeyDispatchResult } from "../focusEngine.js";

export type KeyboardBridgeEventSource = "keyboard" | "programmatic";

export type KeyboardBridgeEventOutcome =
  | "handled"
  | "blocked_focus_inactive"
  | "unhandled_key";

export interface KeyboardBridgeEventRecord {
  timestamp: number;
  key: RemoteKeyName;
  press: boolean;
  source: KeyboardBridgeEventSource;
  outcome: KeyboardBridgeEventOutcome;
  repeat?: boolean;
  /** SceneGraph node that handled the key natively (e.g. `key-handler#innerKH`), if any. */
  handledBy?: string;
}

export interface SceneGraphKeyHost {
  isModalOpen: () => boolean;
  getFocusedNode?: () => HostNode | null;
  dispatchRemoteKey: (key: RemoteKeyName, press: boolean) => SceneGraphKeyDispatchResult;
}

export interface KeyboardFocusBridgeOptions {
  /** Fallback handler for keys not consumed by native SceneGraph nodes (e.g. `RootFocusBoundary`). */
  onKeyEvent?: (event: RemoteKeyEvent) => void;
  /** Optional `DomTreeHost` to route keys through native `<key-handler>` / `<focusable-group>` nodes first. */
  host?: SceneGraphKeyHost;
  /** Lazy getter for the `DomTreeHost` when the bridge is created before `mountRsgApp`. */
  getHost?: () => SceneGraphKeyHost | null | undefined;
  isFocusActive?: () => boolean;
  getHandledKeys?: () => Record<string, boolean> | undefined;
  keyMap?: Record<string, RemoteKeyName>;
  /** Ignore keyboard events originating from editable controls (default: true). */
  ignoreEditableTargets?: boolean;
  /** Allow repeated keydown events while a repeatable key is held (default: true). */
  allowRepeat?: boolean;
  /** Remote keys eligible for key-repeat when held down (default: Up, Down, Left, Right). */
  repeatableKeys?: Iterable<RemoteKeyName>;
}

export interface KeyboardDispatchOptions {
  repeat?: boolean;
}

export interface KeyboardFocusBridge {
  attach: (target?: EventTarget) => () => void;
  detach: () => void;
  attachHost: (host: SceneGraphKeyHost | null) => void;
  getHost: () => SceneGraphKeyHost | null;
  dispatchKey: (key: RemoteKeyName, press: boolean, options?: KeyboardDispatchOptions) => boolean;
  mapKeyboardEvent: (event: Pick<KeyboardEvent, "key" | "code">) => RemoteKeyName | undefined;
  getFocusActive: () => boolean;
  getHandledKeys: () => Record<string, boolean> | undefined;
  getKeyMap: () => Record<string, RemoteKeyName>;
  onKeyAttempt: (listener: (entry: KeyboardBridgeEventRecord) => void) => () => void;
}

export const DEFAULT_REPEATABLE_KEYS: readonly RemoteKeyName[] = [
  RemoteKey.Up,
  RemoteKey.Down,
  RemoteKey.Left,
  RemoteKey.Right,
];

export const DEFAULT_KEY_MAP: Record<string, RemoteKeyName> = {
  ArrowUp: RemoteKey.Up,
  ArrowDown: RemoteKey.Down,
  ArrowLeft: RemoteKey.Left,
  ArrowRight: RemoteKey.Right,
  Enter: RemoteKey.Select,
  Escape: RemoteKey.Back,
  Backspace: RemoteKey.Back,
  "*": RemoteKey.Info,
  o: RemoteKey.Info,
  O: RemoteKey.Info,
  r: RemoteKey.InstantReplay,
  R: RemoteKey.InstantReplay,
  " ": RemoteKey.Play,
  "-": "Lit_-",
};

function isEditableNode(node: unknown): boolean {
  if (!node || typeof node !== "object" || !("nodeType" in node)) {
    return false;
  }

  let el: HTMLElement | null =
    (node as Node).nodeType === 1
      ? (node as HTMLElement)
      : (node as Node).parentElement;

  while (el) {
    const tag = el.tagName?.toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return true;
    }

    const ceAttr =
      typeof el.getAttribute === "function" ? el.getAttribute("contenteditable") : null;
    if (ceAttr !== null) {
      const normalized = ceAttr.trim().toLowerCase();
      if (normalized === "false") {
        return false;
      }
      if (normalized === "" || normalized === "true" || normalized === "plaintext-only") {
        return true;
      }
    }

    if (el.isContentEditable) {
      return true;
    }

    el = el.parentElement;
  }

  return false;
}

function isEditableEventTarget(event: Event, attachTarget: EventTarget): boolean {
  const target = event.target;
  if (isEditableNode(target)) {
    return true;
  }

  // Fallback to document.activeElement when events are dispatched on window/document/body.
  const isNonSpecificTarget =
    !target ||
    typeof target !== "object" ||
    !("nodeType" in target) ||
    (target as Node).nodeType === 9 ||
    ((target as Node).nodeType === 1 &&
      ((target as HTMLElement).tagName?.toUpperCase() === "BODY" ||
        (target as HTMLElement).tagName?.toUpperCase() === "HTML"));

  if (!isNonSpecificTarget) {
    return false;
  }

  const targetAsWin = target as Window | null | undefined;
  const attachAsWin = attachTarget as Window | null | undefined;
  const targetAsDoc = target as Document | null | undefined;
  const doc: Document | null =
    targetAsDoc && "activeElement" in targetAsDoc
      ? targetAsDoc
      : targetAsWin?.document ??
        attachAsWin?.document ??
        (typeof document !== "undefined" ? document : null);

  return isEditableNode(doc?.activeElement);
}

export function createKeyboardFocusBridge(
  options: KeyboardFocusBridgeOptions
): KeyboardFocusBridge {
  const keyMap = { ...DEFAULT_KEY_MAP, ...options.keyMap };
  const ignoreEditableTargets = options.ignoreEditableTargets !== false;
  const allowRepeat = options.allowRepeat !== false;
  const repeatableKeySet = new Set<RemoteKeyName>(
    options.repeatableKeys ?? DEFAULT_REPEATABLE_KEYS
  );
  const attemptListeners = new Set<(entry: KeyboardBridgeEventRecord) => void>();
  let attachedHost: SceneGraphKeyHost | null = null;
  let cleanup: (() => void) | undefined;

  const resolveHost = (): SceneGraphKeyHost | null => {
    return attachedHost ?? options.getHost?.() ?? options.host ?? null;
  };

  const attachHost = (host: SceneGraphKeyHost | null) => {
    attachedHost = host;
  };

  const getFocusActive = (): boolean => {
    const activeHost = resolveHost();
    if (activeHost?.isModalOpen()) {
      return false;
    }
    return options.isFocusActive ? Boolean(options.isFocusActive()) : true;
  };

  const getHandledKeys = (): Record<string, boolean> | undefined => {
    const handled = options.getHandledKeys?.();
    return handled ? { ...handled } : undefined;
  };

  const getKeyMap = (): Record<string, RemoteKeyName> => {
    return { ...keyMap };
  };

  const emitAttempt = (entry: KeyboardBridgeEventRecord) => {
    for (const listener of attemptListeners) {
      try {
        listener(entry);
      } catch {
        // Keep key dispatch resilient to observer errors.
      }
    }
  };

  const mapKeyboardEvent = (
    event: Pick<KeyboardEvent, "key" | "code">
  ): RemoteKeyName | undefined => {
    return keyMap[event.key];
  };

  const dispatchKeyInternal = (
    key: RemoteKeyName,
    press: boolean,
    source: KeyboardBridgeEventSource,
    repeat = false
  ): boolean => {
    const timestamp = Date.now();
    const repeatFields = repeat ? { repeat: true } : {};
    const activeHost = resolveHost();

    // Native SceneGraph routing runs first (deepest-first along the focus chain),
    // matching Roku OS where keys bubble through <key-handler> and <focusable-group>
    // before reaching the FocusBoundary anchor node.
    if (activeHost) {
      const sgResult = activeHost.dispatchRemoteKey(key, press);
      if (sgResult.blockedByModal) {
        emitAttempt({
          timestamp,
          key,
          press,
          source,
          outcome: "blocked_focus_inactive",
          ...repeatFields,
        });
        return false;
      }
      if (sgResult.handled) {
        const handlerNode = sgResult.handledBy;
        const handlerId =
          handlerNode && typeof handlerNode.props.id === "string" && handlerNode.props.id
            ? `#${handlerNode.props.id}`
            : "";
        const handledBy = handlerNode ? `${handlerNode.tag}${handlerId}` : undefined;
        emitAttempt({
          timestamp,
          key,
          press,
          source,
          outcome: "handled",
          ...(handledBy ? { handledBy } : {}),
          ...repeatFields,
        });
        return true;
      }
    }

    if (!options.onKeyEvent) {
      emitAttempt({
        timestamp,
        key,
        press,
        source,
        outcome: "unhandled_key",
        ...repeatFields,
      });
      return false;
    }

    if (!getFocusActive()) {
      emitAttempt({
        timestamp,
        key,
        press,
        source,
        outcome: "blocked_focus_inactive",
        ...repeatFields,
      });
      return false;
    }
    const handledKeys = options.getHandledKeys?.();
    if (handledKeys && !handledKeys[key]) {
      emitAttempt({
        timestamp,
        key,
        press,
        source,
        outcome: "unhandled_key",
        ...repeatFields,
      });
      return false;
    }
    options.onKeyEvent({ key, press });
    emitAttempt({
      timestamp,
      key,
      press,
      source,
      outcome: "handled",
      ...repeatFields,
    });
    return true;
  };

  const dispatchKey = (
    key: RemoteKeyName,
    press: boolean,
    dispatchOptions?: KeyboardDispatchOptions
  ): boolean => {
    return dispatchKeyInternal(key, press, "programmatic", Boolean(dispatchOptions?.repeat));
  };

  const attach = (target: EventTarget = window): (() => void) => {
    detach();

    const handleKey = (press: boolean) => (rawEvent: Event) => {
      if (ignoreEditableTargets && isEditableEventTarget(rawEvent, target)) {
        return;
      }
      const event = rawEvent as KeyboardEvent;
      const activeHost = resolveHost();
      const focusedNode = activeHost?.getFocusedNode?.() ?? null;
      const isFocusedTextInput = Boolean(
        focusedNode && !activeHost?.isModalOpen() && isTextInputKeyboardTag(focusedNode.tag)
      );

      let mapped: RemoteKeyName | undefined;
      if (isFocusedTextInput) {
        if (event.key === "Backspace") {
          mapped = "Backspace";
        } else if (
          event.key.length === 1 &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          mapped = `Lit_${encodeURIComponent(event.key)}`;
        }
      }
      if (!mapped) {
        mapped = mapKeyboardEvent(event);
      }
      if (!mapped) {
        return;
      }
      const isRepeat = press && Boolean(event.repeat);
      if (isRepeat && (!allowRepeat || !repeatableKeySet.has(mapped))) {
        if (getFocusActive()) {
          event.preventDefault();
        }
        return;
      }
      if (dispatchKeyInternal(mapped, press, "keyboard", isRepeat)) {
        event.preventDefault();
      }
    };

    const onKeyDown = handleKey(true);
    const onKeyUp = handleKey(false);
    target.addEventListener("keydown", onKeyDown);
    target.addEventListener("keyup", onKeyUp);

    cleanup = () => {
      target.removeEventListener("keydown", onKeyDown);
      target.removeEventListener("keyup", onKeyUp);
      cleanup = undefined;
    };

    return cleanup;
  };

  const detach = () => {
    cleanup?.();
  };

  const onKeyAttempt = (listener: (entry: KeyboardBridgeEventRecord) => void): (() => void) => {
    attemptListeners.add(listener);
    return () => {
      attemptListeners.delete(listener);
    };
  };

  return {
    attach,
    detach,
    attachHost,
    getHost: resolveHost,
    dispatchKey,
    mapKeyboardEvent,
    getFocusActive,
    getHandledKeys,
    getKeyMap,
    onKeyAttempt,
  };
}
