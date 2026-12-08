import {
  RuntimeInterfaces,
  type RemoteKeyEvent,
  type UIResolutionRaw,
} from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createKeyboardFocusBridge,
  installRuntimeShims,
  mountRsgApp,
  type RuntimeDeviceInfo,
} from "../src/index";

describe("Phase 5 — Dev HUD Upgrades (Node Picker, Resolution Switcher & Commit Counter)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    installRuntimeShims();
  });

  it("supports click-to-inspect stage node picking with hover bounds, click interception, and Escape cancel", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const leakedKeys: RemoteKeyEvent[] = [];
    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => leakedKeys.push(ev),
    });
    const detachBridge = bridge.attach(window);

    const mounted = mountRsgApp(
      () => (
        <group id="root-scene">
          <rectangle
            id="hero-card"
            translation={[120, 80]}
            width={480}
            height={220}
            color="0x1E293BFF"
          />
          <label
            id="hero-title"
            translation={[160, 140]}
            width={320}
            height={48}
            text="Inspectable Title"
            color="0xFFFFFFFF"
          />
        </group>
      ),
      {
        container,
        hud: { focusBridge: bridge, defaultOpen: true },
      }
    );

    await mounted.awaitTransaction();

    const hud = mounted.hud!;
    const pickBtn = container.querySelector("[data-rsg-hud-pick]") as HTMLButtonElement;
    const cardEl = container.querySelector('[data-rsg-id="hero-card"]') as HTMLElement;
    const titleEl = container.querySelector('[data-rsg-id="hero-title"]') as HTMLElement;

    const underlyingClick = vi.fn();
    cardEl.addEventListener("click", underlyingClick);

    // Arm picker mode.
    expect(hud.isPickerActive()).toBe(false);
    pickBtn.click();
    expect(hud.isPickerActive()).toBe(true);
    expect(pickBtn.dataset.rsgHudPickActive).toBe("true");
    expect(mounted.stage.stage.style.cursor).toBe("crosshair");

    // Hovering a visual node highlights its stage coordinates.
    cardEl.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, cancelable: true }));
    const highlight = mounted.stage.stage.querySelector(
      "[data-rsg-hud-pick-highlight]"
    ) as HTMLElement;
    expect(highlight).not.toBeNull();
    expect(highlight.dataset.rsgHudPickNodeId).toBe("hero-card");
    expect(highlight.style.left).toBe("120px");
    expect(highlight.style.top).toBe("80px");
    expect(highlight.style.width).toBe("480px");
    expect(highlight.style.height).toBe("220px");

    // Clicking picks the node, blocks underlying interaction, updates HUD inspector, and disarms.
    cardEl.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(underlyingClick).not.toHaveBeenCalled();
    expect(hud.isPickerActive()).toBe(false);
    expect(mounted.stage.stage.querySelector("[data-rsg-hud-pick-highlight]")).toBeNull();
    expect(hud.getSelectedNode()?.props.id).toBe("hero-card");

    const selectedRow = container.querySelector('[data-rsg-hud-node-selected="true"]') as HTMLElement;
    expect(selectedRow).not.toBeNull();
    expect(selectedRow.dataset.rsgHudNodeId).toBe("hero-card");
    expect((container.querySelector("[data-rsg-hud-props]") as HTMLElement).textContent).toContain(
      "<rectangle#hero-card>"
    );

    // Coordinate-based fallback when clicking on stage.stage directly (0.5x scale).
    vi.spyOn(mounted.stage.stage, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 960,
      bottom: 540,
      width: 960,
      height: 540,
      toJSON: () => ({}),
    } as DOMRect);

    pickBtn.click();
    expect(hud.isPickerActive()).toBe(true);
    // Stage point (200, 160) -> scaled client point (100, 80) lands on hero-title (above hero-card).
    mounted.stage.stage.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 100, clientY: 80 })
    );
    expect(hud.isPickerActive()).toBe(false);
    expect(hud.getSelectedNode()?.props.id).toBe("hero-title");
    expect((container.querySelector("[data-rsg-hud-props]") as HTMLElement).textContent).toContain(
      "Inspectable Title"
    );

    // Escape cancels picker mode without dispatching Back to focusBridge.
    pickBtn.click();
    expect(hud.isPickerActive()).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(hud.isPickerActive()).toBe(false);
    expect(leakedKeys).toEqual([]);

    // Clicking normal elements after disarming works normally.
    const titleClick = vi.fn();
    titleEl.addEventListener("click", titleClick);
    titleEl.click();
    expect(titleClick).toHaveBeenCalledTimes(1);

    detachBridge();
    mounted.dispose();
  });

  it("switches stage resolution between 1080p FHD and 720p HD, updating DeviceInfo, scaling, and host resync", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const resolutionEvents: UIResolutionRaw[] = [];
    const rokuGlobal = (
      globalThis as unknown as { roku: { getRuntimeSingletonSync: (k: string) => unknown } }
    ).roku;

    const mounted = mountRsgApp(
      () => (
        <group id="res-scene">
          <video id="bg-video" />
        </group>
      ),
      {
        container,
        hud: { defaultOpen: true },
      }
    );

    await mounted.awaitTransaction();

    const deviceInfo = rokuGlobal.getRuntimeSingletonSync(
      RuntimeInterfaces.DeviceInfo
    ) as RuntimeDeviceInfo;
    deviceInfo.setUIResolutionChangeHandler((res) => resolutionEvents.push(res));

    const resyncSpy = vi.spyOn(mounted.host, "resyncAll");

    expect(mounted.stage.width).toBe(1920);
    expect(mounted.stage.height).toBe(1080);
    expect(mounted.stage.stage.dataset.rsgStage).toBe("1920x1080");
    expect(deviceInfo.videoMode).toBe("1080p");
    expect(deviceInfo.displaySize).toEqual({ w: 1920, h: 1080, width: 1920, height: 1080 });

    const btn720 = container.querySelector('[data-rsg-hud-res="720p"]') as HTMLButtonElement;
    const btn1080 = container.querySelector('[data-rsg-hud-res="1080p"]') as HTMLButtonElement;
    expect(btn1080.dataset.rsgHudResActive).toBe("true");
    expect(btn720.dataset.rsgHudResActive).toBe("false");

    // Switch to 720p HD.
    btn720.click();
    expect(mounted.stage.width).toBe(1280);
    expect(mounted.stage.height).toBe(720);
    expect(mounted.stage.stage.dataset.rsgStage).toBe("1280x720");
    expect(mounted.stage.stage.style.width).toBe("1280px");
    expect(mounted.stage.stage.style.height).toBe("720px");
    expect(deviceInfo.videoMode).toBe("720p");
    expect(deviceInfo.displaySize).toEqual({ w: 1280, h: 720, width: 1280, height: 720 });
    expect(deviceInfo.uiResolution).toEqual({ name: 1, width: 1280, height: 720 });
    expect(resolutionEvents[resolutionEvents.length - 1]).toEqual({
      name: 1,
      width: 1280,
      height: 720,
    });
    expect(resyncSpy).toHaveBeenCalledTimes(1);
    expect(btn720.dataset.rsgHudResActive).toBe("true");
    expect(btn1080.dataset.rsgHudResActive).toBe("false");

    // Video without explicit width/height resizes to match the new 720p stage.
    const videoEl = container.querySelector('[data-rsg-id="bg-video"]') as HTMLElement;
    expect(videoEl.style.width).toBe("1280px");
    expect(videoEl.style.height).toBe("720px");

    // Switch back to 1080p FHD.
    btn1080.click();
    expect(mounted.stage.width).toBe(1920);
    expect(mounted.stage.height).toBe(1080);
    expect(mounted.stage.stage.dataset.rsgStage).toBe("1920x1080");
    expect(deviceInfo.videoMode).toBe("1080p");
    expect(deviceInfo.uiResolution).toEqual({ name: 2, width: 1920, height: 1080 });
    expect(resyncSpy).toHaveBeenCalledTimes(2);
    expect(videoEl.style.width).toBe("1920px");
    expect(videoEl.style.height).toBe("1080px");

    mounted.dispose();
  });

  it("tracks transaction commits on DomTreeHost and updates the live Dev HUD counter badge", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const [labelText, setLabelText] = createSignal("Initial");

    const mounted = mountRsgApp(
      () => <label id="counter-label" text={labelText()} width={300} height={40} />,
      {
        container,
        hud: { defaultOpen: true },
      }
    );

    await mounted.awaitTransaction();

    const badge = container.querySelector("[data-rsg-hud-commits]") as HTMLElement;
    const initialStats = mounted.host.getStats();
    expect(initialStats.commitCount).toBeGreaterThanOrEqual(1);
    expect(initialStats.lastBatchOps).toBeGreaterThan(0);
    expect(initialStats.lastDirtyNodes).toBeGreaterThan(0);
    expect(initialStats.nodeCount).toBeGreaterThanOrEqual(1);
    expect(badge.dataset.rsgHudCommitCount).toBe(String(initialStats.commitCount));
    expect(badge.textContent).toContain(`Commits: ${initialStats.commitCount}`);

    setLabelText("Updated 1");
    await mounted.awaitTransaction();
    const afterFirst = mounted.host.getStats();
    expect(afterFirst.commitCount).toBe(initialStats.commitCount + 1);
    expect(badge.dataset.rsgHudCommitCount).toBe(String(afterFirst.commitCount));

    setLabelText("Updated 2");
    await mounted.awaitTransaction();
    const afterSecond = mounted.host.getStats();
    expect(afterSecond.commitCount).toBe(afterFirst.commitCount + 1);
    expect(badge.dataset.rsgHudCommitCount).toBe(String(afterSecond.commitCount));

    mounted.dispose();
  });
});
