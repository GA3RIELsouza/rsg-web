import {
  RuntimeInterfaces,
  type AudioGuide,
  type DeviceInfo,
  type LifecycleAPI,
  type AppMemoryMonitorRaw,
  type Registry,
  type SignalBeacon,
  type TextToSpeech,
} from "@roku-sdk/interfaces";
import { createSignal, Show } from "@roku-sdk/solid";
import { MEMORY_LEVEL } from "@rsg-web/core";
import {
  advanceAnimationFrames,
  advanceTime,
  cleanupRsg,
  clearRecordedBeacons,
  clearRegistry,
  clearSpeechLog,
  dispatchDeviceEvent,
  expectBeacon,
  getActiveFakeClock,
  getAudioGuideUtterances,
  getLifecycleState,
  getRecordedBeacons,
  installFakeClock,
  mockChannelStore,
  renderRsg,
  restoreFakeClock,
  seedRegistry,
  triggerLifecycleResume,
  triggerLifecycleSuspend,
  waitFor,
  waitForElementToBeRemoved,
} from "@rsg-web/core/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const rokuGlobal = () =>
  (
    globalThis as unknown as {
      roku: {
        getRuntimeSingletonSync: <T = unknown>(key: string) => T;
        AudioGuideHostFunc: () => AudioGuide;
        TextToSpeechHostFunc: () => TextToSpeech;
      };
    }
  ).roku;

