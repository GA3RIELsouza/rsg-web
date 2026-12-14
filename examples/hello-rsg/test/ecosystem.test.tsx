import {
  CustomKeyboard,
  Dialog,
  DynamicKeyGrid,
  Group,
  Label,
  Rectangle,
  StandardPinPadDialog,
  StandardProgressDialog,
} from "@roku-sdk/components";
import { PhonePadCustomKDF, WifiCustomKDF } from "@roku-sdk/components/kdfs";
import {
  defineFlexGrid,
  fixedFocusStrategy,
  floatingFocusYStrategy,
  type CellRenderProps,
} from "@roku-sdk/flex-grid";
import { RemoteKey, type RemoteKeyEvent } from "@roku-sdk/interfaces";
import { RootFocusBoundary } from "@roku-sdk/navigation";
import {
  DefaultChevrons,
  DefaultDotIndicator,
  defineSlideshow,
  FocusableSlide,
} from "@roku-sdk/slideshow";
import { createSignal } from "@roku-sdk/solid";
import { createKeyboardFocusBridge, mountRsgApp } from "@rsg-web/core";
import { afterEach, describe, expect, it, vi } from "vitest";

interface GridTile {
  id: string;
  title: string;
  color: string;
}

interface SlideItem {
  id: string;
  title: string;
  color: string;
}

const DemoGrid = defineFlexGrid<GridTile>();
const DemoSlideshow = defineSlideshow<SlideItem>();

function GridTileCell(props: CellRenderProps<GridTile>) {
  return (
    <Group id={`cell-${props.row}-${props.col}`}>
      <Rectangle
        width={props.width}
        height={props.height}
        color={props.focused() ? "0x6C47FFFF" : (props.item?.color ?? "0x1E293BFF")}
      />
      <Label
        translation={[12, 12]}
        width={Math.max(40, props.width - 24)}
        height={40}
        color="0xFFFFFFFF"
        text={props.item?.title ?? ""}
      />
    </Group>
  );
}

