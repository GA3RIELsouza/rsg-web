import { RemoteKey, RuntimeInterfaces, type DeviceInfo, type Registry } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createKeyboardFocusBridge,
  installRuntimeShims,
  mountRsgApp,
  parseRsgColor,
  resolveAssetUrl,
} from "../src/index";

describe("@rsg-web/core helpers", () => {
  it("converts RSG 0xRRGGBBAA colors to CSS #RRGGBBAA", () => {
    expect(parseRsgColor("0x112233FF")).toBe("#112233FF");
    expect(parseRsgColor("0xAABBCC")).toBe("#AABBCC");
    expect(parseRsgColor("#44556680")).toBe("#44556680");
    expect(parseRsgColor(0x00ff00cc)).toBe("#00ff00cc");
    expect(parseRsgColor(null)).toBeUndefined();
  });

  it("maps pkg:/ URIs to browser asset URLs", () => {
    expect(resolveAssetUrl("pkg:/images/hero.png")).toBe("/images/hero.png");
    expect(resolveAssetUrl("pkg:/fonts/sans.ttf", "/assets")).toBe("/assets/fonts/sans.ttf");
    expect(resolveAssetUrl("https://example.com/a.png")).toBe("https://example.com/a.png");
  });

  it("installs runtime singletons and hasFeature on globalThis.roku", async () => {
    installRuntimeShims({
      features: { custom_feature: true },
      registryPrefix: "test-reg:",
    });

    const rokuGlobal = (
      globalThis as unknown as {
        roku: {
          getRuntimeSingleton: (k: string) => Promise<unknown>;
          getRuntimeSingletonSync: (k: string) => unknown;
          hasFeature: (k: string) => boolean;
        };
      }
    ).roku;

    const deviceInfo = rokuGlobal.getRuntimeSingletonSync(
      RuntimeInterfaces.DeviceInfo
    ) as DeviceInfo;
    expect(deviceInfo.videoMode).toBe("1080p");
    expect(deviceInfo.graphicsPlatform).toBe("opengl");
    expect(deviceInfo.osVersion.major).toBe("16");

    const registry = (await rokuGlobal.getRuntimeSingleton(
      RuntimeInterfaces.Registry
    )) as Registry;
    const section = registry.create("prefs");
    section.write("theme", "dark");
    expect(section.read("theme")).toBe("dark");
    expect(section.exists("theme")).toBe(true);
    expect(section.delete("theme")).toBe(true);
    expect(section.read("theme")).toBeNull();

    expect(rokuGlobal.hasFeature("custom_feature")).toBe(true);
    expect(rokuGlobal.hasFeature("unknown_feature")).toBe(false);
  });

  it("maps keyboard events and respects focusActive and handledKeys", () => {
    const received: Array<{ key: string; press: boolean }> = [];
    let active = true;
    let handled: Record<string, boolean> | undefined = {
      [RemoteKey.Right]: true,
      [RemoteKey.Select]: true,
    };

    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => received.push(ev),
      isFocusActive: () => active,
      getHandledKeys: () => handled,
    });

    expect(bridge.mapKeyboardEvent({ key: "ArrowRight", code: "ArrowRight" })).toBe(
      RemoteKey.Right
    );
    expect(bridge.mapKeyboardEvent({ key: "Enter", code: "Enter" })).toBe(RemoteKey.Select);
    expect(bridge.mapKeyboardEvent({ key: "Escape", code: "Escape" })).toBe(RemoteKey.Back);
    expect(bridge.mapKeyboardEvent({ key: "-", code: "Minus" })).toBe("Lit_-");

    expect(bridge.dispatchKey(RemoteKey.Right, true)).toBe(true);
    expect(bridge.dispatchKey(RemoteKey.Left, true)).toBe(false);

    active = false;
    expect(bridge.dispatchKey(RemoteKey.Select, true)).toBe(false);
    expect(received).toEqual([{ key: RemoteKey.Right, press: true }]);

    handled = undefined;
    active = true;
    expect(bridge.dispatchKey(RemoteKey.Back, false)).toBe(true);
  });
});

describe("mountRsgApp DOM renderer", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts RSG nodes on a 1920x1080 stage and batches reactive updates on preCommit", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [labelText, setLabelText] = createSignal("Initial");
    const [color, setColor] = createSignal("0x112233FF");
    const onLoadStatus = vi.fn();

    const mounted = mountRsgApp(
      () => (
        <group id="panel" translation={[100, 200]}>
          <font uri="pkg:/fonts/test.ttf" size={32} />
          <rectangle id="bg" width={400} height={120} color={color()} />
          <label id="greeting" width={400} height={60} text={labelText()} color="0xFFFFFFFF" />
          <poster id="hero" uri="pkg:/images/hero.png" onLoadStatus={onLoadStatus} />
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const stage = container.querySelector('[data-rsg-stage="1920x1080"]');
    expect(stage).not.toBeNull();

    const panel = container.querySelector('[data-rsg-id="panel"]') as HTMLElement;
    expect(panel).not.toBeNull();
    expect(panel.dataset.rsgNode).toBe("group");
    expect(panel.style.transform).toContain("translate(100px, 200px)");

    // Non-visual metadata nodes stay in host tree without cluttering visual DOM.
    expect(container.querySelector('[data-rsg-node="font"]')).toBeNull();

    const bg = container.querySelector('[data-rsg-id="bg"]') as HTMLElement;
    expect(bg.style.width).toBe("400px");
    expect(bg.style.height).toBe("120px");

    const greeting = container.querySelector('[data-rsg-id="greeting"]') as HTMLElement;
    expect(greeting.textContent).toBe("Initial");

    setLabelText("Updated");
    setColor("0xFF00AAFF");
    await mounted.awaitTransaction();

    expect(greeting.textContent).toBe("Updated");
    expect(bg.style.backgroundColor).toBeTruthy();

    const panelHost = mounted.host.rootNode.children[0];
    const posterHost = panelHost?.children.find((child) => child.tag === "poster");
    expect(posterHost).toBeDefined();
    expect(mounted.host.dispatchFieldChange(posterHost!.ref, "loadStatus", "ready")).toBe(true);
    await mounted.awaitTransaction();
    expect(onLoadStatus).toHaveBeenCalledWith("ready");

    mounted.dispose();
    expect(container.querySelector('[data-rsg-stage="1920x1080"]')).toBeNull();
  });
});
