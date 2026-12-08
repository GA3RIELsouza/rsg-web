import "@rsg-web/core/shims";
import "@fontsource/inter/400.css";
import "@fontsource/inter/700.css";

import type { RemoteKeyEvent } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { createKeyboardFocusBridge, mountRsgApp } from "@rsg-web/core";

import { App } from "./App";
import { GridScene } from "./GridScene";
import { ShowcaseScene } from "./ShowcaseScene";
import { SlideshowScene } from "./SlideshowScene";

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
    if (sceneParam === "grid") {
      return (
        <GridScene
          keyEvent={keyEvent()}
          focusActive={focusActive()}
          setHandledKeys={setHandledKeys}
        />
      );
    }
    if (sceneParam === "slideshow") {
      return (
        <SlideshowScene
          keyEvent={keyEvent()}
          focusActive={focusActive()}
          setHandledKeys={setHandledKeys}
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
      fontFamily: "'Inter', sans-serif",
    },
    onModalOpenChange: (isOpen) => {
      setFocusActive(!isOpen);
    },
    hud: {
      focusBridge: bridge,
    },
  }
);