describe("Ecosystem verification: @roku-sdk/flex-grid & @roku-sdk/slideshow", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts @roku-sdk/flex-grid with clipping, pooling, keyboard focus navigation, and selection", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const gridFocusId = {};
    const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);
    let handledKeys: Record<string, boolean> | undefined;

    const focusChanges: Array<[number, number]> = [];
    const selections: Array<[number, number, string | undefined]> = [];

    const rows: GridTile[][] = [
      [
        { id: "r0c0", title: "Alpha 1", color: "0x1E293BFF" },
        { id: "r0c1", title: "Alpha 2", color: "0x1E293BFF" },
        { id: "r0c2", title: "Alpha 3", color: "0x1E293BFF" },
        { id: "r0c3", title: "Alpha 4", color: "0x1E293BFF" },
      ],
      [
        { id: "r1c0", title: "Beta 1", color: "0x334155FF" },
        { id: "r1c1", title: "Beta 2", color: "0x334155FF" },
        { id: "r1c2", title: "Beta 3", color: "0x334155FF" },
        { id: "r1c3", title: "Beta 4", color: "0x334155FF" },
      ],
    ];

    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => setKeyEvent(ev),
      getHandledKeys: () => handledKeys,
    });

    const mounted = mountRsgApp(
      () => (
        <RootFocusBoundary
          initialFocus={gridFocusId}
          navigation="vertical"
          keyEvent={keyEvent()}
          focusActive={true}
          setHandledKeys={(keys) => {
            handledKeys = keys;
          }}
        >
          <DemoGrid
            focusId={gridFocusId}
            translation={[80, 120]}
            numRows={2}
            numCols={4}
            cellSize={[320, 180]}
            cellSpacing={[24, 28]}
            enableClipping={true}
            width={1760}
            height={600}
            rows={rows}
            focus={{
              horizontal: { strategy: fixedFocusStrategy, options: { focusOffset: 0 } },
              vertical: { strategy: floatingFocusYStrategy, options: { focusOffset: 0 } },
            }}
            getCellComponent={() => GridTileCell}
            onFocusChanged={(row, col) => focusChanges.push([row, col])}
            onItemSelected={(row, col, item) => selections.push([row, col, item?.id])}
          />
        </RootFocusBoundary>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    // Custom tween metadata nodes should never clutter visual DOM.
    expect(container.querySelector('[data-rsg-node="gridTween"]')).toBeNull();
    expect(container.querySelector('[data-rsg-node="floatTween"]')).toBeNull();

    // Initial cells render with data.
    expect(container.textContent).toContain("Alpha 1");
    expect(container.textContent).toContain("Alpha 2");
    expect(container.textContent).toContain("Beta 1");

    // Clipping rect applied to clipped FlexGrid container.
    const clippedEl = Array.from(container.querySelectorAll<HTMLElement>("[data-rsg-node]")).find(
      (el) => el.style.clipPath.includes("inset(")
    );
    expect(clippedEl).toBeDefined();

    // Navigate Right -> (0, 1), Down -> (1, 1), Select -> Beta 2.
    bridge.dispatchKey(RemoteKey.Right, true);
    bridge.dispatchKey(RemoteKey.Right, false);
    await mounted.awaitTransaction();

    bridge.dispatchKey(RemoteKey.Down, true);
    bridge.dispatchKey(RemoteKey.Down, false);
    await mounted.awaitTransaction();

    bridge.dispatchKey(RemoteKey.Select, true);
    bridge.dispatchKey(RemoteKey.Select, false);
    await mounted.awaitTransaction();

    expect(focusChanges).toContainEqual([0, 1]);
    expect(focusChanges).toContainEqual([1, 1]);
    expect(selections).toEqual([[1, 1, "r1c1"]]);

    mounted.dispose();
  });

  it("mounts @roku-sdk/slideshow with chrome, keyboard navigation, tweened strip translation, and selection", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const slideshowFocusId = {};
    const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);
    let handledKeys: Record<string, boolean> | undefined;

    const slides: SlideItem[] = [
      { id: "s0", title: "Slide One", color: "0x1D4ED8FF" },
      { id: "s1", title: "Slide Two", color: "0x0F766EFF" },
      { id: "s2", title: "Slide Three", color: "0x7E22CEFF" },
    ];

    const onSlideChange = vi.fn();
    const onSelect = vi.fn();
    const onEdgeReached = vi.fn();

    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => setKeyEvent(ev),
      getHandledKeys: () => handledKeys,
    });

    const mounted = mountRsgApp(
      () => (
        <RootFocusBoundary
          initialFocus={slideshowFocusId}
          navigation="horizontal"
          keyEvent={keyEvent()}
          focusActive={true}
          setHandledKeys={(keys) => {
            handledKeys = keys;
          }}
        >
          <DemoSlideshow
            focusId={slideshowFocusId}
            slideCount={slides.length}
            items={slides}
            slideWidth={1200}
            slideHeight={500}
            margin={40}
            translation={[360, 200]}
            animation={{ durationSec: 0 }}
            chevrons={DefaultChevrons}
            dots={DefaultDotIndicator}
            onSlideChange={onSlideChange}
            onSelect={onSelect}
            onEdgeReached={onEdgeReached}
            renderSlide={({ slideFocusId, goTo, item, width, height, index }) => (
              <FocusableSlide slideFocusId={slideFocusId} onFocused={goTo}>
                <Rectangle
                  id={`slide-bg-${index}`}
                  width={width}
                  height={height}
                  color={item?.color ?? "0x1E293BFF"}
                />
                <Label
                  id={`slide-title-${index}`}
                  translation={[40, 40]}
                  width={width - 80}
                  height={60}
                  color="0xFFFFFFFF"
                  text={item?.title ?? ""}
                />
              </FocusableSlide>
            )}
          />
        </RootFocusBoundary>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    // SlideshowTween metadata node stays out of visual DOM.
    expect(container.querySelector('[data-rsg-node="slideshowTween"]')).toBeNull();
    expect(container.textContent).toContain("Slide One");
    expect(container.textContent).toContain("Slide Two");

    // Left at index 0 triggers onEdgeReached("first").
    bridge.dispatchKey(RemoteKey.Left, true);
    bridge.dispatchKey(RemoteKey.Left, false);
    await mounted.awaitTransaction();
    expect(onEdgeReached).toHaveBeenCalledWith("first");

    // Right moves to slide 1 -> strip translates by -(1200 + 40) = -1240px (durationSec: 0 snaps immediately).
    bridge.dispatchKey(RemoteKey.Right, true);
    bridge.dispatchKey(RemoteKey.Right, false);
    await mounted.awaitTransaction();
    expect(onSlideChange).toHaveBeenCalledWith(1, slides[1]);

    const stripEl = container.querySelector('[data-rsg-id^="slideshowStrip_"]') as HTMLElement;
    expect(stripEl).not.toBeNull();
    expect(stripEl.style.transform).toContain("translate(-1240px, 0px)");

    // OK selects current slide (index 1).
    bridge.dispatchKey(RemoteKey.Select, true);
    bridge.dispatchKey(RemoteKey.Select, false);
    await mounted.awaitTransaction();
    expect(onSelect).toHaveBeenCalledWith(1, slides[1]);

    mounted.dispose();
  });

  it("mounts @roku-sdk/components keyboards, KDF imports, StandardPinPadDialog, StandardProgressDialog, and legacy Dialog", async () => {
    expect(typeof PhonePadCustomKDF).toBe("string");
    expect(typeof WifiCustomKDF).toBe("string");

    const container = document.createElement("div");
    document.body.appendChild(container);
    const keyEvents: string[] = [];
    const pinValues: string[] = [];
    const [showPinDlg, setShowPinDlg] = createSignal(false);
    const [showProgressDlg, setShowProgressDlg] = createSignal(false);
    const [showLegacyDlg, setShowLegacyDlg] = createSignal(false);
    const [progressClose, setProgressClose] = createSignal(false);
    let legacySelected = -1;

    const mounted = mountRsgApp(
      () => (
        <Group>
          <DynamicKeyGrid
            id="ecoKeyGrid"
            gainFocus={true}
            keyDefinitionUri={PhonePadCustomKDF}
            mode="phone"
            horizWrap={true}
            onKeySelected={(k) => keyEvents.push(k)}
          />
          <CustomKeyboard
            id="ecoCustomKb"
            keyDefinitionUri={WifiCustomKDF}
            mode="ABC123Lower"
            initText="hi"
          />
          {showPinDlg() ? (
            <StandardPinPadDialog
              title="PIN"
              pin=""
              buttons={["OK"]}
              onPin={(p) => pinValues.push(p)}
              onWasClosed={() => setShowPinDlg(false)}
            />
          ) : null}
          {showProgressDlg() ? (
            <StandardProgressDialog
              title="Loading"
              message="Working..."
              close={progressClose()}
              onWasClosed={() => setShowProgressDlg(false)}
            />
          ) : null}
          {showLegacyDlg() ? (
            <Dialog
              title="Legacy"
              message="Confirm?"
              buttons={["Yes", "No"]}
              close={false}
              onButtonSelected={(idx) => {
                legacySelected = idx;
                setShowLegacyDlg(false);
              }}
            />
          ) : null}
        </Group>
      ),
      { container }
    );
    await mounted.awaitTransaction();

    // PhonePadCustomKDF loaded via @rsg-web/vite-plugin KDF transform -> 495x350 grid.
    expect(mounted.host.findNodeById("ecoKeyGrid")?.layoutBounds).toEqual({
      x: 0,
      y: 0,
      width: 495,
      height: 350,
    });
    mounted.host.dispatchRemoteKey("OK", true);
    mounted.host.dispatchRemoteKey("left", true);
    mounted.host.dispatchRemoteKey("OK", true);
    expect(keyEvents).toEqual(["1", "3"]);

    // StandardPinPadDialog via official @roku-sdk/components wrapper.
    setShowPinDlg(true);
    await mounted.awaitTransaction();
    expect(mounted.isModalOpen()).toBe(true);
    mounted.host.dispatchRemoteKey("OK", true);
    mounted.host.dispatchRemoteKey("back", true);
    await mounted.awaitTransaction();
    expect(pinValues).toEqual(["1"]);
    expect(mounted.isModalOpen()).toBe(false);

    // StandardProgressDialog ignores Back, closes on close=true.
    setShowProgressDlg(true);
    await mounted.awaitTransaction();
    mounted.host.dispatchRemoteKey("back", true);
    expect(mounted.isModalOpen()).toBe(true);
    setProgressClose(true);
    await mounted.awaitTransaction();
    expect(mounted.isModalOpen()).toBe(false);

    // Legacy Dialog selection.
    setShowLegacyDlg(true);
    await mounted.awaitTransaction();
    mounted.host.dispatchRemoteKey("down", true);
    mounted.host.dispatchRemoteKey("OK", true);
    await mounted.awaitTransaction();
    expect(legacySelected).toBe(1);
    expect(mounted.isModalOpen()).toBe(false);

    mounted.dispose();
  });
});
