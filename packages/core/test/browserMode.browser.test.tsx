import {
  RemoteKey,
  RuntimeInterfaces,
  type FontMeasureApi,
} from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { createTextMeasurer, type BoundingRect } from "@rsg-web/core";
import {
  advanceTime,
  cleanupRsg,
  installFakeClock,
  pressRemoteKey,
  renderRsg,
  seedRegistry,
  waitFor,
} from "@rsg-web/core/testing";
import { afterEach, describe, expect, it } from "vitest";

function createCleanRoomPngDataUrl(width: number, height: number, fill = "#38bdf8"): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Expected real Canvas 2D context in Chromium browser mode.");
  }
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, width, height);
  return canvas.toDataURL("image/png");
}

describe("Phase 19 — Vitest Browser Mode (Real Chromium Fidelity)", () => {
  afterEach(() => {
    cleanupRsg();
  });

  it("measures real Canvas 2D font metrics and <label> wrapping/ellipsization", async () => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    expect(ctx).not.toBeNull();

    const measurer = createTextMeasurer(
      { fontFamily: "sans-serif", fontSize: 32, fontWeight: "400" },
      document
    );
    const wide = measurer.measureWidth("WWWWWW");
    const narrow = measurer.measureWidth("iiiiii");
    expect(wide).toBeGreaterThan(narrow * 2);
    expect(measurer.lineHeight).toBeGreaterThanOrEqual(32);

    let ellipsized = false;
    let wrappedCount = 0;

    const view = await renderRsg(() => (
      <group id="font-scene">
        <label
          id="ellipsis-label"
          width={140}
          height={44}
          text="A very long streaming episode title that will ellipsize in Chromium"
          onIsTextEllipsized={(flag: boolean) => {
            ellipsized = flag;
          }}
        >
          <font id="title-font" uri="font:SystemFontFile" size={32} />
        </label>
        <label
          id="wrapped-label"
          width={220}
          wrap={true}
          text="Multi line synopsis paragraph that wraps across multiple lines in real Chromium"
          onWrappedLines={(lines: number) => {
            wrappedCount = lines;
          }}
        />
      </group>
    ));

    const fontNode = view.host.findNodeById("title-font")!;
    const roku = (
      globalThis as unknown as {
        roku: { getRuntimeSingletonSync: <T>(k: string) => T };
      }
    ).roku;
    const fontMeasure = roku.getRuntimeSingletonSync<FontMeasureApi>(
      RuntimeInterfaces.FontMeasureApi
    );

    const wHello = fontMeasure.getOneLineWidth(fontNode.ref, "Hello World", 2000);
    const wShort = fontMeasure.getOneLineWidth(fontNode.ref, "Hi", 2000);
    expect(wHello).toBeGreaterThan(wShort);
    expect(fontMeasure.getAscent(fontNode.ref)).toBeGreaterThan(0);
    expect(fontMeasure.getDescent(fontNode.ref)).toBeGreaterThan(0);

    await waitFor(() => {
      expect(ellipsized).toBe(true);
      expect(wrappedCount).toBeGreaterThan(1);
    });
  });

  it("reports real Chromium getBoundingClientRect() and <bounding-tracker> stage geometry", async () => {
    const reports: BoundingRect[] = [];
    const [boxWidth, setBoxWidth] = createSignal(240);

    const view = await renderRsg(() => (
      <group id="geo-root">
        <bounding-tracker
          id="tracker"
          translation={[120, 80]}
          onBoundsChange={(rect: BoundingRect) => reports.push(rect)}
        >
          <layoutGroup
            id="row"
            layoutDirection="horiz"
            itemSpacings={[20]}
            addItemSpacingAfterChild={false}
          >
            <rectangle id="rect-a" width={boxWidth()} height={90} color="0x38BDF8FF" />
            <rectangle id="rect-b" width={160} height={110} color="0xF472B6FF" />
          </layoutGroup>
        </bounding-tracker>
      </group>
    ));

    const stageRect = view.stage.stage.getBoundingClientRect();
    expect(stageRect.width).toBeGreaterThan(0);
    expect(stageRect.height).toBeGreaterThan(0);

    const rectA = view.findById("rect-a").getBoundingClientRect();
    const rectB = view.findById("rect-b").getBoundingClientRect();
    expect(Math.round(rectA.width)).toBe(240);
    expect(Math.round(rectA.height)).toBe(90);
    expect(Math.round(rectB.width)).toBe(160);
    expect(Math.round(rectB.height)).toBe(110);

    // Total horizontal layout width = 240 + 20 + 160 = 420; height = max(90, 110) = 110.
    const latest = reports[reports.length - 1];
    expect(Math.round(latest.x)).toBe(120);
    expect(Math.round(latest.y)).toBe(80);
    expect(Math.round(latest.width)).toBe(420);
    expect(Math.round(latest.height)).toBe(110);

    // Resize first rectangle and confirm updated real DOM + BoundingTracker geometry.
    setBoxWidth(300);
    await view.waitForTransaction();

    const resized = reports[reports.length - 1];
    expect(Math.round(resized.width)).toBe(480);
    expect(Math.round(view.findById("rect-a").getBoundingClientRect().width)).toBe(300);
  });

  it("decodes real <poster> bitmaps in Chromium and dispatches bitmapWidth, bitmapHeight, and loadStatus", async () => {
    const validPng = createCleanRoomPngDataUrl(64, 32);
    const statuses: string[] = [];
    let bitmapWidth = 0;
    let bitmapHeight = 0;
    const failedStatuses: string[] = [];

    const view = await renderRsg(() => (
      <group id="poster-scene">
        <poster
          id="hero-poster"
          uri={validPng}
          width={320}
          height={160}
          loadDisplayMode="scaleToFit"
          onLoadStatus={(s: string) => statuses.push(s)}
          onBitmapWidth={(w: number) => {
            bitmapWidth = w;
          }}
          onBitmapHeight={(h: number) => {
            bitmapHeight = h;
          }}
        />
        <poster
          id="broken-poster"
          uri="data:image/png;base64,not-valid-png-bytes"
          width={100}
          height={100}
          onLoadStatus={(s: string) => failedStatuses.push(s)}
        />
      </group>
    ));

    await waitFor(
      () => {
        expect(statuses).toContain("ready");
        expect(bitmapWidth).toBe(64);
        expect(bitmapHeight).toBe(32);
      },
      { target: view, timeout: 2000 }
    );

    await waitFor(
      () => {
        expect(failedStatuses).toContain("failed");
      },
      { target: view, timeout: 2000 }
    );

    const img = view.findById("hero-poster").querySelector<HTMLImageElement>("[data-rsg-poster-img]");
    expect(img).not.toBeNull();
    expect(img!.complete).toBe(true);
    expect(img!.naturalWidth).toBe(64);
    expect(img!.naturalHeight).toBe(32);
  });

  it("runs @rsg-web/core/testing fake clock, focus navigation, and Registry isolation in real Chromium", async () => {
    seedRegistry({ session: { profile: "living-room" } });
    installFakeClock({ performanceNow: 0 });

    const [animControl, setAnimControl] = createSignal<"none" | "start">("none");
    const [selected, setSelected] = createSignal(false);

    const view = await renderRsg((ctx) => {
      ctx.setHandledKeys({ [RemoteKey.Select]: true });
      return (
        <group id="interactive-browser">
          <key-handler
            keys={[RemoteKey.Select]}
            onKeyEvent={(ev: { key: string; press: boolean }) => {
              if (ev.press && ev.key === RemoteKey.Select) {
                setSelected(true);
                setAnimControl("start");
              }
            }}
          >
            <rectangle id="animated-card" gainFocus={true} width={200} height={120} opacity={0} />
          </key-handler>
          <animation id="fade-in" duration={0.4} easeFunction="linear" control={animControl()}>
            <floatFieldInterpolator
              key={[0, 1]}
              keyValue={[0, 1]}
              fieldToInterp="animated-card.opacity"
            />
          </animation>
          <label id="selected-flag" text={selected() ? "Selected" : "Idle"} />
        </group>
      );
    });

    await pressRemoteKey(view, RemoteKey.Select);
    expect(view.findById("selected-flag").textContent).toBe("Selected");

    await advanceTime(200, { target: view, frameIntervalMs: 50 });
    expect(Number(view.findById("animated-card").style.opacity)).toBeCloseTo(0.5, 2);

    await advanceTime(200, { target: view, frameIntervalMs: 50 });
    expect(Number(view.findById("animated-card").style.opacity)).toBeCloseTo(1, 2);
  });
});
