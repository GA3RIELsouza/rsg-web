import "@rsg-web/core/shims";
import "@fontsource/inter/400.css";
import "@fontsource/inter/700.css";

import type { RemoteKeyEvent } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { createKeyboardFocusBridge, mountRsgApp } from "@rsg-web/core";
import { attachEcpBridge } from "@rsg-web/vite-plugin/client";

import { App } from "./App";
import { GridScene } from "./GridScene";
import { ShowcaseScene } from "./ShowcaseScene";
import { SlideshowScene } from "./SlideshowScene";

declare const __DEV__: boolean | undefined;
declare const __RSG_ECP__: boolean | undefined;

const container = document.getElementById("app");
if (!container) {
  throw new Error("Missing #app container");
}

const initialScene = new URLSearchParams(window.location.search).get("scene");
const [scene, setScene] = createSignal<string | null>(initialScene);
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

const mounted = mountRsgApp(
  () => {
    const activeScene = scene();
    if (activeScene === "showcase") {
      return (
        <ShowcaseScene
          keyEvent={keyEvent()}
          focusActive={focusActive()}
          setHandledKeys={setHandledKeys}
        />
      );
    }
    if (activeScene === "dialog") {
      return (
        <ShowcaseScene
          keyEvent={keyEvent()}
          focusActive={focusActive()}
          setHandledKeys={setHandledKeys}
          showDialog={true}
        />
      );
    }
    if (activeScene === "grid") {
      return (
        <GridScene
          keyEvent={keyEvent()}
          focusActive={focusActive()}
          setHandledKeys={setHandledKeys}
        />
      );
    }
    if (activeScene === "slideshow") {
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

if (typeof __DEV__ !== "undefined" && __DEV__ && typeof __RSG_ECP__ !== "undefined" && __RSG_ECP__) {
  attachEcpBridge({
    host: mounted.host,
    stage: mounted.stage,
    focusBridge: bridge,
    svgScreenshotFallback: true,
    onLaunch: (params) => {
      if (typeof params.scene === "string") {
        setScene(params.scene || null);
      }
    },
  });
}
