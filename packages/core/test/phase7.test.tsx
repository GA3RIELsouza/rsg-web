import {
  RuntimeInterfaces,
  type AppInfo,
  type Input,
  type InputParams,
  type LaunchConfig,
  type LaunchParams,
  type SignalBeacon,
  type VoiceInputParams,
} from "@roku-sdk/interfaces";
import { createEffect, createSignal } from "@roku-sdk/solid";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dispatchRuntimeInput,
  dispatchRuntimeLaunchParams,
  dispatchRuntimeVoiceInput,
  getLastVoiceInputStatus,
  getRuntimeAppInfo,
  installRuntimeShims,
  mountRsgApp,
  mountRsgAppWithHmr,
  type HmrHotContext,
  type RuntimeAppManager,
  type RuntimeChannelStore,
} from "../src/index";

function getRokuGlobal() {
  return (
    globalThis as unknown as {
      roku: {
        getRuntimeSingleton: (k: string) => Promise<unknown>;
        getRuntimeSingletonSync: (k: string) => unknown;
      };
    }
  ).roku;
}

describe("Phase 7 — Manifest AppInfo, Runtime Singletons, Error Overlay & HMR", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    installRuntimeShims();
    vi.restoreAllMocks();
  });

  it("populates AppInfo fields and getManifestValue() from manifest entries with appInfo override precedence", () => {
    installRuntimeShims({
      manifest: {
        title: "Demo Channel",
        subtitle: "Clean Room Preview",
        major_version: "2",
        minor_version: "4",
        build_version: "17",
        ui_resolutions: "fhd",
        custom_flag: "enabled",
      },
    });

    const appInfo = getRokuGlobal().getRuntimeSingletonSync(RuntimeInterfaces.AppInfo) as AppInfo;
    expect(appInfo.title).toBe("Demo Channel");
    expect(appInfo.subtitle).toBe("Clean Room Preview");
    expect(appInfo.version).toBe("2.4.17");
    expect(appInfo.getManifestValue("ui_resolutions")).toBe("fhd");
    expect(appInfo.getManifestValue("custom_flag")).toBe("enabled");
    expect(appInfo.getManifestValue("missing_key")).toBeNull();
    expect(getRuntimeAppInfo()).toBe(appInfo);

    // Explicit appInfo overrides manifest values while keeping manifest lookups intact.
    installRuntimeShims({
      manifest: {
        title: "Manifest Title",
        major_version: "3",
        api_env: "staging",
      },
      appInfo: {
        title: "CLI Override Title",
      },
    });
    const overridden = getRokuGlobal().getRuntimeSingletonSync(
      RuntimeInterfaces.AppInfo
    ) as AppInfo;
    expect(overridden.title).toBe("CLI Override Title");
    expect(overridden.version).toBe("3.0.0");
    expect(overridden.getManifestValue("api_env")).toBe("staging");
  });

  it("provides clean-room Input, LaunchConfig, SignalBeacon, AppManager, and ChannelStore singletons with actionable unknown errors", async () => {
    installRuntimeShims({
      manifest: { title: "Singleton Demo", major_version: "1", minor_version: "2", build_version: "3" },
      launchParams: { contentId: "ep-101", mediaType: "episode" },
    });
    const roku = getRokuGlobal();

    // Input singleton + dispatchRuntimeInput / voice helpers
    const input = roku.getRuntimeSingletonSync(RuntimeInterfaces.Input) as Input;
    const receivedInput: InputParams[] = [];
    const receivedVoice: VoiceInputParams[] = [];
    expect(dispatchRuntimeInput({ contentId: "before-listener" })).toBe(false);

    input.setInputHandler((params) => receivedInput.push(params));
    expect(dispatchRuntimeInput({ contentId: "ep-202", mediaType: "movie" })).toBe(true);
    expect(receivedInput).toEqual([{ contentId: "ep-202", mediaType: "movie" }]);

    input.setVoiceInputHandler((params) => receivedVoice.push(params));
    expect(dispatchRuntimeVoiceInput({ type: "voice", id: 7, command: "play" })).toBe(true);
    expect(receivedVoice).toEqual([{ type: "voice", id: 7, command: "play" }]);
    expect(input.setVoiceInputStatus({ id: 7, status: "success" })).toBe(true);
    expect(getLastVoiceInputStatus()).toEqual({ id: 7, status: "success" });

    input.setInputHandler(null);
    expect(dispatchRuntimeInput({ contentId: "ignored" })).toBe(false);

    // LaunchConfig delivers initial launchParams and subsequent updates
    const launchConfig = roku.getRuntimeSingletonSync(
      RuntimeInterfaces.LaunchConfig
    ) as LaunchConfig;
    const receivedLaunch: LaunchParams[] = [];
    launchConfig.setLaunchParamsUpdateHandler((params) => receivedLaunch.push(params));
    expect(receivedLaunch).toEqual([{ contentId: "ep-101", mediaType: "episode" }]);
    expect(dispatchRuntimeLaunchParams({ contentId: "ep-303" })).toBe(true);
    expect(receivedLaunch).toEqual([
      { contentId: "ep-101", mediaType: "episode" },
      { contentId: "ep-303" },
    ]);

    // SignalBeacon logs safely without throwing
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    const beacon = roku.getRuntimeSingletonSync(RuntimeInterfaces.SignalBeacon) as SignalBeacon;
    beacon.signal("AppLaunchComplete");
    expect(debugSpy).toHaveBeenCalledWith("[rsg-web:SignalBeacon] AppLaunchComplete");

    // AppManager backed by AppInfo
    const appManager = roku.getRuntimeSingletonSync("AppManager") as RuntimeAppManager;
    expect(appManager.getAppInfo().title).toBe("Singleton Demo");
    expect(appManager.getUptime()).toBeGreaterThanOrEqual(0);
    expect(appManager.isScreensaverActive()).toBe(false);
    expect(await appManager.startApp("12345")).toBe(false);

    // ChannelStore safe read-only stub
    const store = (await roku.getRuntimeSingleton("ChannelStore")) as RuntimeChannelStore;
    expect(await store.getCatalog()).toEqual([]);
    expect(await store.getPurchases()).toEqual([]);
    expect(await store.getAllPurchases()).toEqual([]);
    expect(await store.getUserData()).toEqual({});
    expect(await store.getStoreStatus()).toEqual({ status: "ok", isAvailable: false });
    expect((await store.doOrder()).status).toBe("unavailable");

    // Unknown singletons throw actionable guidance naming runtime.singletons
    expect(() => roku.getRuntimeSingletonSync("CustomHardwareBridge")).toThrow(
      /Runtime singleton "CustomHardwareBridge" is not implemented.*runtime:\s*\{\s*singletons:/
    );

    // Custom singletons override works cleanly
    installRuntimeShims({
      singletons: {
        CustomHardwareBridge: { ping: () => "pong" },
      },
    });
    const custom = getRokuGlobal().getRuntimeSingletonSync("CustomHardwareBridge") as {
      ping: () => string;
    };
    expect(custom.ping()).toBe("pong");
  });

  it("renders in-stage Error Overlay on SolidJS render errors, supports Retry reset and Reload, and cleans up on dispose", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [shouldFail, setShouldFail] = createSignal(true);
    const onError = vi.fn();
    const onReload = vi.fn();

    const BrokenOrHealthy = () => {
      if (shouldFail()) {
        throw new TypeError("Simulated render failure");
      }
      return <label id="recovered-label" text="Recovered!" width={300} height={40} />;
    };

    const mounted = mountRsgApp(() => <BrokenOrHealthy />, {
      container,
      errorOverlay: {
        onError,
        onReload,
      },
    });

    await mounted.awaitTransaction();

    expect(mounted.errorOverlay).toBeDefined();
    expect(mounted.errorOverlay!.isVisible()).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);

    const overlayEl = container.querySelector("[data-rsg-error-overlay]") as HTMLElement;
    expect(overlayEl).not.toBeNull();
    expect(overlayEl.dataset.rsgErrorVisible).toBe("true");
    expect(overlayEl.querySelector("[data-rsg-error-name]")?.textContent).toBe("TypeError");
    expect(overlayEl.querySelector("[data-rsg-error-message]")?.textContent).toBe(
      "Simulated render failure"
    );
    expect(overlayEl.querySelector("[data-rsg-error-stack]")?.textContent).toContain(
      "Simulated render failure"
    );

    // Clicking Reload invokes onReload.
    const reloadBtn = overlayEl.querySelector("[data-rsg-error-reload]") as HTMLButtonElement;
    reloadBtn.click();
    expect(onReload).toHaveBeenCalledTimes(1);

    // Fixing state and clicking Retry resets the ErrorBoundary and mounts the recovered tree.
    setShouldFail(false);
    const retryBtn = overlayEl.querySelector("[data-rsg-error-retry]") as HTMLButtonElement;
    retryBtn.click();
    await mounted.awaitTransaction();

    expect(mounted.errorOverlay!.isVisible()).toBe(false);
    expect(overlayEl.dataset.rsgErrorVisible).toBe("false");
    const recoveredEl = container.querySelector('[data-rsg-id="recovered-label"]') as HTMLElement;
    expect(recoveredEl).not.toBeNull();
    expect(recoveredEl.textContent).toBe("Recovered!");

    // Disposing removes the overlay DOM node cleanly.
    mounted.dispose();
    expect(container.querySelector("[data-rsg-error-overlay]")).toBeNull();
  });

  it("catches reactive effect errors and lets errorOverlay: false propagate errors", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [boom, setBoom] = createSignal(false);
    const EffectCrashApp = () => {
      createEffect(() => {
        if (boom()) {
          throw new Error("Effect exploded");
        }
      });
      return <rectangle id="ok-box" width={100} height={100} color="0x336699FF" />;
    };

    const mounted = mountRsgApp(() => <EffectCrashApp />, { container });
    await mounted.awaitTransaction();
    expect(mounted.errorOverlay!.isVisible()).toBe(false);

    setBoom(true);
    await mounted.awaitTransaction();
    expect(mounted.errorOverlay!.isVisible()).toBe(true);
    expect(mounted.errorOverlay!.getLastError()?.message).toBe("Effect exploded");
    mounted.dispose();

    // With errorOverlay: false, render errors throw directly.
    const rawContainer = document.createElement("div");
    document.body.appendChild(rawContainer);
    expect(() =>
      mountRsgApp(
        () => {
          throw new Error("Uncaught raw crash");
        },
        { container: rawContainer, errorOverlay: false }
      )
    ).toThrow("Uncaught raw crash");
  });

  it("preserves Dev HUD state (open, resolution, profile, focus bounds) across HMR dispose/remount cycles", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const hotData: Record<string, unknown> = {};
    let disposeCb: ((data: Record<string, unknown>) => void) | null = null;
    const hot: HmrHotContext = {
      data: hotData,
      dispose: (cb) => {
        disposeCb = cb;
      },
    };
    const onBeforeDispose = vi.fn();

    const first = mountRsgAppWithHmr(
      () => <label id="hmr-v1" text="Version 1" width={240} height={40} />,
      {
        container,
        hud: true,
        hot,
        onBeforeDispose,
      }
    );
    await first.awaitTransaction();

    // Mutate all HUD states: open drawer, switch profile, switch resolution, enable focus bounds.
    first.hud!.setOpen(true);
    first.hud!.setProfile("os15-opengl");
    first.hud!.setResolution("720p");
    first.hud!.setFocusBoundsEnabled(true);

    expect(first.hud!.getState()).toEqual({
      isOpen: true,
      resolution: { width: 1280, height: 720 },
      activeProfileId: "os15-opengl",
      focusBoundsEnabled: true,
    });

    // Simulate Vite HMR dispose before re-evaluating module.
    expect(disposeCb).not.toBeNull();
    disposeCb!(hotData);
    expect(onBeforeDispose).toHaveBeenCalledTimes(1);
    expect(container.querySelector("[data-rsg-hud]")).toBeNull();

    // Remount updated module using the persisted hot.data.
    const second = mountRsgAppWithHmr(
      () => <label id="hmr-v2" text="Version 2" width={240} height={40} />,
      {
        container,
        hud: true,
        hot,
      }
    );
    await second.awaitTransaction();

    expect(second.hud!.isOpen()).toBe(true);
    expect(second.hud!.getActiveProfileId()).toBe("os15-opengl");
    expect(second.stage.width).toBe(1280);
    expect(second.stage.height).toBe(720);
    expect(second.hud!.isFocusBoundsEnabled()).toBe(true);
    expect(container.querySelector('[data-rsg-id="hmr-v2"]')?.textContent).toBe("Version 2");
    expect(container.querySelector('[data-rsg-id="hmr-v1"]')).toBeNull();

    second.dispose();
  });
});
