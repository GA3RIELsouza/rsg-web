import { RemoteKey, type RemoteKeyEvent, type RemoteKeyName } from "@roku-sdk/interfaces";

export interface KeyboardFocusBridgeOptions {
  onKeyEvent: (event: RemoteKeyEvent) => void;
  isFocusActive?: () => boolean;
  getHandledKeys?: () => Record<string, boolean> | undefined;
  keyMap?: Record<string, RemoteKeyName>;
}

export interface KeyboardFocusBridge {
  attach: (target?: EventTarget) => () => void;
  detach: () => void;
  dispatchKey: (key: RemoteKeyName, press: boolean) => boolean;
  mapKeyboardEvent: (event: Pick<KeyboardEvent, "key" | "code">) => RemoteKeyName | undefined;
}

const DEFAULT_KEY_MAP: Record<string, RemoteKeyName> = {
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

export function createKeyboardFocusBridge(
  options: KeyboardFocusBridgeOptions
): KeyboardFocusBridge {
  const keyMap = { ...DEFAULT_KEY_MAP, ...options.keyMap };
  let cleanup: (() => void) | undefined;

  const mapKeyboardEvent = (
    event: Pick<KeyboardEvent, "key" | "code">
  ): RemoteKeyName | undefined => {
    return keyMap[event.key];
  };

  const dispatchKey = (key: RemoteKeyName, press: boolean): boolean => {
    if (options.isFocusActive && !options.isFocusActive()) {
      return false;
    }
    const handledKeys = options.getHandledKeys?.();
    if (handledKeys && !handledKeys[key]) {
      return false;
    }
    options.onKeyEvent({ key, press });
    return true;
  };

  const attach = (target: EventTarget = window): (() => void) => {
    detach();

    const handleKey = (press: boolean) => (rawEvent: Event) => {
      const event = rawEvent as KeyboardEvent;
      const mapped = mapKeyboardEvent(event);
      if (!mapped) {
        return;
      }
      if (dispatchKey(mapped, press)) {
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

  return {
    attach,
    detach,
    dispatchKey,
    mapKeyboardEvent,
  };
}
