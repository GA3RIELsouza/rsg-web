import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CecActiveSourceState,
  LoadStatus,
  RuntimeInterfaces,
  TextToSpeechEventType,
  type AppMemoryMonitorRaw,
  type AudioGuide,
  type Cec,
  type CecInfo,
  type ComponentLibraryFactory,
  type FileSystem,
  type FontMeasureApi,
  type HdmiAllmStatusEventRaw,
  type HdmiStatusEventRaw,
  type HdmiStatusRaw,
  type LifecycleAPI,
  type ResumeParams,
  type SignalBeacon,
  type StorageEvent,
  type SuspendParams,
  type TextToSpeech,
  type TextToSpeechEvent,
  type UIResolutionRaw,
} from "@roku-sdk/interfaces";

import {
  clearRecordedBeacons,
  clearSpeechLog,
  dispatchRuntimeCecStatus,
  dispatchRuntimeHdmiAllmStatus,
  dispatchRuntimeHdmiStatus,
  dispatchRuntimeInternetStatus,
  dispatchRuntimeLinkStatus,
  dispatchRuntimeLowGeneralMemory,
  dispatchRuntimeMemoryWarning,
  dispatchRuntimeResume,
  dispatchRuntimeScreensaverExited,
  dispatchRuntimeStorageDeviceChange,
  dispatchRuntimeSuspend,
  getRecordedBeacons,
  getRuntimeFileSystem,
  getRuntimeLifecycleState,
  getSpeechLog,
  installRuntimeShims,
  LOG_LEVEL,
  MEMORY_LEVEL,
  mountRsgApp,
  setRuntimeTtsEnabled,
  updateRuntimeMemoryProfile,
  type MountedRsgApp,
  type RuntimeDeviceInfo,
} from "../src/index";

const rokuGlobal = () =>
  (
    globalThis as unknown as {
      roku: {
        getRuntimeSingletonSync: <T = unknown>(key: string) => T;
        AudioGuideHostFunc: () => AudioGuide;
        TextToSpeechHostFunc: () => TextToSpeech;
        MemoryLevel: Record<string, number>;
        LogLevel: Record<string, number>;
      };
    }
  ).roku;