describe("Phase 19 — Async, Fake-Clock, Isolation & Scenario Helpers in @rsg-web/core/testing", () => {
  afterEach(() => {
    cleanupRsg();
  });

  describe("waitFor & waitForElementToBeRemoved", () => {
    it("resolves immediately when ready and waits for async state / DOM mutations", async () => {
      const [status, setStatus] = createSignal("Loading...");
      const view = await renderRsg(() => <label id="status" text={status()} />);

      const immediate = await waitFor(() => view.findByText("Loading..."));
      expect(immediate.dataset.rsgId).toBe("status");

      setTimeout(() => {
        setStatus("Ready!");
      }, 25);

      const resolved = await waitFor(() => view.findByText("Ready!"), {
        target: view,
        timeout: 500,
        interval: 10,
      });
      expect(resolved.textContent).toBe("Ready!");
    });

    it("preserves the last assertion error and supports onTimeout customization", async () => {
      await expect(
        waitFor(
          () => {
            throw new Error("still waiting for data");
          },
          { timeout: 45, interval: 10 }
        )
      ).rejects.toThrow("still waiting for data");

      await expect(
        waitFor(
          () => {
            throw new Error("raw failure");
          },
          {
            timeout: 45,
            interval: 10,
            onTimeout: (err) => new Error(`Custom timeout: ${err.message}`),
          }
        )
      ).rejects.toThrow("Custom timeout: raw failure");
    });

    it("supports waitForElementToBeRemoved for unmounted elements, hidden RSG nodes, and getters", async () => {
      const [mountedSpinner, setMountedSpinner] = createSignal(true);
      const [bannerVisible, setBannerVisible] = createSignal(true);

      const view = await renderRsg(() => (
        <group id="root">
          <Show when={mountedSpinner()}>
            <label id="spinner" text="Loading stream..." />
          </Show>
          <label id="banner" visible={bannerVisible()} text="Transient Banner" />
        </group>
      ));

      // Static element removed via <Show when={false}>.
      const spinnerEl = view.findById("spinner");
      setTimeout(() => setMountedSpinner(false), 20);
      await waitForElementToBeRemoved(spinnerEl, { target: view, timeout: 500 });
      expect(view.queryById("spinner")).toBeNull();

      // Already-removed element rejects immediately.
      await expect(waitForElementToBeRemoved(spinnerEl)).rejects.toThrow(/already removed/i);
      await expect(waitForElementToBeRemoved(() => view.queryById("spinner"))).rejects.toThrow(
        /already removed/i
      );

      // RSG visible={false} counts as removed by default via throwing getter (`findByText`).
      setTimeout(() => setBannerVisible(false), 20);
      await waitForElementToBeRemoved(() => view.findByText("Transient Banner"), {
        target: view,
        timeout: 500,
      });
      expect(view.queryByText("Transient Banner")).toBeNull();

      // With treatHiddenAsRemoved: false, a hidden but still-connected element is NOT removed.
      setBannerVisible(true);
      await view.waitForTransaction();
      const bannerEl = view.findById("banner");
      setBannerVisible(false);
      await view.waitForTransaction();
      await expect(
        waitForElementToBeRemoved(bannerEl, {
          treatHiddenAsRemoved: false,
          timeout: 45,
          interval: 10,
        })
      ).rejects.toThrow(/still present/i);
    });
  });

  describe("Deterministic Fake Clock & Animation Frame Helpers", () => {
    it("drives SceneGraph <animation> interpolators and timers deterministically without real sleeps", async () => {
      const clock = installFakeClock({ now: 1_700_000_000_000, performanceNow: 100 });
      expect(getActiveFakeClock()).toBe(clock);
      expect(performance.now()).toBe(100);
      expect(Date.now()).toBe(1_700_000_000_000);

      const states: string[] = [];
      const [control, setControl] = createSignal<"none" | "start">("none");

      const view = await renderRsg(() => (
        <group id="scene">
          <rectangle id="box" width={100} height={100} opacity={0} translation={[0, 0]} />
          <animation
            id="fade-move"
            duration={0.5}
            easeFunction="linear"
            control={control()}
            onState={(state: string) => states.push(state)}
          >
            <floatFieldInterpolator key={[0, 1]} keyValue={[0, 1]} fieldToInterp="box.opacity" />
            <vector2dFieldInterpolator
              key={[0, 1]}
              keyValue={[
                [0, 0],
                [400, 200],
              ]}
              fieldToInterp="box.translation"
            />
          </animation>
        </group>
      ));

      const boxEl = view.findById("box");
      expect(boxEl.style.opacity).toBe("0");

      setControl("start");
      await view.waitForTransaction();
      expect(states).toEqual(["running"]);
      expect(clock.pendingAnimationFrameCount).toBe(1);

      // Halfway through 500ms animation.
      await advanceTime(250, { target: view, frameIntervalMs: 50 });
      expect(performance.now()).toBe(350);
      expect(Date.now()).toBe(1_700_000_000_250);
      expect(Number(boxEl.style.opacity)).toBeCloseTo(0.5, 2);
      expect(boxEl.style.transform).toContain("translate(200px, 100px)");
      expect(states).toEqual(["running"]);

      // Finish the remaining 250ms.
      await clock.advanceTime(250, {
        frameIntervalMs: 50,
        afterAdvance: () => view.waitForTransaction(),
      });
      expect(Number(boxEl.style.opacity)).toBeCloseTo(1, 2);
      expect(boxEl.style.transform).toContain("translate(400px, 200px)");
      expect(states).toEqual(["running", "stopped"]);
      expect(clock.pendingAnimationFrameCount).toBe(0);
    });

    it("interleaves setTimeout, setInterval, and requestAnimationFrame in chronological order", async () => {
      const clock = installFakeClock({ performanceNow: 0, frameIntervalMs: 16 });
      const log: string[] = [];

      const cancelledTimer = setTimeout(() => log.push("cancelled-timer"), 10);
      clearTimeout(cancelledTimer);

      const cancelledRaf = requestAnimationFrame(() => log.push("cancelled-raf"));
      cancelAnimationFrame(cancelledRaf);

      setTimeout(() => log.push(`t10@${performance.now()}`), 10);
      requestAnimationFrame((ts) => log.push(`raf1@${ts}`));
      const intervalId = setInterval(() => {
        log.push(`int20@${performance.now()}`);
      }, 20);

      await advanceAnimationFrames(2, { frameIntervalMs: 16 });
      clearInterval(intervalId);

      // t=10 timer, t=16 raf1, t=20 interval, t=32 frame2 (no raf queued).
      expect(log).toEqual(["t10@10", "raf1@16", "int20@20"]);
      expect(clock.performanceNow).toBe(32);

      // runAllTimersAndFrames finishes chained one-shot timers and throws on infinite intervals.
      const order: string[] = [];
      setTimeout(() => {
        order.push("first");
        requestAnimationFrame(() => order.push("raf-after-first"));
      }, 5);
      await clock.runAllTimersAndFrames();
      expect(order).toEqual(["first", "raf-after-first"]);

      const inf = setInterval(() => {}, 5);
      await expect(clock.runAllTimersAndFrames({ maxIterations: 5 })).rejects.toThrow(
        /exceeded maxIterations/
      );
      clearInterval(inf);
    });

    it("errors cleanly on advanceTime() without fake clock and auto-restores clock on cleanupRsg()", async () => {
      await expect(advanceTime(100)).rejects.toThrow(/installFakeClock/);

      // advanceAnimationFrames works cleanly without fake clock too.
      let fired = false;
      requestAnimationFrame(() => {
        fired = true;
      });
      await advanceAnimationFrames(1);
      expect(fired).toBe(true);

      const origRaf = globalThis.requestAnimationFrame;
      installFakeClock();
      expect(globalThis.requestAnimationFrame).not.toBe(origRaf);

      cleanupRsg();
      expect(getActiveFakeClock()).toBeNull();
      expect(globalThis.requestAnimationFrame).toBe(origRaf);
      restoreFakeClock(); // idempotent
    });
  });

  describe("Test Isolation & Scenario Helpers", () => {
    it("seeds Registry and automatically resets Registry + singletons on cleanupRsg()", async () => {
      seedRegistry({
        auth: { token: "tok-123", user: "alice" },
        prefs: { theme: "dark" },
      });

      const view = await renderRsg(() => {
        const reg = rokuGlobal().getRuntimeSingletonSync<Registry>(RuntimeInterfaces.Registry);
        const token = reg.get("auth").read("token") ?? "none";
        const theme = reg.get("prefs").read("theme") ?? "light";
        return <label id="creds" text={`${token}|${theme}`} />;
      });

      expect(view.findById("creds").textContent).toBe("tok-123|dark");

      // Updating and deleting via seedRegistry.
      seedRegistry({ auth: { token: null, user: "bob" } });
      const reg = rokuGlobal().getRuntimeSingletonSync<Registry>(RuntimeInterfaces.Registry);
      expect(reg.get("auth").read("token")).toBeNull();
      expect(reg.get("auth").read("user")).toBe("bob");

      // Record beacon + speech + mutate lifecycle before cleanup.
      rokuGlobal().getRuntimeSingletonSync<SignalBeacon>(RuntimeInterfaces.SignalBeacon).signal(
        "AppLaunchComplete"
      );
      rokuGlobal().AudioGuideHostFunc().say("Before cleanup", false, false);
      expect(getRecordedBeacons()).toHaveLength(1);
      expect(getAudioGuideUtterances()).toHaveLength(1);

      // cleanupRsg() resets Registry (localStorage + sections) and all runtime singletons.
      cleanupRsg();

      const freshReg = rokuGlobal().getRuntimeSingletonSync<Registry>(RuntimeInterfaces.Registry);
      expect(freshReg.getSectionList()).toEqual([]);
      expect(freshReg.get("auth").read("user")).toBeNull();
      expect(freshReg.get("prefs").read("theme")).toBeNull();
      expect(getRecordedBeacons()).toEqual([]);
      expect(getAudioGuideUtterances()).toEqual([]);
      expect(getLifecycleState()).toBe("active");

      // seedRegistry with { clear: true } and clearRegistry() work standalone.
      seedRegistry({ s1: { k: "1" } });
      seedRegistry({ s2: { k: "2" } }, { clear: true });
      const regAfterClear = rokuGlobal().getRuntimeSingletonSync<Registry>(
        RuntimeInterfaces.Registry
      );
      expect(regAfterClear.get("s1").read("k")).toBeNull();
      expect(regAfterClear.get("s2").read("k")).toBe("2");

      clearRegistry();
      expect(regAfterClear.get("s2").read("k")).toBeNull();
    });

    it("supports mockChannelStore both before renderRsg() and scoped to a mounted view", async () => {
      // Pre-render global mock fixtures applied automatically on mount.
      mockChannelStore({
        catalog: [
          {
            code: "pro_monthly",
            name: "Pro Monthly",
            qty: 1,
            productType: "MonthlySub",
            cost: "$12.99",
            freeTrialQuantity: 0,
            freeTrialType: "None",
            trialCost: 0,
            trialQuantity: 0,
            trialType: "None",
            status: "approved for sale",
            purchaseDate: "",
          },
        ],
      });

      const [catalogNames, setCatalogNames] = createSignal<string>("");
      const [userEmail, setUserEmail] = createSignal<string>("");
      const [command, setCommand] = createSignal<string>("getCatalog");

      const view = await renderRsg(() => (
        <group id="store-scene">
          <channelStoreExt
            id="store"
            command={command()}
            onCatalogObject={(items: Array<{ name: string }>) => {
              setCatalogNames(items.map((i) => i.name).join(","));
            }}
            onUserDataObject={(data: { email?: string }) => {
              setUserEmail(data.email ?? "cancelled");
            }}
          />
          <label id="catalog-out" text={catalogNames()} />
          <label id="user-out" text={userEmail()} />
        </group>
      ));

      await waitFor(() => {
        expect(view.findById("catalog-out").textContent).toBe("Pro Monthly");
      });

      // Scoped override on mounted view.
      mockChannelStore(view, { userData: { email: "tester@rsg.dev" } });
      setCommand("getUserData");
      await view.waitForTransaction();

      await waitFor(() => {
        expect(view.findById("user-out").textContent).toBe("tester@rsg.dev");
      });

      // cleanupRsg clears pending ChannelStore mocks for the next test.
      cleanupRsg();
      const [nextCatalogCount, setNextCatalogCount] = createSignal(-1);
      await renderRsg(() => (
        <channelStoreExt
          id="store-2"
          command="getCatalog"
          onCatalogObject={(items: unknown[]) => setNextCatalogCount(items.length)}
        />
      ));
      await waitFor(() => {
        expect(nextCatalogCount()).toBe(0);
      });
    });

    it("triggers LifecycleAPI suspend/resume and updates reactive UI", async () => {
      const [banner, setBanner] = createSignal("Active");
      const [lastResumeId, setLastResumeId] = createSignal("");

      const view = await renderRsg(() => {
        const lifecycle = rokuGlobal().getRuntimeSingletonSync<LifecycleAPI>(
          RuntimeInterfaces.LifecycleAPI
        );
        lifecycle.setSuspendHandler((params) => {
          setBanner(`Suspended:${params.lastSuspendOrResumeReason}`);
          lifecycle.completeSuspend();
        });
        lifecycle.setResumeHandler((params) => {
          setBanner(`Resumed:${params.lastSuspendOrResumeReason}`);
          setLastResumeId(params.launchParams?.contentId ?? "");
          lifecycle.completeResume();
        });
        return (
          <group id="lifecycle-scene">
            <label id="state" text={banner()} />
            <label id="content" text={lastResumeId()} />
          </group>
        );
      });

      expect(getLifecycleState()).toBe("active");

      const susp = await triggerLifecycleSuspend("screensaver");
      expect(susp).toEqual({ handled: true, state: "suspended" });
      expect(view.findById("state").textContent).toBe("Suspended:screensaver");

      const res = await triggerLifecycleResume("screensaver", { contentId: "ep-99" });
      expect(res).toEqual({ handled: true, state: "active" });
      expect(view.findById("state").textContent).toBe("Resumed:screensaver");
      expect(view.findById("content").textContent).toBe("ep-99");
    });

    it("dispatches network, memory, screensaver, and resolution events via dispatchDeviceEvent()", async () => {
      const [online, setOnline] = createSignal(true);
      const [link, setLink] = createSignal(true);
      const [memLevel, setMemLevel] = createSignal<number>(MEMORY_LEVEL.NORMAL);
      const [memPct, setMemPct] = createSignal(0);
      const [screensaverCount, setScreensaverCount] = createSignal(0);
      const [resLabel, setResLabel] = createSignal("1920x1080");

      const view = await renderRsg(() => {
        const deviceInfo = rokuGlobal().getRuntimeSingletonSync<DeviceInfo>(
          RuntimeInterfaces.DeviceInfo
        );
        const monitor = rokuGlobal().getRuntimeSingletonSync<AppMemoryMonitorRaw>(
          RuntimeInterfaces.AppMemoryMonitor
        );
        deviceInfo.setLinkStatusHandler((connected) => setLink(connected));
        deviceInfo.setInternetStatusHandler((connected) => setOnline(connected));
        deviceInfo.setLowGeneralMemoryHandler((lvl) => setMemLevel(lvl));
        deviceInfo.setScreensaverExitedHandler(() => setScreensaverCount((c) => c + 1));
        deviceInfo.setUIResolutionChangeHandler((r) => setResLabel(`${r.width}x${r.height}`));
        monitor.setMemoryWarningHandler((s) => setMemPct(s.memoryUsagePercent));

        return (
          <group id="device-scene">
            <label id="net" text={`${link()}|${online()}`} />
            <label id="mem" text={`${memLevel()}|${memPct()}`} />
            <label id="ss" text={String(screensaverCount())} />
            <label id="res" text={resLabel()} />
          </group>
        );
      });

      expect(await dispatchDeviceEvent({ type: "network", online: false })).toBe(true);
      expect(view.findById("net").textContent).toBe("false|false");

      expect(await dispatchDeviceEvent({ type: "linkStatus", connected: true })).toBe(true);
      expect(await dispatchDeviceEvent({ type: "internetStatus", connected: true })).toBe(true);
      expect(view.findById("net").textContent).toBe("true|true");

      expect(await dispatchDeviceEvent({ type: "lowGeneralMemory", level: "critical" })).toBe(true);
      expect(await dispatchDeviceEvent({ type: "memoryWarning", memoryUsagePercent: 88 })).toBe(
        true
      );
      expect(view.findById("mem").textContent).toBe(`${MEMORY_LEVEL.CRITICAL}|88`);

      expect(await dispatchDeviceEvent({ type: "screensaverExited" })).toBe(true);
      expect(view.findById("ss").textContent).toBe("1");

      expect(await dispatchDeviceEvent({ type: "resolution", width: 1280, height: 720 })).toBe(
        true
      );
      expect(view.findById("res").textContent).toBe("1280x720");
    });

    it("asserts SignalBeacon emissions via expectBeacon() and inspects AudioGuide utterances", () => {
      const beacon = rokuGlobal().getRuntimeSingletonSync<SignalBeacon>(
        RuntimeInterfaces.SignalBeacon
      );
      const ag = rokuGlobal().AudioGuideHostFunc();
      const tts = rokuGlobal().TextToSpeechHostFunc();

      expect(expectBeacon("AppLaunchComplete", { times: 0 })).toBeUndefined();
      expect(() => expectBeacon("AppLaunchComplete")).toThrow(
        /Expected beacon "AppLaunchComplete" to have been signaled/
      );

      beacon.signal("AppLaunchComplete");
      beacon.signal("AppDialogInitiate");
      beacon.signal("AppDialogComplete");
      beacon.signal("AppDialogInitiate");

      const launchRecord = expectBeacon("AppLaunchComplete");
      expect(launchRecord.name).toBe("AppLaunchComplete");
      expect(launchRecord.timestamp).toBeGreaterThan(0);

      expect(expectBeacon("AppDialogInitiate", { times: 2 }).name).toBe("AppDialogInitiate");
      expect(() => expectBeacon("AppDialogInitiate", { times: 1 })).toThrow(
        /Expected beacon "AppDialogInitiate" to be signaled 1 time\(s\), but received 2/
      );

      clearRecordedBeacons();
      expect(getRecordedBeacons()).toEqual([]);

      ag.say("Featured row", false, false);
      ag.silence(200);
      ag.say("Play button", true, false);
      ag.flush();
      tts.say("System TTS announcement");

      const utterances = getAudioGuideUtterances();
      expect(utterances.map((u) => u.text)).toEqual(["Featured row", "Play button"]);
      expect(utterances.every((u) => u.source === "audioGuide" && u.type === "say")).toBe(true);

      const withControl = getAudioGuideUtterances({ includeControlEvents: true });
      expect(withControl.map((u) => u.type)).toEqual(["say", "silence", "say", "flush"]);

      const withTts = getAudioGuideUtterances({ includeTextToSpeech: true });
      expect(withTts.map((u) => u.text)).toEqual([
        "Featured row",
        "Play button",
        "System TTS announcement",
      ]);

      clearSpeechLog();
      expect(getAudioGuideUtterances()).toEqual([]);
    });

    it("respects cleanupRsg() opt-out options", () => {
      const origNow = Date.now;
      installFakeClock({ now: 123456 });
      seedRegistry({ keep: { flag: "yes" } });
      const beaconSpy = vi.fn();
      rokuGlobal().getRuntimeSingletonSync<SignalBeacon>(RuntimeInterfaces.SignalBeacon).signal(
        "AppLaunchComplete"
      );

      cleanupRsg({ resetRegistry: false, resetSingletons: false, restoreClock: false });
      expect(getActiveFakeClock()).not.toBeNull();
      expect(Date.now()).toBe(123456);
      expect(
        rokuGlobal().getRuntimeSingletonSync<Registry>(RuntimeInterfaces.Registry).get("keep").read("flag")
      ).toBe("yes");
      expect(getRecordedBeacons()).toHaveLength(1);
      expect(beaconSpy).not.toHaveBeenCalled();

      // Now clean up fully.
      cleanupRsg();
      expect(Date.now).toBe(origNow);
    });
  });
});
