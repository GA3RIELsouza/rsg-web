import {
  RemoteKey,
  RuntimeInterfaces,
  type Input,
  type InputParams,
  type LaunchConfig,
  type LaunchParams,
  type RemoteKeyEvent,
} from "@roku-sdk/interfaces";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  captureStageScreenshot,
  createKeyboardFocusBridge,
  DEFAULT_REPEATABLE_KEYS,
  downloadStageScreenshot,
  installRuntimeShims,
  mountRsgApp,
  mountRsgAppWithHmr,
  type HmrHotContext,
  type KeyboardBridgeEventRecord,
  type StageScreenshotDownloadResult,
} from "../src/index";

describe("Phase 12 — TV Ergonomics: Safe-Area Guides, In-HUD Deep-Link/Input, Save PNG & Key Repeat", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
    installRuntimeShims();
    vi.restoreAllMocks();
  });

  it("renders toggleable 93% Action-Safe and 90% Title-Safe guides scaled for 1080p/720p, persists across HMR, and cleans up on destroy", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const mounted = mountRsgApp(
      () => (
        <group id="safe-area-scene">
          <rectangle id="bg" width={1920} height={1080} color="0x0F172AFF" />
        </group>
      ),
      {
        container,
        hud: { defaultOpen: true },
      }
    );

    await mounted.awaitTransaction();

    // Off by default so stage stays untouched and getState() remains backward-compatible.
    expect(mounted.hud!.isSafeAreaGuidesEnabled()).toBe(false);
    expect(mounted.hud!.getState().safeAreaGuidesEnabled).toBeUndefined();
    expect(mounted.stage.stage.querySelector("[data-rsg-hud-safe-area-overlay]")).toBeNull();

    // Toggle on via HUD checkbox -> 1920x1080 guides appear.
    const safeAreaToggle = container.querySelector(
      "[data-rsg-hud-safe-area-toggle]"
    ) as HTMLInputElement;
    expect(safeAreaToggle).not.toBeNull();
    expect(safeAreaToggle.checked).toBe(false);

    safeAreaToggle.checked = true;
    safeAreaToggle.dispatchEvent(new Event("change", { bubbles: true }));

    expect(mounted.hud!.isSafeAreaGuidesEnabled()).toBe(true);
    expect(mounted.hud!.getState().safeAreaGuidesEnabled).toBe(true);

    const overlay = mounted.stage.stage.querySelector(
      "[data-rsg-hud-safe-area-overlay]"
    ) as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(overlay.style.pointerEvents).toBe("none");
    expect(overlay.dataset.rsgHudSafeAreaResolution).toBe("1920x1080");

    const actionBox = overlay.querySelector("[data-rsg-hud-safe-area-action]") as HTMLElement;
    const titleBox = overlay.querySelector("[data-rsg-hud-safe-area-title]") as HTMLElement;
    expect(actionBox.dataset.rsgHudSafeAreaPercent).toBe("93");
    expect(actionBox.textContent).toContain("Action Safe 93%");
    expect(actionBox.style.left).toBe("67px");
    expect(actionBox.style.top).toBe("38px");
    expect(actionBox.style.width).toBe("1786px");
    expect(actionBox.style.height).toBe("1004px");

    expect(titleBox.dataset.rsgHudSafeAreaPercent).toBe("90");
    expect(titleBox.textContent).toContain("Title Safe 90%");
    expect(titleBox.style.left).toBe("96px");
    expect(titleBox.style.top).toBe("54px");
    expect(titleBox.style.width).toBe("1728px");
    expect(titleBox.style.height).toBe("972px");

    // Switch stage to 720p -> guides rescale dynamically.
    mounted.hud!.setResolution("720p");
    expect(overlay.dataset.rsgHudSafeAreaResolution).toBe("1280x720");
    expect(actionBox.style.left).toBe("45px");
    expect(actionBox.style.top).toBe("25px");
    expect(actionBox.style.width).toBe("1190px");
    expect(actionBox.style.height).toBe("670px");
    expect(titleBox.style.left).toBe("64px");
    expect(titleBox.style.top).toBe("36px");
    expect(titleBox.style.width).toBe("1152px");
    expect(titleBox.style.height).toBe("648px");

    // Disable programmatically -> overlay removed from stage.
    mounted.hud!.setSafeAreaGuidesEnabled(false);
    expect(safeAreaToggle.checked).toBe(false);
    expect(mounted.hud!.getState().safeAreaGuidesEnabled).toBeUndefined();
    expect(mounted.stage.stage.querySelector("[data-rsg-hud-safe-area-overlay]")).toBeNull();

    // Re-enable and verify hud.destroy() removes the overlay cleanly.
    mounted.hud!.setSafeAreaGuidesEnabled(true);
    expect(mounted.stage.stage.querySelector("[data-rsg-hud-safe-area-overlay]")).not.toBeNull();
    mounted.hud!.destroy();
    expect(mounted.stage.stage.querySelector("[data-rsg-hud-safe-area-overlay]")).toBeNull();
    mounted.dispose();

    // Persist safeAreaGuidesEnabled across HMR remount cycles.
    const hotData: Record<string, unknown> = {};
    let disposeCb: ((data: Record<string, unknown>) => void) | null = null;
    const hot: HmrHotContext = {
      data: hotData,
      dispose: (cb) => {
        disposeCb = cb;
      },
    };
    const hmrContainer = document.createElement("div");
    document.body.appendChild(hmrContainer);

    const first = mountRsgAppWithHmr(() => <group id="hmr-safe-area" />, {
      container: hmrContainer,
      hud: { defaultOpen: true },
      hot,
    });
    await first.awaitTransaction();
    first.hud!.setSafeAreaGuidesEnabled(true);
    disposeCb!(hotData);

    const second = mountRsgAppWithHmr(() => <group id="hmr-safe-area" />, {
      container: hmrContainer,
      hud: true,
      hot,
    });
    await second.awaitTransaction();
    expect(second.hud!.isSafeAreaGuidesEnabled()).toBe(true);
    expect(second.stage.stage.querySelector("[data-rsg-hud-safe-area-overlay]")).not.toBeNull();
    second.dispose();
  });

  it("manages key/value rows in the In-HUD Deep-Link & Input Tester, dispatches Launch/Input callbacks, and isolates typed keys from focusBridge", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const leakedKeys: RemoteKeyEvent[] = [];
    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => leakedKeys.push(ev),
    });
    const detachBridge = bridge.attach(window);

    const onLaunchParams = vi.fn();
    const onInputParams = vi.fn();

    const mounted = mountRsgApp(() => <group id="deeplink-scene" />, {
      container,
      hud: {
        focusBridge: bridge,
        defaultOpen: true,
        onLaunchParams,
        onInputParams,
      },
    });
    await mounted.awaitTransaction();

    // Register LaunchConfig and Input runtime listeners.
    const roku = (
      globalThis as unknown as {
        roku: { getRuntimeSingletonSync: (name: string) => unknown };
      }
    ).roku;
    const launchConfig = roku.getRuntimeSingletonSync(RuntimeInterfaces.LaunchConfig) as LaunchConfig;
    const inputApi = roku.getRuntimeSingletonSync(RuntimeInterfaces.Input) as Input;
    const runtimeLaunches: LaunchParams[] = [];
    const runtimeInputs: InputParams[] = [];
    launchConfig.setLaunchParamsUpdateHandler((params) => runtimeLaunches.push(params));
    inputApi.setInputHandler((params) => runtimeInputs.push(params));

    // Collapsed by default.
    const toggleBtn = container.querySelector("[data-rsg-hud-deeplink-toggle]") as HTMLButtonElement;
    const bodyEl = container.querySelector("[data-rsg-hud-deeplink-body]") as HTMLElement;
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(bodyEl.style.display).toBe("none");

    // Expand tester.
    toggleBtn.click();
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    expect(bodyEl.style.display).toBe("flex");

    // Apply a quick preset ("episode"), add a custom param, edit it, and remove one row.
    const episodePreset = container.querySelector(
      '[data-rsg-hud-deeplink-preset="episode"]'
    ) as HTMLButtonElement;
    episodePreset.click();

    const addBtn = container.querySelector("[data-rsg-hud-deeplink-add]") as HTMLButtonElement;
    addBtn.click();

    const rows = container.querySelectorAll("[data-rsg-hud-deeplink-row]");
    expect(rows.length).toBe(3);

    const customKey = container.querySelector('[data-rsg-hud-deeplink-key="2"]') as HTMLInputElement;
    const customVal = container.querySelector(
      '[data-rsg-hud-deeplink-value="2"]'
    ) as HTMLInputElement;

    // Typing remote-mapped keys inside parameter inputs must NOT leak to focusBridge.
    customKey.focus();
    for (const key of ["ArrowRight", "Enter", "Backspace", "o", " "]) {
      customKey.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }
    expect(leakedKeys).toEqual([]);

    customKey.value = "source";
    customKey.dispatchEvent(new Event("input", { bubbles: true }));
    customVal.value = "banner";
    customVal.dispatchEvent(new Event("input", { bubbles: true }));

    // Send Launch -> delivers to LaunchConfig AND onLaunchParams.
    const launchBtn = container.querySelector("[data-rsg-hud-deeplink-launch]") as HTMLButtonElement;
    launchBtn.click();

    const expectedPayload = {
      contentId: "episode-101",
      mediaType: "episode",
      source: "banner",
    };
    expect(runtimeLaunches).toEqual([expectedPayload]);
    expect(onLaunchParams).toHaveBeenCalledWith(expectedPayload);

    const statusEl = container.querySelector("[data-rsg-hud-deeplink-status]") as HTMLElement;
    expect(statusEl.dataset.rsgHudDeeplinkLastAction).toBe("launch");
    expect(statusEl.dataset.rsgHudDeeplinkLastHandled).toBe("true");
    expect(statusEl.textContent).toContain("LaunchConfig + preview");

    // Remove the middle row (mediaType) and send Input -> delivers to Input AND onInputParams.
    const removeBtn = container.querySelector(
      '[data-rsg-hud-deeplink-remove="1"]'
    ) as HTMLButtonElement;
    removeBtn.click();
    expect(container.querySelectorAll("[data-rsg-hud-deeplink-row]").length).toBe(2);

    const inputBtn = container.querySelector("[data-rsg-hud-deeplink-input]") as HTMLButtonElement;
    inputBtn.click();

    const expectedInputPayload = {
      contentId: "episode-101",
      source: "banner",
    };
    expect(runtimeInputs).toEqual([expectedInputPayload]);
    expect(onInputParams).toHaveBeenCalledWith(expectedInputPayload);
    expect(statusEl.dataset.rsgHudDeeplinkLastAction).toBe("input");
    expect(statusEl.textContent).toContain("Input + preview");

    detachBridge();
    mounted.dispose();
  });

  it("captures clean-room stage screenshots without HUD markup across SVG fallback and mocked Canvas PNG paths, and triggers download cleanup", async () => {
    vi.useFakeTimers();
    const container = document.createElement("div");
    document.body.appendChild(container);

    const screenshots: StageScreenshotDownloadResult[] = [];
    const mounted = mountRsgApp(
      () => (
        <group id="shot-root" translation={[40, 60]} opacity={0.9}>
          <rectangle
            id="card-bg"
            width={420}
            height={220}
            color="0x1E293BFF"
            effect={
              <effect
                borderRadius={16}
                borderWidth={4}
                borderPadding={2}
                borderColor="0x38BDF8FF"
                gradientStyle="linear"
                gradientColors={["0x0EA5E9FF", "0x1E293BFF"]}
                gradientAngle={90}
              />
            }
          />
          <poster
            id="thumb"
            uri="pkg:/images/thumb.png"
            translation={[20, 20]}
            width={160}
            height={90}
            loadDisplayMode="scaleToFit"
          />
          <label
            id="headline"
            translation={[200, 30]}
            width={200}
            height={60}
            text="Stage Capture"
            color="0xF8FAFCFF"
          />
          <video id="preview-video" translation={[20, 120]} width={160} height={80} />
          <busySpinner id="loader" translation={[200, 120]} width={48} height={48} />
          <group id="clipped" clippingRect={[0, 0, 100, 50]} rotation={Math.PI / 6}>
            <rectangle width={120} height={60} color="0x22C55EFF" />
          </group>
        </group>
      ),
      {
        container,
        hud: {
          defaultOpen: true,
          defaultSafeAreaGuides: true,
          onScreenshot: (res) => screenshots.push(res),
        },
      }
    );

    await mounted.awaitTransaction();

    // 1. Default happy-dom path (no Canvas 2D) -> clean-room SVG fallback with zero HUD markup.
    const svgShot = captureStageScreenshot(mounted.host, mounted.stage);
    expect(svgShot.format).toBe("svg");
    expect(svgShot.mimeType).toBe("image/svg+xml");
    expect(svgShot.width).toBe(1920);
    expect(svgShot.height).toBe(1080);
    expect(svgShot.dataUrl.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    expect(svgShot.svg).toContain("Stage Capture");
    expect(svgShot.svg).toContain("linearGradient");
    expect(svgShot.svg).toContain("clipPath");
    expect(svgShot.svg).toContain("rotate(-30)");
    expect(svgShot.svg).not.toContain("rsg-web Inspector");
    expect(svgShot.svg).not.toContain("Action Safe 93%");
    expect(svgShot.svg).not.toContain("data-rsg-hud");

    // 2. Mock Canvas 2D -> PNG rasterization path + download anchor trigger & cleanup.
    const fillRectSpy = vi.fn();
    const fillTextSpy = vi.fn();
    const mockCtx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      globalAlpha: 1,
      font: "",
      textAlign: "left",
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      rect: vi.fn(),
      arc: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillRect: fillRectSpy,
      strokeRect: vi.fn(),
      fillText: fillTextSpy,
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    };

    const origCreateElement = document.createElement.bind(document);
    const clickedAnchors: Array<{ download: string; href: string }> = [];
    vi.spyOn(document, "createElement").mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === "canvas") {
        (el as HTMLCanvasElement).getContext = vi.fn(() => mockCtx as unknown as CanvasRenderingContext2D);
        (el as HTMLCanvasElement).toDataURL = vi.fn(() => "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==");
      }
      if (tagName.toLowerCase() === "a") {
        const anchor = el as HTMLAnchorElement;
        vi.spyOn(anchor, "click").mockImplementation(() => {
          clickedAnchors.push({ download: anchor.download, href: anchor.href });
        });
      }
      return el;
    }) as typeof document.createElement);

    // Click HUD "Save PNG" button.
    const shotBtn = container.querySelector("[data-rsg-hud-screenshot]") as HTMLButtonElement;
    expect(shotBtn).not.toBeNull();
    expect(shotBtn.textContent).toBe("Save PNG");

    shotBtn.click();

    expect(screenshots.length).toBe(1);
    expect(screenshots[0].format).toBe("png");
    expect(screenshots[0].mimeType).toBe("image/png");
    expect(screenshots[0].dataUrl).toBe("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==");
    expect(screenshots[0].fileName).toMatch(/^rsg-stage-1920x1080-\d{8}-\d{6}\.png$/);
    expect(fillRectSpy).toHaveBeenCalled();
    expect(fillTextSpy).toHaveBeenCalled();

    // Download anchor was triggered and immediately removed from the DOM.
    expect(clickedAnchors.length).toBe(1);
    expect(clickedAnchors[0].download).toBe(screenshots[0].fileName);
    expect(clickedAnchors[0].href).toBe(screenshots[0].dataUrl);
    expect(document.querySelector("[data-rsg-screenshot-download]")).toBeNull();

    // Button shows temporary "Saved!" feedback and resets cleanly.
    expect(shotBtn.textContent).toBe("Saved!");
    expect(shotBtn.dataset.rsgHudScreenshotStatus).toBe("saved");
    vi.advanceTimersByTime(1600);
    expect(shotBtn.textContent).toBe("Save PNG");
    expect(shotBtn.dataset.rsgHudScreenshotStatus).toBeUndefined();

    // Explicit format: "svg" skips canvas and downloads .svg.
    const explicitSvg = downloadStageScreenshot(mounted.host, mounted.stage, { format: "svg" });
    expect(explicitSvg.format).toBe("svg");
    expect(explicitSvg.fileName).toMatch(/\.svg$/);
    expect(document.querySelector("[data-rsg-screenshot-download]")).toBeNull();

    mounted.dispose();
  });

  it("handles realistic keyboard repeat for D-pad keys while suppressing non-repeatable action key spam, and supports custom repeat options", () => {
    expect(DEFAULT_REPEATABLE_KEYS).toEqual([
      RemoteKey.Up,
      RemoteKey.Down,
      RemoteKey.Left,
      RemoteKey.Right,
    ]);

    const received: RemoteKeyEvent[] = [];
    const attempts: KeyboardBridgeEventRecord[] = [];
    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => received.push(ev),
    });
    const unsubAttempts = bridge.onKeyAttempt((entry) => attempts.push(entry));
    const detach = bridge.attach(window);

    // 1. D-pad ArrowRight repeats cleanly and records repeat: true on attempts.
    const initialRight = new KeyboardEvent("keydown", {
      key: "ArrowRight",
      repeat: false,
      bubbles: true,
      cancelable: true,
    });
    const repeatRight = new KeyboardEvent("keydown", {
      key: "ArrowRight",
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(initialRight);
    window.dispatchEvent(repeatRight);
    expect(initialRight.defaultPrevented).toBe(true);
    expect(repeatRight.defaultPrevented).toBe(true);
    expect(received).toEqual([
      { key: RemoteKey.Right, press: true },
      { key: RemoteKey.Right, press: true },
    ]);
    expect(attempts[0].repeat).toBeUndefined();
    expect(attempts[1].repeat).toBe(true);

    // 2. Non-repeatable action keys (Enter / Backspace) suppress repeat spam while preventing default browser action.
    const initialEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      repeat: false,
      bubbles: true,
      cancelable: true,
    });
    const repeatEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    const repeatBack = new KeyboardEvent("keydown", {
      key: "Backspace",
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(initialEnter);
    window.dispatchEvent(repeatEnter);
    window.dispatchEvent(repeatBack);

    expect(initialEnter.defaultPrevented).toBe(true);
    expect(repeatEnter.defaultPrevented).toBe(true);
    expect(repeatBack.defaultPrevented).toBe(true);
    expect(received).toEqual([
      { key: RemoteKey.Right, press: true },
      { key: RemoteKey.Right, press: true },
      { key: RemoteKey.Select, press: true },
    ]);
    expect(attempts.length).toBe(3);

    unsubAttempts();
    detach();

    // 3. allowRepeat: false suppresses all key repeats including D-pad.
    const noRepeatEvents: RemoteKeyEvent[] = [];
    const noRepeatBridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => noRepeatEvents.push(ev),
      allowRepeat: false,
    });
    const detachNoRepeat = noRepeatBridge.attach(window);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", repeat: false }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", repeat: true }));
    expect(noRepeatEvents).toEqual([{ key: RemoteKey.Down, press: true }]);
    detachNoRepeat();

    // 4. Custom repeatableKeys allows repeating configured keys (e.g. Select).
    const customRepeatEvents: RemoteKeyEvent[] = [];
    const customBridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => customRepeatEvents.push(ev),
      repeatableKeys: [RemoteKey.Select],
    });
    const detachCustom = customBridge.attach(window);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", repeat: true }));
    expect(customRepeatEvents).toEqual([{ key: RemoteKey.Select, press: true }]);
    detachCustom();
  });

  it("supports press-and-hold repeat on HUD virtual remote D-pad buttons, preserves single .click(), prevents pointer+click double-fire, and clears timers on leave/destroy", async () => {
    vi.useFakeTimers();
    const container = document.createElement("div");
    document.body.appendChild(container);

    const received: RemoteKeyEvent[] = [];
    const attempts: KeyboardBridgeEventRecord[] = [];
    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => received.push(ev),
    });
    bridge.onKeyAttempt((entry) => attempts.push(entry));

    const mounted = mountRsgApp(() => <group id="hold-scene" />, {
      container,
      hud: { focusBridge: bridge, defaultOpen: true },
    });
    await mounted.awaitTransaction();

    const rightBtn = container.querySelector(
      `[data-rsg-hud-key="${RemoteKey.Right}"]`
    ) as HTMLButtonElement;
    const downBtn = container.querySelector(
      `[data-rsg-hud-key="${RemoteKey.Down}"]`
    ) as HTMLButtonElement;
    const upBtn = container.querySelector(
      `[data-rsg-hud-key="${RemoteKey.Up}"]`
    ) as HTMLButtonElement;

    // 1. Programmatic .click() still dispatches exactly one press + release.
    downBtn.click();
    expect(received).toEqual([
      { key: RemoteKey.Down, press: true },
      { key: RemoteKey.Down, press: false },
    ]);
    received.length = 0;
    attempts.length = 0;

    // 2. Press-and-hold on Right: initial press -> 350ms hold delay -> 110ms repeat cadence -> pointerup + click (no double-fire).
    rightBtn.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true }));
    expect(received).toEqual([{ key: RemoteKey.Right, press: true }]);
    expect(attempts[0].repeat).toBeUndefined();

    // Advance 349ms -> still no repeat yet.
    vi.advanceTimersByTime(349);
    expect(received.length).toBe(1);

    // Advance 1ms (350ms total) -> first repeat fires.
    vi.advanceTimersByTime(1);
    expect(received.length).toBe(2);
    expect(attempts[1].repeat).toBe(true);

    // Advance 220ms -> 2 more repeats fire (total 4 downs).
    vi.advanceTimersByTime(220);
    expect(received.length).toBe(4);
    expect(attempts[2].repeat).toBe(true);
    expect(attempts[3].repeat).toBe(true);

    // Release via pointerup + synthetic click -> emits single press: false and suppresses duplicate click.
    rightBtn.dispatchEvent(new Event("pointerup", { bubbles: true }));
    rightBtn.click();
    expect(received).toEqual([
      { key: RemoteKey.Right, press: true },
      { key: RemoteKey.Right, press: true },
      { key: RemoteKey.Right, press: true },
      { key: RemoteKey.Right, press: true },
      { key: RemoteKey.Right, press: false },
    ]);

    // Advancing timers after release emits zero extra events.
    vi.advanceTimersByTime(1000);
    expect(received.length).toBe(5);

    // 3. pointerleave stops an active hold cleanly.
    received.length = 0;
    upBtn.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(350);
    expect(received.length).toBe(2);
    upBtn.dispatchEvent(new Event("pointerleave", { bubbles: true }));
    expect(received).toEqual([
      { key: RemoteKey.Up, press: true },
      { key: RemoteKey.Up, press: true },
      { key: RemoteKey.Up, press: false },
    ]);
    vi.advanceTimersByTime(500);
    expect(received.length).toBe(3);

    // 4. hud.destroy() cancels an in-progress hold cleanly so zero timers leak.
    received.length = 0;
    upBtn.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true }));
    expect(received.length).toBe(1);
    mounted.hud!.destroy();
    vi.advanceTimersByTime(1000);
    expect(received.length).toBe(1);

    mounted.dispose();
  });
});