describe("Phase 14: Complete @roku-sdk/runtime Singleton & System Event Parity", () => {
  let mounted: MountedRsgApp | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    mounted?.dispose();
    mounted = null;
    container?.remove();
    container = null;
  });

  function mountWithContainer(
    component: () => unknown,
    options: Omit<Parameters<typeof mountRsgApp>[1], "container"> = {}
  ): MountedRsgApp {
    container = document.createElement("div");
    document.body.appendChild(container);
    mounted = mountRsgApp(component as Parameters<typeof mountRsgApp>[0], {
      container,
      ...options,
    });
    return mounted;
  }

  it("matches hardware MemoryLevel & LogLevel enum values and exposes all 16 RuntimeInterfaces", () => {
    installRuntimeShims();
    const roku = rokuGlobal();

    // Verified on Roku OS 16.0.4: LOW=0, NORMAL=1, CRITICAL=2.
    expect(MEMORY_LEVEL).toEqual({ LOW: 0, NORMAL: 1, CRITICAL: 2 });
    expect(roku.MemoryLevel).toEqual({ LOW: 0, NORMAL: 1, CRITICAL: 2 });
    expect(LOG_LEVEL.FATAL).toBe(5);
    expect(roku.LogLevel.FATAL).toBe(5);

    for (const key of Object.values(RuntimeInterfaces)) {
      expect(() => roku.getRuntimeSingletonSync(key)).not.toThrow();
    }
  });

  it("measures <font> nodes via FontMeasureApi with hardware maxWidth clamping and whenReady()", async () => {
    let font28Ref: { r: object } | undefined;
    let font48Ref: { r: object } | undefined;

    const app = mountWithContainer(() => (
      <group>
        <label text="Small">
          <font ref={font28Ref as never} id="f28" uri="font:SystemFontFile" size={28.9} />
        </label>
        <label text="Big">
          <font ref={font48Ref as never} id="f48" uri="font:BoldSystemFontFile" size={48} />
        </label>
      </group>
    ));
    await app.awaitTransaction();

    const fontNode28 = app.host.findNodeById("f28")!;
    const fontNode48 = app.host.findNodeById("f48")!;
    const fontMeasure = rokuGlobal().getRuntimeSingletonSync<FontMeasureApi>(
      RuntimeInterfaces.FontMeasureApi
    );

    await expect(fontMeasure.whenReady?.(fontNode28.ref)).resolves.toBeUndefined();

    const fullWidth28 = fontMeasure.getOneLineWidth(fontNode28.ref, "Hello World", 2000);
    const fullWidth48 = fontMeasure.getOneLineWidth(fontNode48.ref, "Hello World", 2000);
    expect(fullWidth28).toBeGreaterThan(0);
    expect(fullWidth48).toBeGreaterThan(fullWidth28);

    // Hardware parity: empty string -> 0; strict clamping to maxWidth (including 0 and negative).
    expect(fontMeasure.getOneLineWidth(fontNode28.ref, "", 500)).toBe(0);
    expect(fontMeasure.getOneLineWidth(fontNode28.ref, "Hello World", 50)).toBe(50);
    expect(fontMeasure.getOneLineWidth(fontNode28.ref, "Hello World", 0)).toBe(0);
    expect(fontMeasure.getOneLineWidth(fontNode28.ref, "Hello World", -1)).toBe(-1);

    // Hardware parity: ascent/descent/lineHeight/maxAdvance positive, underlinePosition negative.
    expect(fontMeasure.getOneLineHeight(fontNode28.ref)).toBeGreaterThan(0);
    expect(fontMeasure.getOneLineHeight(fontNode48.ref)).toBeGreaterThan(
      fontMeasure.getOneLineHeight(fontNode28.ref)
    );
    expect(fontMeasure.getAscent(fontNode28.ref)).toBeGreaterThan(0);
    expect(fontMeasure.getDescent(fontNode28.ref)).toBeGreaterThan(0);
    expect(fontMeasure.getMaxAdvance(fontNode28.ref)).toBeGreaterThan(0);
    expect(fontMeasure.getUnderlinePosition(fontNode28.ref)).toBeLessThan(0);
    expect(fontMeasure.getUnderlineThickness(fontNode28.ref)).toBeGreaterThan(0);
  });

  it("enforces LifecycleAPI ack guards and delivers suspend/resume payloads", () => {
    installRuntimeShims();
    const lifecycle = rokuGlobal().getRuntimeSingletonSync<LifecycleAPI>(
      RuntimeInterfaces.LifecycleAPI
    );

    // Hardware parity: calling completeSuspend/completeResume when not awaiting ack throws.
    expect(() => lifecycle.completeSuspend()).toThrow(
      "completeSuspend called when not waiting for suspend acknowledgment"
    );
    expect(() => lifecycle.completeResume()).toThrow(
      "completeResume called when not waiting for resume acknowledgment"
    );

    const suspends: SuspendParams[] = [];
    const resumes: ResumeParams[] = [];
    lifecycle.setSuspendHandler((params) => {
      suspends.push(params);
    });
    lifecycle.setResumeHandler((params) => {
      resumes.push(params);
    });

    expect(getRuntimeLifecycleState()).toBe("active");
    expect(dispatchRuntimeSuspend("screensaver")).toBe(true);
    expect(getRuntimeLifecycleState()).toBe("suspending");
    expect(suspends).toEqual([{ lastSuspendOrResumeReason: "screensaver" }]);

    lifecycle.completeSuspend();
    expect(getRuntimeLifecycleState()).toBe("suspended");
    expect(() => lifecycle.completeSuspend()).toThrow();

    expect(dispatchRuntimeResume("screensaver", { contentId: "movie-42" })).toBe(true);
    expect(getRuntimeLifecycleState()).toBe("resuming");
    expect(resumes[0]).toMatchObject({
      lastSuspendOrResumeReason: "screensaver",
      launchParams: {
        lastExitOrTerminationReason: "EXIT_UNKNOWN",
        source: "external-control",
        displayMode: "1080p",
        contentId: "movie-42",
      },
    });

    lifecycle.completeResume();
    expect(getRuntimeLifecycleState()).toBe("active");
    expect(() => lifecycle.completeResume()).toThrow();
  });

  it("implements AppMemoryMonitor with configurable limits, Hermes string heap stats, and warnings", () => {
    installRuntimeShims({
      memoryProfile: {
        memoryLimitPercent: 12,
        channelMemoryLimit: { maxForegroundMemory: 300000 },
      },
    });
    const monitor = rokuGlobal().getRuntimeSingletonSync<
      AppMemoryMonitorRaw & { enableMemoryWarningEvent: (enabled: boolean) => void }
    >(RuntimeInterfaces.AppMemoryMonitor);

    expect(monitor.apiVersion).toBe(0);
    expect(monitor.getMemoryLimitPercent()).toBe(12);
    expect(monitor.getChannelMemoryLimit().maxForegroundMemory).toBe(300000);
    expect(monitor.getChannelAvailableMemory()).toBe(264000);

    const heap = monitor.getTSHeapInfo() as Record<string, unknown>;
    expect(typeof heap.hermes_heapSize).toBe("string");
    expect(typeof heap.hermes_allocatedBytes).toBe("string");
    expect(typeof heap.hermes_numCollections).toBe("string");

    const warnings: number[] = [];
    monitor.setMemoryWarningHandler((status) => warnings.push(status.memoryUsagePercent));
    // Does not fire on registration.
    expect(warnings).toEqual([]);

    expect(dispatchRuntimeMemoryWarning({ memoryUsagePercent: 85 })).toBe(true);
    expect(warnings).toEqual([85]);
    expect(monitor.getMemoryLimitPercent()).toBe(85);

    monitor.enableMemoryWarningEvent(false);
    expect(dispatchRuntimeMemoryWarning({ memoryUsagePercent: 92 })).toBe(false);
    expect(warnings).toEqual([85]);

    updateRuntimeMemoryProfile({ memoryLimitPercent: 10, channelAvailableMemory: 250000 });
    expect(monitor.getMemoryLimitPercent()).toBe(10);
    expect(monitor.getChannelAvailableMemory()).toBe(250000);
  });

  it("captures AudioGuide and TextToSpeech utterances via both host functions and singletons", async () => {
    installRuntimeShims();
    const roku = rokuGlobal();
    const ag = roku.AudioGuideHostFunc();
    const tts = roku.TextToSpeechHostFunc();

    expect(ag).toBe(roku.getRuntimeSingletonSync(RuntimeInterfaces.AudioGuide));
    expect(tts).toBe(roku.getRuntimeSingletonSync(RuntimeInterfaces.TextToSpeech));

    // Hardware defaults verified on Roku OS 16.0.4.
    expect(tts.isEnabled()).toBe(true);
    expect(tts.getRate()).toBe(0);
    expect(tts.getPitch()).toBe(130);
    expect(tts.getVolume()).toBe(100);
    expect(tts.getLanguage()).toBe("en-US");
    expect(tts.getVoice()).toBe("");
    expect(tts.getAvailableLanguages()).toContain("en-US");

    // AudioGuide formatters and dontRepeat deduplication.
    expect(ag.speakDuration(3661, false)).toBe("1 hour 1 minute 1 second");
    expect(ag.speakDuration(3661, true)).toBe("1h 1m 1s");
    expect(ag.speakPrice("$1.99")).toBe("1 dollar and 99 cents");
    expect(ag.speakTimeRange("9:00 AM - 5:00 PM")).toBe("9:00 AM to 5:00 PM");

    const id0 = ag.say("Home", false, true);
    const idDup = ag.say("Home", false, true);
    expect(id0).toBe(0);
    expect(idDup).toBe(0);
    ag.silence(250);
    ag.flush();

    // TextToSpeech async lifecycle events + flush cancellation.
    const events: TextToSpeechEvent[] = [];
    tts.setEventHandler((ev) => events.push(ev));

    const ttsId0 = tts.say("Hello accessibility");
    expect(ttsId0).toBe(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(events).toEqual([
      { subtype: TextToSpeechEventType.Saying, utteranceId: 0 },
      { subtype: TextToSpeechEventType.Said, utteranceId: 0 },
    ]);

    events.length = 0;
    const ttsId1 = tts.say("Will be flushed");
    expect(ttsId1).toBe(1);
    tts.flush();
    expect(events).toEqual([{ subtype: TextToSpeechEventType.Flushed, utteranceId: 1 }]);

    events.length = 0;
    tts.setRate(25);
    tts.setVolume(80);
    setRuntimeTtsEnabled(false);
    expect(tts.isEnabled()).toBe(false);
    expect(events.map((e) => e.subtype)).toEqual([
      TextToSpeechEventType.Rate,
      TextToSpeechEventType.Volume,
      TextToSpeechEventType.Enabled,
    ]);

    const log = getSpeechLog();
    expect(log.some((e) => e.source === "audioGuide" && e.text === "Home")).toBe(true);
    expect(log.some((e) => e.source === "textToSpeech" && e.text === "Hello accessibility")).toBe(
      true
    );
    clearSpeechLog();
    expect(getSpeechLog()).toEqual([]);
  });

  it("supports virtual FileSystem volumes, CRUD, search, stat, and storage events", async () => {
    installRuntimeShims({
      manifest: { title: "FS App", major_version: "1", minor_version: "2", build_version: "3" },
      files: { "pkg:/assets/config.json": '{"ok":true}' },
    });

    const fs = rokuGlobal().getRuntimeSingletonSync<FileSystem>(RuntimeInterfaces.FileSystem);
    expect(fs.apiVersion).toBe(0);
    expect(await fs.getVolumeList()).toEqual(["cachefs:", "common:", "pkg:", "tmp:"]);

    // Read-only pkg:/ enforcement & manifest presence.
    expect(await fs.exists("pkg:/manifest")).toBe(true);
    expect(await fs.createDirectory("pkg:/blocked")).toBe(false);
    expect(await fs.delete("pkg:/manifest")).toBe(false);

    const manifestStat = (await fs.stat("pkg:/manifest")) as Record<string, unknown>;
    expect(manifestStat.type).toBe("file");
    expect(manifestStat.permissions).toBe("r");
    expect(typeof manifestStat.size).toBe("number");
    expect(await fs.stat("tmp:/does-not-exist")).toEqual({});

    // Writable tmp:/ directory & file operations.
    expect(await fs.createDirectory("tmp:/work")).toBe(true);
    expect(await fs.createDirectory("tmp:/work")).toBe(true); // idempotent
    expect(await fs.createDirectory("tmp:/work/sub")).toBe(true);

    expect(await fs.copyFile("pkg:/manifest", "tmp:/work/top.txt")).toBe(true);
    expect(await fs.copyFile("pkg:/assets/config.json", "tmp:/work/sub/nested.txt")).toBe(true);
    expect(await fs.copyFile("pkg:/manifest", "pkg:/nope.txt")).toBe(false);

    expect(await fs.getDirectoryListing("tmp:/work")).toEqual(["sub", "top.txt"]);
    expect(await fs.find("tmp:/work", "\\.txt$")).toEqual(["top.txt"]);
    expect(await fs.findRecurse("tmp:/work", "\\.txt$")).toEqual([
      "sub/nested.txt",
      "top.txt",
    ]);
    expect(await fs.match("tmp:/work", "*.txt")).toEqual(["top.txt"]);

    expect(await fs.rename("tmp:/work/top.txt", "tmp:/work/renamed.txt")).toBe(true);
    expect(await fs.exists("tmp:/work/top.txt")).toBe(false);
    expect(await fs.exists("tmp:/work/renamed.txt")).toBe(true);
    expect(getRuntimeFileSystem()?.readFile("tmp:/work/renamed.txt")).toContain("title=FS App");

    const volInfo = (await fs.getVolumeInfo("tmp:/")) as Record<string, number>;
    expect(volInfo.blocksize).toBe(4096);
    expect(volInfo.blocks).toBeGreaterThan(0);

    // Recursive directory delete and delete on missing path return true (hardware parity).
    expect(await fs.delete("tmp:/work")).toBe(true);
    expect(await fs.exists("tmp:/work")).toBe(false);
    expect(await fs.delete("tmp:/never-existed")).toBe(true);

    // Storage device hot-plug events update getVolumeList().
    const storageEvents: StorageEvent[] = [];
    fs.setStorageDeviceChangeHandler((ev) => storageEvents.push(ev));
    expect(
      dispatchRuntimeStorageDeviceChange({ type: "storageDeviceAdded", value: "ext1:" })
    ).toBe(true);
    expect(await fs.getVolumeList()).toContain("ext1:");
    expect(
      dispatchRuntimeStorageDeviceChange({ type: "storageDeviceRemoved", value: "ext1:" })
    ).toBe(true);
    expect(await fs.getVolumeList()).not.toContain("ext1:");
    expect(storageEvents).toHaveLength(2);
  });

  it("implements ComponentLibraryFactory, async CEC status, and HdmiStatus shims", async () => {
    installRuntimeShims({
      componentLibraries: {
        RokuAnalytics: { components: ["AnalyticsTracker", "SessionLogger"] },
        BrokenLib: { failLoad: true },
      },
      hdmiStatus: { connected: true, hdcpVersion: "2.2", tvPowerStatus: "on" },
    });

    const roku = rokuGlobal();

    // ComponentLibraryFactory
    const clf = roku.getRuntimeSingletonSync<ComponentLibraryFactory>(
      RuntimeInterfaces.ComponentLibraryFactory
    );
    expect(() => clf.createLibrary("")).toThrow("Library name cannot be empty");
    expect(() => clf.createLibrary("UnknownLib")).toThrow(
      "Library 'UnknownLib' not found in DCL channels"
    );

    const lib = clf.createLibrary("RokuAnalytics");
    const statuses: LoadStatus[] = [];
    lib.setLoadStatusHandler((s) => statuses.push(s));
    lib.load();
    expect(() => lib.load()).toThrow();
    expect(statuses).toEqual([LoadStatus.LOADING]);
    await Promise.resolve();
    expect(statuses).toEqual([LoadStatus.LOADING, LoadStatus.READY]);
    expect(lib.components).toEqual(["AnalyticsTracker", "SessionLogger"]);

    const broken = clf.createLibrary("BrokenLib");
    const brokenStatuses: LoadStatus[] = [];
    broken.setLoadStatusHandler((s) => brokenStatuses.push(s));
    broken.load();
    await Promise.resolve();
    expect(brokenStatuses).toEqual([LoadStatus.LOADING, LoadStatus.FAILED]);

    // CEC (verified on Roku OS 16.0.4: initial delivery is async microtask, NOT sync).
    const cec = roku.getRuntimeSingletonSync<Cec>(RuntimeInterfaces.CEC);
    const cecEvents: CecInfo[] = [];
    cec.setCECStatusHandler((info) => cecEvents.push(info));
    expect(cecEvents).toEqual([]);
    await Promise.resolve();
    expect(cecEvents).toEqual([{ active: true, state: CecActiveSourceState.Active }]);

    dispatchRuntimeCecStatus({ active: false, state: CecActiveSourceState.Inactive });
    expect(cecEvents[1]).toEqual({ active: false, state: CecActiveSourceState.Inactive });

    // HdmiStatus
    const hdmi = roku.getRuntimeSingletonSync<HdmiStatusRaw>(RuntimeInterfaces.HdmiStatus);
    expect(hdmi.isConnected()).toBe(true);
    expect(hdmi.getHdcpVersion()).toBe("2.2");
    expect(hdmi.isHdcpActive("1.4")).toBe(true);
    expect(hdmi.isHdcpActive("2.2")).toBe(true);
    expect(hdmi.isHdcpActive("2.3")).toBe(false);
    expect(hdmi.getTVPowerStatus()).toBe("on");

    const hdmiEvents: HdmiStatusEventRaw[] = [];
    const allmEvents: HdmiAllmStatusEventRaw[] = [];
    hdmi.setStatusHandler((e) => hdmiEvents.push(e));
    hdmi.setAllmStatusHandler((e) => allmEvents.push(e));
    expect(hdmiEvents).toEqual([]);
    expect(allmEvents).toEqual([]);

    dispatchRuntimeHdmiStatus({ PortType: "Tx", PortNumber: 1, Plugged: false });
    expect(hdmi.isConnected()).toBe(false);
    expect(hdmi.isHdcpActive("1.4")).toBe(false);
    expect(hdmiEvents).toHaveLength(1);

    dispatchRuntimeHdmiAllmStatus({ PortType: "Tx", PortNumber: 1, Enabled: true });
    expect(allmEvents).toEqual([{ PortType: "Tx", PortNumber: 1, Enabled: true }]);
  });

  it("wires all DeviceInfo event handlers (sync initial resolution & memory level) and SignalBeacon log", () => {
    installRuntimeShims();
    const roku = rokuGlobal();
    const deviceInfo = roku.getRuntimeSingletonSync<RuntimeDeviceInfo>(
      RuntimeInterfaces.DeviceInfo
    );

    const resEvents: UIResolutionRaw[] = [];
    const memLevels: number[] = [];
    const ssExits: boolean[] = [];
    const linkEvents: boolean[] = [];
    const inetEvents: boolean[] = [];

    // Hardware parity: UIResolution & LowGeneralMemory fire synchronously on registration.
    deviceInfo.setUIResolutionChangeHandler((r) => resEvents.push(r));
    deviceInfo.setLowGeneralMemoryHandler((lvl) => memLevels.push(lvl));
    deviceInfo.setScreensaverExitedHandler((v) => ssExits.push(v));
    deviceInfo.setLinkStatusHandler((v) => linkEvents.push(v));
    deviceInfo.setInternetStatusHandler((v) => inetEvents.push(v));

    expect(resEvents).toEqual([{ name: 2, width: 1920, height: 1080 }]);
    expect(memLevels).toEqual([MEMORY_LEVEL.NORMAL]);
    expect(ssExits).toEqual([]);
    expect(linkEvents).toEqual([]);
    expect(inetEvents).toEqual([]);

    dispatchRuntimeScreensaverExited(true);
    dispatchRuntimeLinkStatus(false);
    dispatchRuntimeInternetStatus(false);
    dispatchRuntimeLowGeneralMemory(MEMORY_LEVEL.CRITICAL);

    expect(ssExits).toEqual([true]);
    expect(linkEvents).toEqual([false]);
    expect(inetEvents).toEqual([false]);
    expect(memLevels).toEqual([MEMORY_LEVEL.NORMAL, MEMORY_LEVEL.CRITICAL]);

    // SignalBeacon timestamped log.
    const beacon = roku.getRuntimeSingletonSync<SignalBeacon>(RuntimeInterfaces.SignalBeacon);
    beacon.signal("AppLaunchComplete");
    beacon.signal("AppDialogInitiate");
    const recorded = getRecordedBeacons();
    expect(recorded.map((r) => r.name)).toEqual(["AppLaunchComplete", "AppDialogInitiate"]);
    expect(recorded[0].timestamp).toBeGreaterThan(0);

    clearRecordedBeacons();
    expect(getRecordedBeacons()).toEqual([]);
  });

  it("exposes System Events triggers, Signal Beacons log, and Speech log inside Dev HUD Diagnostics", async () => {
    const app = mountWithContainer(
      () => (
        <group id="root">
          <label text="Phase 14 HUD" />
        </group>
      ),
      {
        hud: { defaultOpen: true, defaultTab: "diagnostics" },
      }
    );
    await app.awaitTransaction();

    const roku = rokuGlobal();
    const lifecycle = roku.getRuntimeSingletonSync<LifecycleAPI>(RuntimeInterfaces.LifecycleAPI);
    const deviceInfo = roku.getRuntimeSingletonSync<RuntimeDeviceInfo>(
      RuntimeInterfaces.DeviceInfo
    );
    const monitor = roku.getRuntimeSingletonSync<AppMemoryMonitorRaw>(
      RuntimeInterfaces.AppMemoryMonitor
    );
    const beacon = roku.getRuntimeSingletonSync<SignalBeacon>(RuntimeInterfaces.SignalBeacon);
    const ag = roku.AudioGuideHostFunc();

    const onSuspend = vi.fn();
    const onResume = vi.fn();
    const onLink = vi.fn();
    const onInet = vi.fn();
    const onScreensaverExit = vi.fn();
    const onMemWarn = vi.fn();

    lifecycle.setSuspendHandler(onSuspend);
    lifecycle.setResumeHandler(onResume);
    deviceInfo.setLinkStatusHandler(onLink);
    deviceInfo.setInternetStatusHandler(onInet);
    deviceInfo.setScreensaverExitedHandler(onScreensaverExit);
    monitor.setMemoryWarningHandler(onMemWarn);

    const hudEl = app.hud!.element;

    // Trigger lifecycle suspend/resume via HUD buttons.
    (hudEl.querySelector('[data-rsg-hud-lifecycle-suspend="home"]') as HTMLButtonElement).click();
    expect(onSuspend).toHaveBeenCalledWith({ lastSuspendOrResumeReason: "home" });
    lifecycle.completeSuspend();
    expect(
      (hudEl.querySelector("[data-rsg-hud-lifecycle-state]") as HTMLElement).dataset
        .rsgHudLifecycleState
    ).toBe("suspended");

    (hudEl.querySelector("[data-rsg-hud-lifecycle-resume]") as HTMLButtonElement).click();
    expect(onResume).toHaveBeenCalledTimes(1);
    lifecycle.completeResume();

    // Trigger DeviceInfo & Memory Warning controls.
    (hudEl.querySelector("[data-rsg-hud-event-link]") as HTMLButtonElement).click();
    (hudEl.querySelector("[data-rsg-hud-event-internet]") as HTMLButtonElement).click();
    (hudEl.querySelector("[data-rsg-hud-event-screensaver-exit]") as HTMLButtonElement).click();
    (hudEl.querySelector("[data-rsg-hud-event-memory-warning]") as HTMLButtonElement).click();

    expect(onLink).toHaveBeenCalledWith(false);
    expect(onInet).toHaveBeenCalledWith(false);
    expect(onScreensaverExit).toHaveBeenCalledWith(true);
    expect(onMemWarn).toHaveBeenCalledWith({ memoryUsagePercent: 90 });

    // Signal a beacon and emit AudioGuide speech -> live HUD logs update automatically.
    beacon.signal("AppLaunchComplete");
    ag.say("Welcome to Smart TV", false, false);

    const beaconItems = hudEl.querySelectorAll("[data-rsg-hud-beacon-item]");
    expect(beaconItems).toHaveLength(1);
    expect((beaconItems[0] as HTMLElement).dataset.rsgHudBeaconName).toBe("AppLaunchComplete");

    const speechItems = hudEl.querySelectorAll("[data-rsg-hud-speech-item]");
    expect(speechItems).toHaveLength(1);
    expect(speechItems[0].textContent).toContain("Welcome to Smart TV");
  });
});
