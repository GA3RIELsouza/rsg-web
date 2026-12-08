import {
  GraphicsPlatform,
  RemoteKey,
  RuntimeInterfaces,
  type DeviceInfo,
  type RemoteKeyEvent,
} from "@roku-sdk/interfaces";
import { createSignal, Show } from "@roku-sdk/solid";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createKeyboardFocusBridge,
  installRuntimeShims,
  mountRsgApp,
  updateRuntimeDeviceInfo,
  type BoundingRect,
} from "../src/index";

function getTranslate(el: HTMLElement): [number, number] {
  const match = el.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/);
  if (!match) {
    return [0, 0];
  }
  return [Number(match[1]), Number(match[2])];
}

describe("Phase 2 — LayoutGroup, MaskGroup, BoundingTracker & Dev HUD", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    installRuntimeShims();
  });

  it("positions LayoutGroup children vertically and horizontally with itemSpacings and anchor alignment", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const [addAfter, setAddAfter] = createSignal(true);
    const [direction, setDirection] = createSignal<"vert" | "horiz">("vert");
    const [horizAlign, setHorizAlign] = createSignal<"left" | "center" | "right" | "custom">("center");
    const [vertAlign, setVertAlign] = createSignal<"top" | "center" | "bottom" | "custom">("center");

    const mounted = mountRsgApp(
      () => (
        <layoutGroup
          id="stack"
          translation={[960, 540]}
          layoutDirection={direction()}
          horizAlignment={horizAlign()}
          vertAlignment={vertAlign()}
          itemSpacings={[20]}
          addItemSpacingAfterChild={addAfter()}
        >
          <rectangle id="a" width={100} height={40} color="0xFF0000FF" translation={[15, 25]} />
          <rectangle id="b" width={200} height={60} color="0x00FF00FF" translation={[35, 45]} />
          <animation duration={0.2} />
        </layoutGroup>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const a = container.querySelector('[data-rsg-id="a"]') as HTMLElement;
    const b = container.querySelector('[data-rsg-id="b"]') as HTMLElement;

    // vert, center/center, addItemSpacingAfterChild=true: totalH = 40 + 20 + 60 + 20 = 140 => startY = -70
    expect(getTranslate(a)).toEqual([-50, -70]);
    expect(getTranslate(b)).toEqual([-100, -10]);

    // addItemSpacingAfterChild=false: totalH = 40 + 20 + 60 = 120 => startY = -60
    setAddAfter(false);
    await mounted.awaitTransaction();
    expect(getTranslate(a)).toEqual([-50, -60]);
    expect(getTranslate(b)).toEqual([-100, 0]);

    // Switch to horiz, right/bottom: totalW = 100 + 20 + 200 = 320 => startX = -320, y = -height
    setDirection("horiz");
    setHorizAlign("right");
    setVertAlign("bottom");
    await mounted.awaitTransaction();
    expect(getTranslate(a)).toEqual([-320, -40]);
    expect(getTranslate(b)).toEqual([-200, -60]);

    // Custom cross-axis keeps child's own translation[1]; custom main-axis coerces back to "left".
    setHorizAlign("custom");
    setVertAlign("custom");
    await mounted.awaitTransaction();
    expect(getTranslate(a)).toEqual([0, 25]);
    expect(getTranslate(b)).toEqual([120, 45]);

    mounted.dispose();
  });

  it("re-lays out LayoutGroup when children hide, resize, or mount/unmount and supports nesting", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const [showMiddle, setShowMiddle] = createSignal(true);
    const [firstVisible, setFirstVisible] = createSignal(true);
    const [firstWidth, setFirstWidth] = createSignal(100);

    const mounted = mountRsgApp(
      () => (
        <layoutGroup
          id="outer"
          layoutDirection="horiz"
          itemSpacings={[10, 30]}
          addItemSpacingAfterChild={false}
        >
          <rectangle id="c1" visible={firstVisible()} width={firstWidth()} height={50} color="0x111111FF" />
          <Show when={showMiddle()}>
            <layoutGroup id="inner" layoutDirection="vert" itemSpacings={[10]} addItemSpacingAfterChild={false}>
              <rectangle id="i1" width={80} height={30} color="0x222222FF" />
              <rectangle id="i2" width={120} height={40} color="0x333333FF" />
            </layoutGroup>
          </Show>
          <rectangle id="c3" width={60} height={50} color="0x444444FF" />
        </layoutGroup>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const inner = container.querySelector('[data-rsg-id="inner"]') as HTMLElement;
    const c3 = container.querySelector('[data-rsg-id="c3"]') as HTMLElement;
    // c1 (100) + spacing[0] (10) = 110; inner max width = 120; c3 at 110 + 120 + spacing[1] (30) = 260
    expect(getTranslate(inner)).toEqual([110, 0]);
    expect(getTranslate(c3)).toEqual([260, 0]);

    // Resize first child -> inner and c3 shift by +50.
    setFirstWidth(150);
    await mounted.awaitTransaction();
    expect(getTranslate(inner)).toEqual([160, 0]);
    expect(getTranslate(c3)).toEqual([310, 0]);

    // Hide first child -> inner moves to 0, c3 moves to 120 + spacing[0] (10) = 130.
    setFirstVisible(false);
    await mounted.awaitTransaction();
    expect(getTranslate(inner)).toEqual([0, 0]);
    expect(getTranslate(c3)).toEqual([130, 0]);

    // Remove middle child -> c3 moves to 0.
    setShowMiddle(false);
    await mounted.awaitTransaction();
    expect(getTranslate(c3)).toEqual([0, 0]);

    mounted.dispose();
  });

  it("applies CSS alpha masks on MaskGroup and disables masking on non-OpenGL device profiles", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const [offset, setOffset] = createSignal<[number, number]>([40, 20]);
    const onMaskWidth = vi.fn();
    const onMaskHeight = vi.fn();

    const mounted = mountRsgApp(
      () => (
        <maskGroup
          id="masked"
          maskUri="pkg:/images/fade.png"
          maskSize={[400, 0]}
          maskOffset={offset()}
          onMaskBitmapWidth={onMaskWidth}
          onMaskBitmapHeight={onMaskHeight}
        >
          <rectangle id="content" width={600} height={300} color="0x336699FF" />
        </maskGroup>
      ),
      { container, pkgBaseUrl: "/assets" }
    );

    await mounted.awaitTransaction();

    const maskedEl = container.querySelector('[data-rsg-id="masked"]') as HTMLElement;
    expect(maskedEl.style.maskImage).toContain("/assets/images/fade.png");
    expect(maskedEl.style.maskSize).toBe("400px auto");
    expect(maskedEl.style.maskPosition).toBe("40px 20px");
    expect(maskedEl.style.width).toBe("600px");
    expect(maskedEl.style.height).toBe("300px");

    setOffset([80, 10]);
    await mounted.awaitTransaction();
    expect(maskedEl.style.maskPosition).toBe("80px 10px");

    const maskHost = mounted.host.findNodeById("masked")!;
    expect(mounted.host.dispatchFieldChange(maskHost.ref, "maskBitmapWidth", 512)).toBe(true);
    expect(mounted.host.dispatchFieldChange(maskHost.ref, "maskBitmapHeight", 256)).toBe(true);
    await mounted.awaitTransaction();
    expect(onMaskWidth).toHaveBeenCalledWith(512);
    expect(onMaskHeight).toHaveBeenCalledWith(256);

    // Switch to non-OpenGL profile -> mask clears cleanly.
    updateRuntimeDeviceInfo({ graphicsPlatform: GraphicsPlatform.DirectFB });
    mounted.host.resyncAll();
    expect(maskedEl.style.maskImage).toBe("");

    // Switch back to OpenGL -> mask reapplies.
    updateRuntimeDeviceInfo({ graphicsPlatform: GraphicsPlatform.OpenGL });
    mounted.host.resyncAll();
    expect(maskedEl.style.maskImage).toContain("/assets/images/fade.png");

    mounted.dispose();
  });

  it("reports BoundingTracker live bounds via onBoundsChange and scales getBoundingClientRect to 1920x1080", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const reports: BoundingRect[] = [];
    const [boxW, setBoxW] = createSignal(240);
    const [doMeasure, setDoMeasure] = createSignal(false);

    const mounted = mountRsgApp(
      () => (
        <bounding-tracker
          id="tracker"
          translation={[100, 50]}
          doMeasure={doMeasure()}
          onBoundsChange={(rect: BoundingRect) => reports.push(rect)}
        >
          <rectangle id="tracked-rect" width={boxW()} height={80} color="0x00AAFFFF" />
        </bounding-tracker>
      ),
      { container }
    );

    await mounted.awaitTransaction();
    expect(reports).toEqual([{ x: 100, y: 50, width: 240, height: 80 }]);

    // Resizing child triggers updated bounds report.
    setBoxW(360);
    await mounted.awaitTransaction();
    expect(reports[reports.length - 1]).toEqual({ x: 100, y: 50, width: 360, height: 80 });

    // Verify getBoundingClientRect() scaling back to 1920x1080 stage coordinates (0.5x preview scale).
    const stageEl = mounted.stage.stage;
    const rootEl = mounted.stage.root;
    const rectEl = container.querySelector('[data-rsg-id="tracked-rect"]') as HTMLElement;

    vi.spyOn(stageEl, "getBoundingClientRect").mockReturnValue({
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
    vi.spyOn(rootEl, "getBoundingClientRect").mockReturnValue({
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
    vi.spyOn(rectEl, "getBoundingClientRect").mockReturnValue({
      x: 75,
      y: 40,
      left: 75,
      top: 40,
      right: 325,
      bottom: 100,
      width: 250,
      height: 60,
      toJSON: () => ({}),
    } as DOMRect);

    setDoMeasure(true);
    await mounted.awaitTransaction();
    expect(reports[reports.length - 1]).toEqual({ x: 150, y: 80, width: 500, height: 120 });

    mounted.dispose();
  });

  it("attaches collapsible Preview HUD with virtual remote, tree inspector, focus ring, and profile switcher", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [focusedIndex, setFocusedIndex] = createSignal(0);
    const receivedKeys: RemoteKeyEvent[] = [];

    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => {
        receivedKeys.push(ev);
        if (ev.press && ev.key === RemoteKey.Right) {
          setFocusedIndex(1);
        }
      },
    });

    const mounted = mountRsgApp(
      () => (
        <group id="scene">
          <layoutGroup
            id="nav-row"
            translation={[100, 200]}
            layoutDirection="horiz"
            itemSpacings={[40]}
            addItemSpacingAfterChild={false}
          >
            <group id="nav-a" gainFocus={focusedIndex() === 0}>
              <rectangle width={200} height={100} color="0x334155FF" />
            </group>
            <group id="nav-b" gainFocus={focusedIndex() === 1}>
              <rectangle width={200} height={100} color="0x334155FF" />
            </group>
          </layoutGroup>
          <maskGroup id="hud-mask" maskUri="pkg:/images/mask.png">
            <rectangle width={100} height={100} color="0xFFFFFFFF" />
          </maskGroup>
        </group>
      ),
      {
        container,
        hud: { focusBridge: bridge },
      }
    );

    await mounted.awaitTransaction();

    expect(mounted.hud).toBeDefined();
    expect(mounted.hud!.isOpen()).toBe(false);
    // Stage remains completely clean while HUD is collapsed and focus bounds are disabled.
    expect(mounted.stage.stage.querySelector("[data-rsg-hud]")).toBeNull();
    expect(mounted.stage.stage.querySelector("[data-rsg-hud-focus-ring]")).toBeNull();

    // Open HUD via F12 shortcut.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "F12", bubbles: true }));
    expect(mounted.hud!.isOpen()).toBe(true);

    // Tree inspector shows nodes and highlights focused node.
    const focusedRow = container.querySelector('[data-rsg-hud-node-focused="true"]') as HTMLElement;
    expect(focusedRow).not.toBeNull();
    expect(focusedRow.dataset.rsgHudNodeId).toBe("nav-a");

    // Click virtual remote Right and Lit_-.
    const rightBtn = container.querySelector(`[data-rsg-hud-key="${RemoteKey.Right}"]`) as HTMLButtonElement;
    const dashBtn = container.querySelector('[data-rsg-hud-key="Lit_-"]') as HTMLButtonElement;
    rightBtn.click();
    await mounted.awaitTransaction();
    dashBtn.click();

    expect(receivedKeys).toEqual([
      { key: RemoteKey.Right, press: true },
      { key: RemoteKey.Right, press: false },
      { key: "Lit_-", press: true },
      { key: "Lit_-", press: false },
    ]);

    const newFocusedRow = container.querySelector('[data-rsg-hud-node-focused="true"]') as HTMLElement;
    expect(newFocusedRow.dataset.rsgHudNodeId).toBe("nav-b");

    // Clicking a node in the tree shows its props.
    const maskRow = container.querySelector('[data-rsg-hud-node-id="hud-mask"]') as HTMLElement;
    maskRow.click();
    const propsText = (container.querySelector("[data-rsg-hud-props]") as HTMLElement).textContent;
    expect(propsText).toContain("<maskGroup#hud-mask>");
    expect(propsText).toContain("pkg:/images/mask.png");

    // Enable focus bounds overlay -> ring appears over nav-b's stage bounds (100 + 200 + 40 = 340, 200).
    const focusToggle = container.querySelector("[data-rsg-hud-focus-toggle]") as HTMLInputElement;
    focusToggle.checked = true;
    focusToggle.dispatchEvent(new Event("change"));
    const ring = mounted.stage.stage.querySelector("[data-rsg-hud-focus-ring]") as HTMLElement;
    expect(ring).not.toBeNull();
    expect(ring.style.left).toBe("340px");
    expect(ring.style.top).toBe("200px");
    expect(ring.style.width).toBe("200px");
    expect(ring.style.height).toBe("100px");

    // Switch device profile to non-OpenGL -> DeviceInfo updates & MaskGroup clears mask.
    const profileSelect = container.querySelector("[data-rsg-hud-profile]") as HTMLSelectElement;
    profileSelect.value = "pre16-directfb";
    profileSelect.dispatchEvent(new Event("change"));

    const rokuGlobal = (
      globalThis as unknown as { roku: { getRuntimeSingletonSync: (k: string) => unknown } }
    ).roku;
    const deviceInfo = rokuGlobal.getRuntimeSingletonSync(RuntimeInterfaces.DeviceInfo) as DeviceInfo;
    expect(deviceInfo.graphicsPlatform).toBe(GraphicsPlatform.DirectFB);
    expect(deviceInfo.osVersion.major).toBe("14");

    const maskEl = container.querySelector('[data-rsg-id="hud-mask"]') as HTMLElement;
    expect(maskEl.style.maskImage).toBe("");

    // Disable focus bounds overlay -> ring removed cleanly.
    mounted.hud!.setFocusBoundsEnabled(false);
    expect(mounted.stage.stage.querySelector("[data-rsg-hud-focus-ring]")).toBeNull();

    mounted.dispose();
    expect(container.querySelector("[data-rsg-hud]")).toBeNull();
  });
});
