import "@rsg-web/core/shims";

import type { RemoteKeyEvent } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { createKeyboardFocusBridge, mountRsgApp } from "@rsg-web/core";

import { App } from "./App";
import { ShowcaseScene } from "./ShowcaseScene";

const container = document.getElementById("app");
if (!container) {
  throw new Error("Missing #app container");
}

const sceneParam = new URLSearchParams(window.location.search).get("scene");
const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);
const [focusActive, setFocusActive] = createSignal(true);
let handledKeys: Record<string, boolean> | undefined;

const setHandledKeys = (keys: Record<string, boolean>) => {
  handledKeys = keys;
};

const bridge = createKeyboardFocusBridge({
  onKeyEvent: (event) => setKeyEvent(event),
  isFocusActive: () => focusActive(),
  getHandledKeys: () => handledKeys,
});

bridge.attach(window);

mountRsgApp(
  () => {
    if (sceneParam === "showcase") {
      return (
        <ShowcaseScene
          keyEvent={keyEvent()}
          focusActive={focusActive()}
          setHandledKeys={setHandledKeys}
        />
      );
    }
    if (sceneParam === "dialog") {
      return (
        <ShowcaseScene
          keyEvent={keyEvent()}
          focusActive={focusActive()}
          setHandledKeys={setHandledKeys}
          showDialog={true}
        />
      );
    }
    return (
      <App
        keyEvent={keyEvent()}
        focusActive={focusActive()}
        setHandledKeys={setHandledKeys}
      />
    );
  },
  {
    container,
    stage: {
      backgroundColor: "#0f1117",
    },
    onModalOpenChange: (isOpen) => {
      setFocusActive(!isOpen);
    },
    hud: {
      focusBridge: bridge,
    },
  }
);
