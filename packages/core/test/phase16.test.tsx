import "../src/runtime/autoInstall";

import { createSignal } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";

import { isKnownNodeTag, mountRsgApp } from "../src";
import { cleanupRsg, renderRsg } from "../src/testing";

describe("Phase 16 — Native Lists, Grids, Controls, Panels & Media UI Primitives", () => {
  afterEach(() => {
    cleanupRsg();
  });

  // ─── 1. LabelList, CheckList, RadioButtonList ──────────────────────────────

  it("renders <labelList> with Roku OS defaults, focus animation styles, wrap divider, and itemUnfocused->itemFocused ordering", async () => {
    const events: Array<{ event: string; value: number }> = [];
    const [jumpIdx, setJumpIdx] = createSignal<number | undefined>(undefined);

    const view = await renderRsg(() => (
      <labelList
        id="menu"
        gainFocus={true}
        numRows={3}
        vertFocusAnimationStyle="fixedFocusWrap"
        jumpToItem={jumpIdx()}
        onItemUnfocused={(idx: number) => events.push({ event: "unfocused", value: idx })}
        onItemFocused={(idx: number) => events.push({ event: "focused", value: idx })}
        onItemSelected={(idx: number) => events.push({ event: "selected", value: idx })}
        content={
          <contentNode>
            <contentNode title="Home" />
            <contentNode title="Movies" />
            <contentNode title="Shows" />
            <contentNode title="Settings" />
          </contentNode>
        }
      />
    ));

    const menuNode = view.host.findNodeById("menu")!;
    // Hardware-verified FHD default itemSize=[510, 72] * numRows=3 => 510 x 216
    expect(menuNode.layoutBounds).toEqual({ x: 0, y: 0, width: 510, height: 216 });
    expect(menuNode.element?.dataset.rsgFocusIndex).toBe("0");

    events.length = 0;
    expect(view.host.dispatchRemoteKey("down", true).handled).toBe(true);
    expect(events).toEqual([
      { event: "unfocused", value: 0 },
      { event: "focused", value: 1 },
    ]);

    // Jump to last item and wrap around to 0 in fixedFocusWrap.
    setJumpIdx(3);
    await view.waitForTransaction();
    expect(menuNode.element?.dataset.rsgFocusIndex).toBe("3");

    events.length = 0;
    expect(view.host.dispatchRemoteKey("down", true).handled).toBe(true);
    expect(events).toEqual([
      { event: "unfocused", value: 3 },
      { event: "focused", value: 0 },
    ]);

    // OK triggers itemSelected.
    events.length = 0;
    expect(view.host.dispatchRemoteKey("OK", true).handled).toBe(true);
    expect(events).toEqual([{ event: "selected", value: 0 }]);
  });

  it("handles <checkList> toggling with checkedState firing before itemSelected", async () => {
    const events: Array<{ event: string; value: unknown }> = [];

    const view = await renderRsg(() => (
      <checkList
        id="filters"
        gainFocus={true}
        checkedState={[true, false, false]}
        onCheckedState={(state: boolean[]) => events.push({ event: "checkedState", value: state })}
        onItemSelected={(idx: number) => events.push({ event: "itemSelected", value: idx })}
        content={
          <contentNode>
            <contentNode title="4K HDR" />
            <contentNode title="Dolby Atmos" />
            <contentNode title="Closed Captions" />
          </contentNode>
        }
      />
    ));

    view.host.dispatchRemoteKey("down", true);
    events.length = 0;

    expect(view.host.dispatchRemoteKey("OK", true).handled).toBe(true);
    expect(events).toEqual([
      { event: "checkedState", value: [true, true, false] },
      { event: "itemSelected", value: 1 },
    ]);

    // Toggle back off.
    events.length = 0;
    view.host.dispatchRemoteKey("OK", true);
    expect(events).toEqual([
      { event: "checkedState", value: [true, false, false] },
      { event: "itemSelected", value: 1 },
    ]);
  });

  it("handles <radioButtonList> single-choice selection with checkedItem firing before itemSelected only on change", async () => {
    const events: Array<{ event: string; value: number }> = [];

    const view = await renderRsg(() => (
      <radioButtonList
        id="quality"
        gainFocus={true}
        checkedItem={0}
        onCheckedItem={(idx: number) => events.push({ event: "checkedItem", value: idx })}
        onItemSelected={(idx: number) => events.push({ event: "itemSelected", value: idx })}
        content={
          <contentNode>
            <contentNode title="Auto" />
            <contentNode title="1080p" />
            <contentNode title="720p" />
          </contentNode>
        }
      />
    ));

    // Selecting already-checked item 0 only emits itemSelected.
    events.length = 0;
    view.host.dispatchRemoteKey("OK", true);
    expect(events).toEqual([{ event: "itemSelected", value: 0 }]);

    // Moving to item 2 and selecting emits checkedItem before itemSelected.
    view.host.dispatchRemoteKey("down", true);
    view.host.dispatchRemoteKey("down", true);
    events.length = 0;
    view.host.dispatchRemoteKey("OK", true);
    expect(events).toEqual([
      { event: "checkedItem", value: 2 },
      { event: "itemSelected", value: 2 },
    ]);
  });

  // ─── 2. MarkupList, MarkupGrid, PosterGrid ─────────────────────────────────

  it("supports <markupList>, <markupGrid>, and <posterGrid> 2D navigation and captions", async () => {
    const gridFocused: number[] = [];
    const posterSelected: number[] = [];

    const view = await renderRsg(() => (
      <group id="grids-root">
        <markupList
          id="mlist"
          itemSize={[420, 80]}
          numRows={2}
          content={
            <contentNode>
              <contentNode title="Card 1" description="Sub 1" />
              <contentNode title="Card 2" description="Sub 2" />
            </contentNode>
          }
        />

        <markupGrid
          id="mgrid"
          gainFocus={true}
          numColumns={3}
          numRows={2}
          itemSize={[200, 120]}
          itemSpacing={[16, 16]}
          onItemFocused={(idx: number) => gridFocused.push(idx)}
          content={
            <contentNode>
              <contentNode title="Tile 0" />
              <contentNode title="Tile 1" />
              <contentNode title="Tile 2" />
              <contentNode title="Tile 3" />
              <contentNode title="Tile 4" />
            </contentNode>
          }
        />

        <posterGrid
          id="pgrid"
          numColumns={2}
          numRows={2}
          basePosterSize={[240, 140]}
          itemSpacing={[20, 20]}
          caption1NumLines={1}
          caption2NumLines={1}
          onItemSelected={(idx: number) => posterSelected.push(idx)}
          content={
            <contentNode>
              <contentNode
                shortDescriptionLine1="Poster Alpha"
                shortDescriptionLine2="2026"
                hdPosterUrl="pkg:/images/a.png"
              />
              <contentNode
                shortDescriptionLine1="Poster Beta"
                shortDescriptionLine2="2025"
                hdPosterUrl="pkg:/images/b.png"
              />
            </contentNode>
          }
        />
      </group>
    ));

    // MarkupGrid 3 columns: Right -> 1, Down -> 4, Left -> 3.
    gridFocused.length = 0;
    expect(view.host.dispatchRemoteKey("right", true).handled).toBe(true);
    expect(view.host.dispatchRemoteKey("down", true).handled).toBe(true);
    expect(view.host.dispatchRemoteKey("left", true).handled).toBe(true);
    expect(gridFocused).toEqual([1, 4, 3]);

    // Focus PosterGrid and verify captions + OK selection.
    const pgrid = view.host.findNodeById("pgrid")!;
    expect(pgrid.element?.textContent).toContain("Poster Alpha");
    expect(pgrid.element?.textContent).toContain("2026");

    view.host.focusEngine.setFocus(pgrid, true);
    view.host.dispatchRemoteKey("right", true);
    view.host.dispatchRemoteKey("OK", true);
    expect(posterSelected).toEqual([1]);
  });

  // ─── 3. RowList & ZoomRowList ──────────────────────────────────────────────

  it("navigates 2D rows in <rowList> and <zoomRowList> with rowFocusAnimationStyle and counters", async () => {
    const rowItemFocusedLog: number[][] = [];
    const rowItemSelectedLog: number[][] = [];
    const zoomFocusedLog: number[][] = [];

    const view = await renderRsg(() => (
      <group id="rails-root">
        <rowList
          id="rails"
          gainFocus={true}
          itemSize={[1600, 260]}
          rowItemSize={[[320, 180]]}
          rowItemSpacing={[[24, 0]]}
          numRows={2}
          showRowLabel={[true]}
          showRowCounter={[true]}
          rowFocusAnimationStyle="fixedFocusWrap"
          vertFocusAnimationStyle="floatingFocus"
          onRowItemFocused={(pair: number[]) => rowItemFocusedLog.push(pair)}
          onRowItemSelected={(pair: number[]) => rowItemSelectedLog.push(pair)}
          content={
            <contentNode>
              <contentNode title="Trending">
                <contentNode title="T1" />
                <contentNode title="T2" />
                <contentNode title="T3" />
              </contentNode>
              <contentNode title="Featured">
                <contentNode title="F1" />
                <contentNode title="F2" />
              </contentNode>
            </contentNode>
          }
        />

        <zoomRowList
          id="zoomRails"
          rowWidth={1400}
          rowHeight={180}
          rowZoomHeight={240}
          wrap={true}
          onRowItemFocused={(pair: number[]) => zoomFocusedLog.push(pair)}
          content={
            <contentNode>
              <contentNode title="Row A">
                <contentNode title="A1" />
                <contentNode title="A2" />
              </contentNode>
              <contentNode title="Row B">
                <contentNode title="B1" />
                <contentNode title="B2" />
              </contentNode>
            </contentNode>
          }
        />
      </group>
    ));

    const railsEl = view.host.findNodeById("rails")!.element!;
    expect(railsEl.textContent).toContain("Trending");
    expect(railsEl.textContent).toContain("1 of 3");

    rowItemFocusedLog.length = 0;
    // Move right across row 0 and wrap in fixedFocusWrap: 0 -> 1 -> 2 -> 0
    view.host.dispatchRemoteKey("right", true);
    view.host.dispatchRemoteKey("right", true);
    view.host.dispatchRemoteKey("right", true);
    // Move down to row 1 -> [1, 0], then right -> [1, 1], then select.
    view.host.dispatchRemoteKey("down", true);
    view.host.dispatchRemoteKey("right", true);
    view.host.dispatchRemoteKey("OK", true);

    expect(rowItemFocusedLog).toEqual([
      [0, 1],
      [0, 2],
      [0, 0],
      [1, 0],
      [1, 1],
    ]);
    expect(rowItemSelectedLog).toEqual([[1, 1]]);

    // Switch focus to ZoomRowList and test wrap on vertical Down past end.
    const zoomNode = view.host.findNodeById("zoomRails")!;
    view.host.focusEngine.setFocus(zoomNode, true);
    zoomFocusedLog.length = 0;
    view.host.dispatchRemoteKey("down", true);
    view.host.dispatchRemoteKey("down", true);
    expect(zoomFocusedLog).toEqual([
      [1, 0],
      [0, 0],
    ]);
  });

  // ─── 4. TimeGrid ───────────────────────────────────────────────────────────

  it("renders <timeGrid> EPG schedule and routes channel, program, and channelInfo navigation", async () => {
    const programFocused: number[] = [];
    const programSelected: number[] = [];
    const channelInfoFocused: number[] = [];
    const channelInfoSelected: number[] = [];

    const view = await renderRsg(() => (
      <timeGrid
        id="epg"
        gainFocus={true}
        contentStartTime={1000}
        duration={7200}
        numRows={3}
        channelInfoWidth={260}
        channelInfoFocusable={true}
        onProgramFocused={(idx: number) => programFocused.push(idx)}
        onProgramSelected={(idx: number) => programSelected.push(idx)}
        onChannelInfoFocused={(idx: number) => channelInfoFocused.push(idx)}
        onChannelInfoSelected={(idx: number) => channelInfoSelected.push(idx)}
        content={
          <contentNode>
            <contentNode title="CH 1 News">
              <contentNode title="Morning Show" playStart={1000} playDuration={3600} />
              <contentNode title="Midday Report" playStart={4600} playDuration={3600} />
            </contentNode>
            <contentNode title="CH 2 Sports">
              <contentNode title="Live Match" playStart={1000} playDuration={7200} />
            </contentNode>
          </contentNode>
        }
      />
    ));

    const epgNode = view.host.findNodeById("epg")!;
    expect(epgNode.element?.textContent).toContain("CH 1 News");
    expect(epgNode.element?.textContent).toContain("Morning Show");

    programFocused.length = 0;
    // Right moves to program 1, OK selects program 1.
    view.host.dispatchRemoteKey("right", true);
    view.host.dispatchRemoteKey("OK", true);
    expect(programFocused).toEqual([1]);
    expect(programSelected).toEqual([1]);

    // Left twice: program 1 -> program 0 -> enters channelInfo column for channel 0.
    view.host.dispatchRemoteKey("left", true);
    view.host.dispatchRemoteKey("left", true);
    expect(channelInfoFocused).toEqual([0]);
    view.host.dispatchRemoteKey("OK", true);
    expect(channelInfoSelected).toEqual([0]);
  });

  // ─── 5. TargetGroup, TargetList, TargetSet ─────────────────────────────────

  it("positions items via <targetSet> and navigates <targetGroup> and <targetList>", async () => {
    const focusedLog: number[] = [];
    const selectedLog: number[] = [];

    const view = await renderRsg(() => (
      <group id="targets-root">
        <targetGroup
          id="tgroup"
          showTargetRects={true}
          targetSet={
            <targetSet
              focusIndex={1}
              targetRects={[
                { x: 20, y: 40, width: 180, height: 100 },
                { x: 220, y: 20, width: 240, height: 140 },
                { x: 480, y: 40, width: 180, height: 100 },
              ]}
            />
          }
          content={
            <contentNode>
              <contentNode title="Slot A" />
              <contentNode title="Slot B" />
              <contentNode title="Slot C" />
            </contentNode>
          }
        />

        <targetList
          id="tlist"
          gainFocus={true}
          advanceKey="right"
          reverseKey="left"
          wrap={true}
          targetSet={
            <targetSet
              focusIndex={0}
              targetRects={[
                { x: 0, y: 0, width: 200, height: 120 },
                { x: 220, y: 0, width: 200, height: 120 },
              ]}
            />
          }
          onItemFocused={(idx: number) => focusedLog.push(idx)}
          onItemSelected={(idx: number) => selectedLog.push(idx)}
          content={
            <contentNode>
              <contentNode title="Item 0" />
              <contentNode title="Item 1" />
              <contentNode title="Item 2" />
            </contentNode>
          }
        />
      </group>
    ));

    // targetSet is a metadata node (no visual DOM element of its own).
    const tgroup = view.host.findNodeById("tgroup")!;
    expect(tgroup.element?.textContent).toContain("Slot B");

    focusedLog.length = 0;
    view.host.dispatchRemoteKey("right", true);
    view.host.dispatchRemoteKey("right", true);
    view.host.dispatchRemoteKey("right", true); // wraps to 0
    view.host.dispatchRemoteKey("OK", true);

    expect(focusedLog).toEqual([1, 2, 0]);
    expect(selectedLog).toEqual([0]);
  });

  // ─── 6. Button, ButtonGroup, Overhang ──────────────────────────────────────

  it("renders <button>, <buttonGroup>, and <overhang> with hardware defaults and selection events", async () => {
    let singleSelected = 0;
    const groupFocused: number[] = [];
    const groupSelected: number[] = [];

    const view = await renderRsg(() => (
      <group id="controls-root">
        <overhang
          id="hdr"
          title="My Channel"
          showClock={true}
          clockText="10:30 am"
          showOptions={true}
          optionsAvailable={true}
          optionsText="Menu"
        />
        <button
          id="btn"
          text="Continue"
          showFocusFootprint={true}
          onButtonSelected={() => {
            singleSelected++;
          }}
        />
        <buttonGroup
          id="bgroup"
          gainFocus={true}
          buttons={["Play", "Episodes", "Settings"]}
          onButtonFocused={(idx: number) => groupFocused.push(idx)}
          onButtonSelected={(idx: number) => groupSelected.push(idx)}
        />
      </group>
    ));

    const hdr = view.host.findNodeById("hdr")!;
    // Hardware-verified FHD Overhang: 1920 x 172
    expect(hdr.layoutBounds).toEqual({ x: 0, y: 0, width: 1920, height: 172 });
    expect(hdr.element?.querySelector("[data-rsg-overhang-title]")?.textContent).toBe("My Channel");
    expect(hdr.element?.querySelector("[data-rsg-overhang-clock]")?.textContent).toBe("10:30 am");
    expect(hdr.element?.querySelector("[data-rsg-overhang-options]")?.textContent).toBe("* Menu");

    const btn = view.host.findNodeById("btn")!;
    // Hardware-verified FHD Button: minWidth=375, height=96
    expect(btn.layoutBounds?.height).toBe(96);
    expect(btn.layoutBounds?.width).toBeGreaterThanOrEqual(375);

    // Navigate ButtonGroup: 0 -> 1 -> 2, select 2.
    groupFocused.length = 0;
    expect(view.host.dispatchRemoteKey("down", true).handled).toBe(true);
    expect(view.host.dispatchRemoteKey("down", true).handled).toBe(true);
    expect(view.host.dispatchRemoteKey("OK", true).handled).toBe(true);
    expect(groupFocused).toEqual([1, 2]);
    expect(groupSelected).toEqual([2]);

    // Focus single Button and select.
    view.host.focusEngine.setFocus(btn, true);
    expect(view.host.dispatchRemoteKey("OK", true).handled).toBe(true);
    expect(singleSelected).toBe(1);
  });

  // ─── 7. PanelSet, Panel, ListPanel, managedListPanel ───────────────────────

  it("slides panels in <panelSet> with <panel>, <listPanel>, and <managedListPanel> presets and events", async () => {
    const numPanelsLog: number[] = [];
    const isGoingBackLog: boolean[] = [];
    const createNextPanelLog: number[] = [];
    const leftOrientationLog: boolean[] = [];
    const [showDetail, setShowDetail] = createSignal(false);

    const view = await renderRsg(() => (
      <panelSet
        id="pset"
        gainFocus={true}
        onNumPanels={(n: number) => numPanelsLog.push(n)}
        onIsGoingBack={(b: boolean) => isGoingBackLog.push(b)}
      >
        <managedListPanel
          id="navPanel"
          panelSize="narrow"
          leftLabel="Sections"
          rightLabel="All"
          createNextPanelOnItemFocus={true}
          onCreateNextPanelIndex={(idx: number) => createNextPanelLog.push(idx)}
          onLeftOrientation={(v: boolean) => leftOrientationLog.push(v)}
        >
          <labelList
            id="navList"
            content={
              <contentNode>
                <contentNode title="Overview" />
                <contentNode title="Details" />
              </contentNode>
            }
          />
          {showDetail() ? (
            <panel id="detailPanel" panelSize="wide" goBackCount={1}>
              <label id="detailLbl" text="Detail Content" />
            </panel>
          ) : null}
        </managedListPanel>
      </panelSet>
    ));

    const pset = view.host.findNodeById("pset")!;
    const navPanel = view.host.findNodeById("navPanel")!;
    const navList = view.host.findNodeById("navList")!;

    // Hardware-verified FHD PanelSet (1920x907) & narrow Panel (width=582)
    expect(pset.layoutBounds).toEqual({ x: 0, y: 0, width: 1920, height: 907 });
    expect(navPanel.layoutBounds?.width).toBe(582);
    expect(numPanelsLog[numPanelsLog.length - 1]).toBe(1);
    expect(leftOrientationLog).toContain(true);
    // Focus delegated from panelSet -> managedListPanel -> navList
    expect(view.host.getFocusedNode()).toBe(navList);

    // Moving down in navList triggers createNextPanelIndex(1)
    view.host.dispatchRemoteKey("down", true);
    expect(createNextPanelLog).toContain(1);

    // Press OK before nextPanel is mounted (managedListPanel holds pending forward transition)
    view.host.dispatchRemoteKey("OK", true);

    // Now mount detailPanel -> managedListPanel replays pending select and PanelSet slides forward!
    setShowDetail(true);
    await view.waitForTransaction();

    const detailPanel = view.host.findNodeById("detailPanel")!;
    expect(detailPanel.layoutBounds?.width).toBe(967); // Hardware-verified FHD wide width
    expect(pset.element?.dataset.rsgPanelCount).toBe("2");
    expect(pset.element?.dataset.rsgActivePanel).toBe("1");
    expect(view.host.getFocusedNode()).toBe(detailPanel);

    // Pressing Left / Back slides back to navPanel and emits isGoingBack=true.
    expect(view.host.dispatchRemoteKey("back", true).handled).toBe(true);
    expect(pset.element?.dataset.rsgActivePanel).toBe("0");
    expect(isGoingBackLog).toContain(true);
    expect(view.host.getFocusedNode()).toBe(navList);
  });

  // ─── 8. AnimatedImage ──────────────────────────────────────────────────────

  it("validates <animatedImage> case-sensitive mimeType and playback control states", async () => {
    const states: string[] = [];
    const errors: string[] = [];
    const [mime, setMime] = createSignal<string>("image/webp");
    const [control, setControl] = createSignal<string>("");

    const view = await renderRsg(() => (
      <animatedImage
        id="animImg"
        width={320}
        height={180}
        uri="pkg:/images/spinner.webp"
        mimeType={mime()}
        control={control()}
        failedBitmapUri="pkg:/images/failed.png"
        onState={(s: string) => states.push(s)}
        onError={(e: string) => errors.push(e)}
      />
    ));

    expect(states).toContain("first");

    setControl("loop");
    await view.waitForTransaction();
    expect(states[states.length - 1]).toBe("decode");

    setControl("pause");
    await view.waitForTransaction();
    expect(states[states.length - 1]).toBe("stop");

    // Case-sensitive mimeType check: "IMAGE/WEBP" must fail with error.
    setMime("IMAGE/WEBP");
    await view.waitForTransaction();
    expect(states[states.length - 1]).toBe("error");
    expect(errors[errors.length - 1]).toContain("Unsupported mimeType");
    const fallbackImg = view.host
      .findNodeById("animImg")!
      .element?.querySelector('[data-rsg-animated-image-fallback="failed"]');
    expect(fallbackImg).not.toBeNull();
  });

  // ─── 9. SoundEffect, ProgressBar, TrickPlayBar, BifDisplay ─────────────────

  it("enforces <soundEffect> 4-sound polyphony limit, empty-URI guard, and repeat playback", async () => {
    const s1States: string[] = [];
    const s1Loads: string[] = [];
    const s5States: string[] = [];
    const emptyStates: string[] = [];

    const [c1, setC1] = createSignal<string>("none");
    const [c2, setC2] = createSignal<string>("none");
    const [c3, setC3] = createSignal<string>("none");
    const [c4, setC4] = createSignal<string>("none");
    const [c5, setC5] = createSignal<string>("none");
    const [cEmpty, setCEmpty] = createSignal<string>("none");

    const view = await renderRsg(() => (
      <group id="sfx-root">
        <soundEffect
          id="s1"
          uri="pkg:/sounds/1.wav"
          control={c1()}
          onState={(s: string) => s1States.push(s)}
          onLoadStatus={(ls: string) => s1Loads.push(ls)}
        />
        <soundEffect id="s2" uri="pkg:/sounds/2.wav" control={c2()} />
        <soundEffect id="s3" uri="pkg:/sounds/3.wav" control={c3()} />
        <soundEffect id="s4" uri="pkg:/sounds/4.wav" control={c4()} />
        <soundEffect
          id="s5"
          uri="pkg:/sounds/5.wav"
          control={c5()}
          onState={(s: string) => s5States.push(s)}
        />
        <soundEffect
          id="sEmpty"
          uri=""
          control={cEmpty()}
          onState={(s: string) => emptyStates.push(s)}
        />
      </group>
    ));

    expect(s1Loads).toEqual(["loading", "ready"]);

    // Playing with empty URI leaves state untouched (hardware-verified).
    setCEmpty("play");
    await view.waitForTransaction();
    expect(emptyStates).toEqual([]);

    // Start 4 simultaneous sounds -> all succeed.
    setC1("play");
    setC2("play");
    setC3("play");
    setC4("play");
    await view.waitForTransaction();
    expect(s1States).toEqual(["playing"]);

    // 5th simultaneous sound -> toomanysounds.
    setC5("play");
    await view.waitForTransaction();
    expect(s5States).toEqual(["toomanysounds"]);

    // Stop s1 -> frees a slot -> s5 can now play.
    setC1("stop");
    await view.waitForTransaction();
    expect(s1States).toEqual(["playing", "stopped"]);

    setC5("none");
    await view.waitForTransaction();
    setC5("play");
    await view.waitForTransaction();
    expect(s5States).toEqual(["toomanysounds", "playing"]);

    expect(view.host.getDiagnostics()).toEqual([]);
  });

  it("renders <progressBar>, <trickPlayBar>, and <bifDisplay> with nearestFrame dispatch", async () => {
    const bifFrames: string[] = [];
    const [bifSec, setBifSec] = createSignal<number | undefined>(undefined);

    const view = await renderRsg(() => (
      <group id="media-ui-root">
        <progressBar
          id="pbar"
          width={500}
          height={16}
          percentage={62.5}
          filledBarBlendColor="0x22c55eff"
        />
        <trickPlayBar
          id="tbar"
          width={800}
          height={72}
          filledBarBlendColor="0xf97316ff"
        />
        <bifDisplay
          id="bif"
          width={320}
          height={180}
          getNearestFrame={bifSec()}
          onNearestFrame={(uri: string) => bifFrames.push(uri)}
        />
        <video
          id="vid"
          width={640}
          height={360}
          trickPlayBar={<trickPlayBar filledBarBlendColor="0xe11d48ff" />}
        />
      </group>
    ));

    const pbarEl = view.host.findNodeById("pbar")!.element!;
    const fillEl = pbarEl.querySelector("[data-rsg-progress-fill]") as HTMLElement;
    expect(fillEl.style.width).toBe("62.5%");

    const tbarEl = view.host.findNodeById("tbar")!.element!;
    expect(tbarEl.querySelector("[data-rsg-trickplay-track]")).not.toBeNull();

    setBifSec(45);
    await view.waitForTransaction();
    expect(bifFrames).toEqual(["memory://BIF_45"]);
    expect(view.host.findNodeById("bif")!.element?.textContent).toContain("BIF 0:45");

    // Verify <video trickPlayBar={...}> tints the placeholder progress fill.
    const vidEl = view.host.findNodeById("vid")!.element!;
    const vidFill = vidEl.querySelector("[data-rsg-video-progress]") as HTMLElement;
    expect(vidFill.style.backgroundColor).toBeTruthy();
  });

  // ─── 10. Focus styles, tuple TargetRects, child Buttons, goBackCount, imperative SoundEffect ─

  it("differentiates floatingFocus vs fixedFocus scrolling, tuple targetRects, child buttons, goBackCount=2, and repeated imperative soundEffect play", async () => {
    const floatFocusEvents: number[] = [];
    const childBtnSelected: number[] = [];
    const sfxStates: string[] = [];

    const view = await renderRsg(() => (
      <group id="extra-root">
        <labelList
          id="floatList"
          gainFocus={true}
          numRows={2}
          vertFocusAnimationStyle="floatingFocus"
          onItemFocused={(idx: number) => floatFocusEvents.push(idx)}
          content={
            <contentNode>
              <contentNode title="One" />
              <contentNode title="Two" />
              <contentNode title="Three" />
            </contentNode>
          }
        />

        <targetGroup
          id="tupleTarget"
          targetSet={
            <targetSet
              focusIndex={0}
              targetRects={[
                [0, 0, 200, 100],
                [220, 0, 200, 100],
              ]}
            />
          }
          content={
            <contentNode>
              <contentNode title="Tuple 1" />
              <contentNode title="Tuple 2" />
            </contentNode>
          }
        />

        <buttonGroup id="horizGroup" layoutDirection="horiz">
          <button id="cb0" text="Left" onButtonSelected={() => childBtnSelected.push(0)} />
          <button id="cb1" text="Right" onButtonSelected={() => childBtnSelected.push(1)} />
        </buttonGroup>

        <panelSet id="multiPanelSet">
          <panel id="p0" panelSize="narrow" />
          <panel id="p1" panelSize="medium" />
          <panel id="p2" panelSize="wide" goBackCount={2} />
        </panelSet>

        <soundEffect
          id="impSfx"
          uri="pkg:/sounds/click.wav"
          onState={(s: string) => sfxStates.push(s)}
        />
      </group>
    ));

    // floatingFocus does NOT wrap past the last item
    floatFocusEvents.length = 0;
    expect(view.host.dispatchRemoteKey("down", true).handled).toBe(true);
    expect(view.host.dispatchRemoteKey("down", true).handled).toBe(true);
    expect(view.host.dispatchRemoteKey("down", true).handled).toBe(false);
    expect(floatFocusEvents).toEqual([1, 2]);

    // Tuple Rect2D[] targetRects render items properly
    const tupleTarget = view.host.findNodeById("tupleTarget")!;
    expect(tupleTarget.layoutBounds).toEqual({ x: 0, y: 0, width: 420, height: 100 });
    expect(tupleTarget.element?.textContent).toContain("Tuple 1");
    expect(tupleTarget.element?.textContent).toContain("Tuple 2");

    // Horizontal ButtonGroup with child <button> nodes
    const horizGroup = view.host.findNodeById("horizGroup")!;
    view.host.focusEngine.setFocus(horizGroup, true);
    expect(view.host.dispatchRemoteKey("right", true).handled).toBe(true);
    expect(view.host.dispatchRemoteKey("OK", true).handled).toBe(true);
    expect(childBtnSelected).toEqual([1]);

    // PanelSet with 3 panels + goBackCount=2 on panel 2 jumps back directly to panel 0
    const multiPanelSet = view.host.findNodeById("multiPanelSet")!;
    view.host.focusEngine.setFocus(multiPanelSet, true);
    expect(view.host.dispatchRemoteKey("right", true).handled).toBe(true);
    expect(multiPanelSet.element?.dataset.rsgActivePanel).toBe("1");
    expect(view.host.dispatchRemoteKey("right", true).handled).toBe(true);
    expect(multiPanelSet.element?.dataset.rsgActivePanel).toBe("2");
    expect(view.host.dispatchRemoteKey("back", true).handled).toBe(true);
    expect(multiPanelSet.element?.dataset.rsgActivePanel).toBe("0");

    // Repeated imperative setNodePropString("control", "play") re-triggers playback
    const sfxNode = view.host.findNodeById("impSfx")!;
    const { stringInterner } = await import("@roku-sdk/common");
    const controlRef = stringInterner.internString("control");
    view.host.treeManipulationApi.setNodePropString(view.host.anchorNodeRef, sfxNode.ref, controlRef, "play");
    view.host.commitTransaction();
    view.host.treeManipulationApi.setNodePropString(view.host.anchorNodeRef, sfxNode.ref, controlRef, "play");
    view.host.commitTransaction();
    expect(sfxStates).toEqual(["playing", "playing"]);
  });

  // ─── 11. All 24 tags recognized with zero unknown-node warnings ────────────

  it("registers all 24 Phase 16 SceneGraph tags without emitting unknown-node diagnostics", async () => {
    const phase16Tags = [
      "rowList",
      "zoomRowList",
      "markupList",
      "markupGrid",
      "posterGrid",
      "labelList",
      "checkList",
      "radioButtonList",
      "timeGrid",
      "targetGroup",
      "targetList",
      "targetSet",
      "button",
      "buttonGroup",
      "overhang",
      "panelSet",
      "panel",
      "listPanel",
      "managedListPanel",
      "animatedImage",
      "soundEffect",
      "bifDisplay",
      "trickPlayBar",
      "progressBar",
    ];
    for (const tag of phase16Tags) {
      expect(isKnownNodeTag(tag)).toBe(true);
    }

    const container = document.createElement("div");
    const mounted = mountRsgApp(
      () => (
        <group id="all-24">
          <overhang />
          <rowList />
          <zoomRowList />
          <markupList />
          <markupGrid />
          <posterGrid />
          <labelList />
          <checkList />
          <radioButtonList />
          <timeGrid />
          <targetGroup targetSet={<targetSet />} />
          <targetList />
          <button text="OK" />
          <buttonGroup buttons={["A"]} />
          <panelSet>
            <panel />
            <listPanel />
            <managedListPanel />
          </panelSet>
          <animatedImage />
          <soundEffect />
          <bifDisplay />
          <trickPlayBar />
          <progressBar />
        </group>
      ),
      { container }
    );
    await mounted.awaitTransaction();
    expect(mounted.host.getDiagnostics()).toEqual([]);
    mounted.dispose();
  });
});
