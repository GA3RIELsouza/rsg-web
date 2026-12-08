import "@rsg-web/core/shims";

import type { RemoteKeyEvent } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { createKeyboardFocusBridge, mountRsgApp } from "@rsg-web/core";

import { App } from "./App";

const container = document.getElementById("app");
if (!container) {
  throw new Error("Missing #app container");
}

const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);
const [focusActive] = createSignal(true);
let handledKeys: Record<string, boolean> | undefined;

const bridge = createKeyboardFocusBridge({
  onKeyEvent: (event) => setKeyEvent(event),
  isFocusActive: () => focusActive(),
  getHandledKeys: () => handledKeys,
});

bridge.attach(window);

mountRsgApp(
  () => (
    <App
      keyEvent={keyEvent()}
      focusActive={focusActive()}
      setHandledKeys={(keys) => {
        handledKeys = keys;
      }}
    />
  ),
  {
    container,
    stage: {
      backgroundColor: "#0f1117",
    },
    hud: {
      focusBridge: bridge,
    },
  }
);
