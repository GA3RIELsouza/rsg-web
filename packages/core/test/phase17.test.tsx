import "../src/runtime/autoInstall";

import { DictationEvent } from "@roku-sdk/interfaces";
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  BUILTIN_FULL_KEYBOARD_KDF,
  createKeyboardFocusBridge,
  dispatchRuntimeVoiceInput,
  isKnownNodeTag,
  mountRsgApp,
  registerKeyboardDefinition,
  type KeyboardDefinition,
} from "../src";
import { cleanupRsg, renderRsg } from "../src/testing";

const PHONE_KDF_URI = "pkg:/keyboards/phone-test.keyboard.json";
const WIFI_KDF_URI = "pkg:/keyboards/wifi-test.keyboard.json";
const ADDRESS_KDF_URI = "pkg:/keyboards/address-test.keyboard.json";

const PHONE_KDF: KeyboardDefinition = {
  keyboardWidthFHD: 495,
  keyboardHeightFHD: 350,
  keyboardWidthHD: 324,
  keyboardHeightHD: 240,
  sections: [
    {
      grids: [
        {
          modes: "phone",
          rows: [
            { keys: [{ label: "1" }, { label: "2" }, { label: "3" }] },
            { keys: [{ label: "4" }, { label: "5" }, { label: "6" }] },
            { keys: [{ label: "7" }, { label: "8" }, { label: "9" }] },
            { keys: [{ strOut: "clear" }, { label: "0" }, { strOut: "backspace" }] },
          ],
        },
      ],
    },
  ],
};

const ADDRESS_KDF: KeyboardDefinition = {
  keyboardWidthFHD: 540,
  keyboardHeightFHD: 360,
  sections: [
    {
      grids: [
        {
          modes: "month",
          rows: [
            { keys: [{ label: "1" }, { label: "2" }, { label: "3" }] },
            { keys: [{ label: "4" }, { label: "5" }, { label: "6" }] },
          ],
        },
      ],
    },
  ],
};

describe("Phase 17 — Native Keyboards, PIN Pads & Complete Dialog Surface", () => {
  beforeEach(() => {
    registerKeyboardDefinition(PHONE_KDF_URI, PHONE_KDF);
    registerKeyboardDefinition(WIFI_KDF_URI, BUILTIN_FULL_KEYBOARD_KDF);
    registerKeyboardDefinition(ADDRESS_KDF_URI, ADDRESS_KDF);
  });

  afterEach(() => {
    cleanupRsg();
  });

  // ─── 1. DynamicKeyboard / KeyboardExt ──────────────────────────────────────

  it("renders <keyboardExt> with hardware-verified 1368x436 bounds, one-shot shift, mode switches, horizWrap, and Lit_* / Backspace", async () => {
    const textEvents: string[] = [];

    const view = await renderRsg(() => (
      <keyboardExt
        id="kbFull"
        gainFocus={true}
        maxTextLength={5}
        hintText="Type here"
        onText={(t: string) => textEvents.push(t)}
      />
    ));

    const kbNode = view.host.findNodeById("kbFull")!;
    // Hardware-verified on Roku OS 16.0.4 (FHD): 1368x436 (textEditBox 1368x79 + keyGrid 1368x336 at y=100).
    expect(kbNode.layoutBounds).toEqual({ x: 0, y: 0, width: 1368, height: 436 });
    expect(kbNode.element?.dataset.rsgFocusedKey).toBe("shift");

    // Initial key is `shift`: OK enables one-shot uppercase, Right -> `a`, OK -> "A".
    expect(view.host.dispatchRemoteKey("OK", true).handled).toBe(true);
    expect(view.host.dispatchRemoteKey("right", true).handled).toBe(true);
    expect(kbNode.element?.dataset.rsgFocusedKey).toBe("A");
    expect(view.host.dispatchRemoteKey("OK", true).handled).toBe(true);
    expect(textEvents).toEqual(["A"]);
    // One-shot shift resets after entering a character.
    expect(kbNode.element?.dataset.rsgFocusedKey).toBe("a");

    // horizWrap=true wraps Left from col 0 (`shift`) to col 11 (`capslock`).
    view.host.dispatchRemoteKey("left", true); // back to shift
    expect(kbNode.element?.dataset.rsgFocusedKey).toBe("shift");
    expect(view.host.dispatchRemoteKey("left", true).handled).toBe(true);
    expect(kbNode.element?.dataset.rsgFocusedKey).toBe("capslock");

    // Literal keys & maxTextLength=5 clamping + Backspace.
    view.host.dispatchRemoteKey("Lit_x", true);
    view.host.dispatchRemoteKey("Lit_y", true);
    view.host.dispatchRemoteKey("Lit_z", true);
    view.host.dispatchRemoteKey("Lit_1", true);
    view.host.dispatchRemoteKey("Lit_2", true); // clamped at 5 chars
    expect(textEvents).toEqual(["A", "Ax", "Axy", "Axyz", "Axyz1"]);

    view.host.dispatchRemoteKey("Backspace", true);
    expect(textEvents[textEvents.length - 1]).toBe("Axyz");

    // Switch to symbols mode via capslock -> down -> down (`symbols`) -> OK.
    view.host.dispatchRemoteKey("down", true); // abc123
    view.host.dispatchRemoteKey("down", true); // symbols
    expect(kbNode.element?.dataset.rsgFocusedKey).toBe("symbols");
    view.host.dispatchRemoteKey("OK", true);
    expect(kbNode.element?.dataset.rsgKeyboardMode).toBe("symbols");
  });

  // ─── 2. DynamicMiniKeyboard / MiniKeyboardExt ──────────────────────────────

  it("renders <miniKeyboardExt> with hardware-verified 576x730 bounds, non-wrapping 6x7 grid, and clear/space/backspace", async () => {
    const textEvents: string[] = [];

    const view = await renderRsg(() => (
      <miniKeyboardExt
        id="kbMini"
        gainFocus={true}
        maxTextLength={6}
        onText={(t: string) => textEvents.push(t)}
      />
    ));

    const node = view.host.findNodeById("kbMini")!;
    expect(node.layoutBounds).toEqual({ x: 0, y: 0, width: 576, height: 730 });
    expect(node.element?.dataset.rsgFocusedKey).toBe("a");

    // Matches Roku OS 16.0.4 probe: OK ("a"), Right -> OK ("ab"), Left -> Left (clamped at "a") -> OK ("aba").
    view.host.dispatchRemoteKey("OK", true);
    view.host.dispatchRemoteKey("right", true);
    view.host.dispatchRemoteKey("OK", true);
    view.host.dispatchRemoteKey("left", true);
    expect(view.host.dispatchRemoteKey("left", true).handled).toBe(false);
    view.host.dispatchRemoteKey("OK", true);
    view.host.dispatchRemoteKey("Lit_9", true);
    view.host.dispatchRemoteKey("Backspace", true);

    expect(textEvents).toEqual(["a", "ab", "aba", "aba9", "aba"]);

    // Navigate down 6 rows to bottom row (`clear`, `space`, `backspace`).
    for (let i = 0; i < 6; i++) {
      view.host.dispatchRemoteKey("down", true);
    }
    expect(node.element?.dataset.rsgFocusedKey).toBe("clear");
    view.host.dispatchRemoteKey("OK", true);
    expect(textEvents[textEvents.length - 1]).toBe("");
  });

  // ─── 3. DynamicPinPad / PinPadExt ──────────────────────────────────────────

  it("renders <pinPadExt> with 495x400 bounds, default 4-digit clamping, clear/backspace, and numeric filtering", async () => {
    const pinEvents: string[] = [];

    const view = await renderRsg(() => (
      <pinPadExt
        id="pin"
        gainFocus={true}
        secureMode={true}
        showUnderscores={true}
        onText={(t: string) => pinEvents.push(t)}
      />
    ));

    const node = view.host.findNodeById("pin")!;
    expect(node.layoutBounds).toEqual({ x: 0, y: 0, width: 495, height: 400 });
    expect(node.element?.dataset.rsgFocusedKey).toBe("1");

    // Enter 1, 2, 2, 2, and attempt a 5th digit (clamped at 4).
    view.host.dispatchRemoteKey("OK", true);
    view.host.dispatchRemoteKey("right", true);
    view.host.dispatchRemoteKey("OK", true);
    view.host.dispatchRemoteKey("OK", true);
    view.host.dispatchRemoteKey("OK", true);
    view.host.dispatchRemoteKey("OK", true);
    expect(pinEvents).toEqual(["1", "12", "122", "1222"]);

    // Backspace deletes last digit; non-numeric Lit_a is ignored; numeric Lit_9 is accepted.
    view.host.dispatchRemoteKey("Backspace", true);
    view.host.dispatchRemoteKey("Lit_a", true);
    view.host.dispatchRemoteKey("Lit_9", true);
    expect(pinEvents).toEqual(["1", "12", "122", "1222", "122", "1229"]);

    // Navigate to clear key ([3, 0]) and clear PIN.
    view.host.dispatchRemoteKey("left", true);
    view.host.dispatchRemoteKey("down", true);
    view.host.dispatchRemoteKey("down", true);
    view.host.dispatchRemoteKey("down", true);
    expect(node.element?.dataset.rsgFocusedKey).toBe("clear");
    view.host.dispatchRemoteKey("OK", true);
    expect(pinEvents[pinEvents.length - 1]).toBe("");
  });

  // ─── 4. DynamicKeyGrid / KeyGridExt with KDF Imports ───────────────────────

  it("loads KDF definitions in <keyGridExt> with horizWrap, disableKey, jumpToKey, and keyFocused/keySelected", async () => {
    const events: Array<{ event: string; value: string }> = [];
    const [disableKey, setDisableKey] = createSignal<string | undefined>(undefined);
    const [enableKey, setEnableKey] = createSignal<string | undefined>(undefined);
    const [jumpToKey, setJumpToKey] = createSignal<number[] | undefined>(undefined);

    const view = await renderRsg(() => (
      <keyGridExt
        id="kgPhone"
        gainFocus={true}
        keyDefinitionUri={PHONE_KDF_URI}
        mode="phone"
        horizWrap={true}
        vertWrap={false}
        disableKey={disableKey()}
        enableKey={enableKey()}
        jumpToKey={jumpToKey()}
        onKeyFocused={(k: string) => events.push({ event: "focused", value: k })}
        onKeySelected={(k: string) => events.push({ event: "selected", value: k })}
      />
    ));

    const node = view.host.findNodeById("kgPhone")!;
    // PhonePadCustomKDF FHD dimensions: 495x350.
    expect(node.layoutBounds).toEqual({ x: 0, y: 0, width: 495, height: 350 });
    expect(events).toEqual([{ event: "focused", value: "1" }]);

    // Matches Roku OS 16.0.4 probe: OK -> "1", Left wraps to "3", Up clamps at "3", Down x3 -> "backspace".
    view.host.dispatchRemoteKey("OK", true);
    view.host.dispatchRemoteKey("left", true);
    view.host.dispatchRemoteKey("OK", true);
    expect(view.host.dispatchRemoteKey("up", true).handled).toBe(false);
    view.host.dispatchRemoteKey("down", true); // 6
    view.host.dispatchRemoteKey("down", true); // 9
    view.host.dispatchRemoteKey("down", true); // backspace
    view.host.dispatchRemoteKey("OK", true);

    expect(events).toEqual([
      { event: "focused", value: "1" },
      { event: "selected", value: "1" },
      { event: "focused", value: "3" },
      { event: "selected", value: "3" },
      { event: "focused", value: "6" },
      { event: "focused", value: "9" },
      { event: "focused", value: "backspace" },
      { event: "selected", value: "backspace" },
    ]);

    // jumpToKey -> [0, 0] ("1"), disableKey -> "2" skips "2" on Right navigation!
    setJumpToKey([0, 0]);
    setDisableKey("2");
    await view.waitForTransaction();
    expect(node.element?.dataset.rsgFocusedKey).toBe("1");

    view.host.dispatchRemoteKey("right", true);
    expect(node.element?.dataset.rsgFocusedKey).toBe("3");

    // Re-enable "2" and navigate left to it.
    setEnableKey("2");
    await view.waitForTransaction();
    view.host.dispatchRemoteKey("left", true);
    expect(node.element?.dataset.rsgFocusedKey).toBe("2");
  });

  // ─── 5. CustomKeyboard (WifiCustomKDF + CustomAddressKDF) ──────────────────

  it("supports <customKeyboard> with initText, keySelectedValue, modifier key suppression, and CustomAddressKDF month formatting", async () => {
    const wifiTexts: string[] = [];
    const wifiSelected: Array<{ key: string }> = [];

    const view1 = await renderRsg(() => (
      <customKeyboard
        id="ckbWifi"
        gainFocus={true}
        keyDefinitionUri={WIFI_KDF_URI}
        mode="ABC123Lower"
        initText="ab"
        onText={(t: string) => wifiTexts.push(t)}
        onKeySelectedValue={(v: { key: string }) => wifiSelected.push(v)}
      />
    ));

    // Move to "a" (Right from shift) and select it; then test capslock modifier key is suppressed from text buffer.
    view1.host.dispatchRemoteKey("right", true);
    view1.host.dispatchRemoteKey("OK", true);
    expect(wifiSelected).toEqual([{ key: "a" }]);
    expect(wifiTexts[wifiTexts.length - 1]).toBe("aba");

    cleanupRsg();

    // Address KDF in "month" mode replaces text and zero-pads single-digit months ("1" -> "01").
    const addrEvents: Array<{ type: string; value: unknown }> = [];
    const view2 = await renderRsg(() => (
      <customKeyboard
        id="ckbAddr"
        gainFocus={true}
        keyDefinitionUri={ADDRESS_KDF_URI}
        mode="month"
        onText={(t: string) => addrEvents.push({ type: "text", value: t })}
        onKeySelectedValue={(v: { key: string }) => addrEvents.push({ type: "key", value: v })}
      />
    ));

    view2.host.dispatchRemoteKey("OK", true);
    expect(addrEvents).toEqual([
      { type: "text", value: "1" },
      { type: "text", value: "01" },
      { type: "key", value: { key: "1" } },
    ]);
  });

  // ─── 6. VoiceTextEditBox + Voice Input + Desktop Keyboard Bridge ───────────

  it("matches hardware-verified <voiceTextEditBox> event ordering, clearOnDownKey, voice dictation with regex filter, and desktop typing", async () => {
    const events: Array<{ field: string; value: unknown }> = [];

    const container = document.createElement("div");
    document.body.appendChild(container);
    const bridge = createKeyboardFocusBridge({});

    const mounted = mountRsgApp(
      () => (
        <voiceTextEditBox
          id="searchBox"
          gainFocus={true}
          text=""
          hintText="Search..."
          maxTextLength={10}
          cursorPosition={0}
          clearOnDownKey={true}
          active={true}
          secureMode={false}
          textColor="0xFFFFFFFF"
          hintTextColor="0x888888FF"
          voiceTextBoxWidth={555}
          backgroundUri=""
          leadingEllipsis={false}
          voiceEnabled={true}
          voiceEntryType="generic"
          voiceInputRegexFilter="[a-zA-Z0-9 ]"
          onText={(v: string) => events.push({ field: "text", value: v })}
          onCursorPosition={(v: number) => events.push({ field: "cursorPosition", value: v })}
          onIsDictating={(v: boolean) => events.push({ field: "isDictating", value: v })}
        />
      ),
      { container }
    );
    await mounted.awaitTransaction();
    bridge.attachHost(mounted.host);
    bridge.attach(window);

    const node = mounted.host.findNodeById("searchBox")!;
    expect(node.layoutBounds).toEqual({ x: 0, y: 0, width: 555, height: 79 });

    // Type via desktop KeyboardEvent -> routed through bridge as Lit_*!
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "b", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "c", bubbles: true }));

    // Insert event order on Roku OS 16.0.4: text -> cursorPosition.
    expect(events).toEqual([
      { field: "text", value: "a" },
      { field: "cursorPosition", value: 1 },
      { field: "text", value: "ab" },
      { field: "cursorPosition", value: 2 },
      { field: "text", value: "abc" },
      { field: "cursorPosition", value: 3 },
    ]);

    // Move cursor left, insert 'X', then Backspace (cursorPosition -> text!).
    events.length = 0;
    mounted.host.dispatchRemoteKey("left", true);
    mounted.host.dispatchRemoteKey("Lit_X", true);
    mounted.host.dispatchRemoteKey("Backspace", true);
    expect(events).toEqual([
      { field: "cursorPosition", value: 2 },
      { field: "text", value: "abXc" },
      { field: "cursorPosition", value: 3 },
      { field: "cursorPosition", value: 2 },
      { field: "text", value: "abc" },
    ]);

    // Down with clearOnDownKey=true clears: cursorPosition(0) -> text("").
    events.length = 0;
    mounted.host.dispatchRemoteKey("down", true);
    expect(events).toEqual([
      { field: "cursorPosition", value: 0 },
      { field: "text", value: "" },
    ]);

    // Voice dictation lifecycle via Input runtime shim (filtered by voiceInputRegexFilter & clamped to maxTextLength=10).
    events.length = 0;
    expect(
      dispatchRuntimeVoiceInput({
        type: "voice",
        id: 1,
        command: "dictation",
        dictation_event: DictationEvent.Start,
      } as Parameters<typeof dispatchRuntimeVoiceInput>[0])
    ).toBe(true);
    expect(
      dispatchRuntimeVoiceInput({
        type: "voice",
        id: 2,
        command: "dictation",
        dictation_event: DictationEvent.Text,
        text: "Hello!@# World 123",
      } as Parameters<typeof dispatchRuntimeVoiceInput>[0])
    ).toBe(true);
    expect(
      dispatchRuntimeVoiceInput({
        type: "voice",
        id: 3,
        command: "dictation",
        dictation_event: DictationEvent.End,
      } as Parameters<typeof dispatchRuntimeVoiceInput>[0])
    ).toBe(true);

    expect(events).toEqual([
      { field: "isDictating", value: true },
      { field: "text", value: "Hello Worl" },
      { field: "cursorPosition", value: 10 },
      { field: "isDictating", value: false },
    ]);

    bridge.detach();
    mounted.dispose();
  });

  // ─── 7. Complete StandardDialog + All StdDlg* Areas & Items ────────────────

  it("renders StandardDialog with SideCard, ActionCard radio/checkbox, Graphic, Progress, DeterminateProgress, CustomItem, disabled buttons, and hardware-verified event order", async () => {
    const seq: string[] = [];
    const [closeSignal, setCloseSignal] = createSignal<boolean | undefined>(undefined);

    const view = await renderRsg(() => (
      <modal
        id="fullStdModal"
        mounted={true}
        open={true}
        onOpened={() => seq.push("modal.opened")}
        onWasClosed={() => seq.push("modal.wasClosed")}
        dialog={
          <standardDialogExt
            id="fullStdDlg"
            optionsDialog={false}
            close={closeSignal()}
            onButtonFocused={(idx: number) => seq.push(`dlg.buttonFocused:${idx}`)}
            onButtonSelected={(idx: number) => seq.push(`dlg.buttonSelected:${idx}`)}
            onWasClosed={() => seq.push("dlg.wasClosed")}
          >
            <rsgPalette
              colors={{
                dialogBackgroundColor: "0x202430FF",
                dialogTextColor: "0xFFFFFFFF",
                dialogFocusColor: "0x3B82F6FF",
                dialogFocusItemColor: "0xFFFFFFFF",
              }}
            />
            <stdDlgTitleArea
              primaryTitle="Settings"
              primaryIcon="pkg:/images/icon.png"
              secondaryIcon="pkg:/images/badge.png"
            />
            <stdDlgSideCardArea width={280} horizAlign="right" showDivider={true}>
              <label text="Side Info" />
            </stdDlgSideCardArea>
            <stdDlgContentArea>
              <stdDlgTextItem text="Configure options" namedTextStyle="secondary" />
              <stdDlgMultiStyleTextItem
                text="Press <key>OK</key> to apply"
                drawingStyles={{ key: { color: "0xFFFF00FF" } }}
                audioGuideText="Press OK to apply"
              />
              <stdDlgBulletTextItem bulletType="lettered" bulletText={["Alpha", "Beta"]} />
              <stdDlgGraphicItem
                graphicUri="pkg:/images/info.png"
                graphicWidth={48}
                graphicHeight={48}
                graphicAlign="center_above"
                text="Up to date"
              />
              <stdDlgProgressItem text="Syncing..." />
              <stdDlgDeterminateProgressItem percent={135} text="Download" />
              <stdDlgItemGroup
                id="radioGrp"
                selectedIndex={0}
                onSelectedIndex={(idx: number) => seq.push(`grp.selectedIndex:${idx}`)}
              >
                <stdDlgActionCardItem
                  id="radio0"
                  iconType="radiobutton"
                  iconStatus={true}
                  onSelected={(v: boolean) => seq.push(`radio0.selected:${v}`)}
                  onIconStatus={(v: boolean) => seq.push(`radio0.iconStatus:${v}`)}
                >
                  <stdDlgTextItem text="Radio 0" />
                </stdDlgActionCardItem>
                <stdDlgActionCardItem
                  id="radio1"
                  iconType="radiobutton"
                  iconStatus={false}
                  onSelected={(v: boolean) => seq.push(`radio1.selected:${v}`)}
                  onIconStatus={(v: boolean) => seq.push(`radio1.iconStatus:${v}`)}
                >
                  <stdDlgTextItem text="Radio 1" />
                </stdDlgActionCardItem>
              </stdDlgItemGroup>
              <stdDlgActionCardItem
                id="chk0"
                iconType="checkbox"
                iconStatus={false}
                onSelected={(v: boolean) => seq.push(`chk0.selected:${v}`)}
              >
                <stdDlgTextItem text="Check me" />
              </stdDlgActionCardItem>
              <stdDlgCustomItem
                id="customItem"
                fixedWidthField={500}
                onWidthField={(w: number) => seq.push(`custom.widthField:${w}`)}
              >
                <rectangle width={500} height={40} color="0x334455FF" />
              </stdDlgCustomItem>
            </stdDlgContentArea>
            <stdDlgButtonArea>
              <stdDlgButton id="btn0" text="First" />
              <stdDlgButton id="btn1" text="Disabled" disabled={true} />
              <stdDlgButton id="btn2" text="Third" />
            </stdDlgButtonArea>
          </standardDialogExt>
        }
      />
    ));

    expect(view.host.isModalOpen()).toBe(true);
    expect(seq).toContain("modal.opened");
    expect(seq).toContain("custom.widthField:500");

    // Verify rendered areas & items
    expect(view.container.querySelector('[data-rsg-dialog-side-card="right"]')?.textContent).toContain("Side Info");
    expect(view.container.querySelector('[data-rsg-dialog-bullet-list="lettered"]')?.textContent).toContain("a. Alpha");
    expect(view.container.querySelector('[data-rsg-dialog-graphic-item="center_above"]')).not.toBeNull();
    expect(view.container.querySelector("[data-rsg-dialog-progress-item]")).not.toBeNull();
    // DeterminateProgress clamps 135 -> 100
    expect(view.container.querySelector("[data-rsg-dialog-determinate-progress]")?.getAttribute("data-rsg-dialog-determinate-progress")).toBe("100");

    // Navigate ActionCards and Buttons in exact hardware-verified order!
    seq.length = 0;
    view.host.dispatchRemoteKey("down", true); // radio0 -> radio1
    view.host.dispatchRemoteKey("OK", true); // select radio1
    view.host.dispatchRemoteKey("down", true); // radio1 -> chk0
    view.host.dispatchRemoteKey("OK", true); // select chk0
    view.host.dispatchRemoteKey("down", true); // chk0 -> btn0 (buttonFocused:0)
    view.host.dispatchRemoteKey("down", true); // btn0 -> skips disabled btn1 -> btn2 (buttonFocused:2)
    view.host.dispatchRemoteKey("OK", true); // buttonSelected:2 (stays open!)

    expect(seq).toEqual([
      "radio1.selected:true",
      "radio0.iconStatus:false",
      "radio1.iconStatus:true",
      "grp.selectedIndex:1",
      "chk0.selected:true",
      "dlg.buttonFocused:0",
      "dlg.buttonFocused:2",
      "dlg.buttonSelected:2",
    ]);
    expect(view.host.isModalOpen()).toBe(true);

    // optionsDialog=false ignores Options key
    view.host.dispatchRemoteKey("options", true);
    expect(view.host.isModalOpen()).toBe(true);

    // Writing close=false closes the dialog (exact Roku OS 16.0.4 behavior!)
    seq.length = 0;
    setCloseSignal(false);
    await view.waitForTransaction();
    expect(seq).toEqual(["dlg.wasClosed", "modal.wasClosed"]);
    expect(view.host.isModalOpen()).toBe(false);
  });

  // ─── 8. StandardPinPadDialog, StandardProgressDialog, Legacy Dialog & StdDlgKeyboardItem ─

  it("handles <standardPinPadDialogExt>, <standardProgressDialogExt>, legacy <dialog>, and <stdDlgKeyboardItem> with hardware-verified sequencing", async () => {
    const pinEvents: string[] = [];

    // A) StandardPinPadDialog
    const pinView = await renderRsg(() => (
      <modal
        mounted={true}
        open={true}
        onWasClosed={() => pinEvents.push("modal.wasClosed")}
        dialog={
          <standardPinPadDialogExt
            id="pinDlg"
            title="Enter PIN"
            message={["4 digits"]}
            pin=""
            buttons={["Submit", "Cancel"]}
            onPin={(p: string) => pinEvents.push(`pin:${p}`)}
            onButtonFocused={(i: number) => pinEvents.push(`btnFocus:${i}`)}
            onButtonSelected={(i: number) => pinEvents.push(`btnSel:${i}`)}
            onWasClosed={() => pinEvents.push("dlg.wasClosed")}
          />
        }
      />
    ));

    pinView.host.dispatchRemoteKey("OK", true); // "1"
    pinView.host.dispatchRemoteKey("right", true);
    pinView.host.dispatchRemoteKey("OK", true); // "12"
    // Down x4 transitions from PIN pad into button 0
    for (let i = 0; i < 4; i++) {
      pinView.host.dispatchRemoteKey("down", true);
    }
    pinView.host.dispatchRemoteKey("OK", true); // buttonSelected:0 (stays open)
    expect(pinView.host.isModalOpen()).toBe(true);

    pinView.host.dispatchRemoteKey("back", true); // Back closes PinPadDialog
    expect(pinView.host.isModalOpen()).toBe(false);
    expect(pinEvents).toEqual([
      "pin:1",
      "pin:12",
      "btnFocus:0",
      "btnSel:0",
      "dlg.wasClosed",
      "modal.wasClosed",
    ]);
    cleanupRsg();

    // B) StandardProgressDialog ignores Back and closes on `close={true}`
    const progEvents: string[] = [];
    const [progClose, setProgClose] = createSignal<boolean | undefined>(undefined);
    const progView = await renderRsg(() => (
      <modal
        mounted={true}
        open={true}
        onWasClosed={() => progEvents.push("modal.wasClosed")}
        dialog={
          <standardProgressDialogExt
            id="progDlg"
            title="Loading"
            message="Please wait..."
            close={progClose()}
            onWasClosed={() => progEvents.push("dlg.wasClosed")}
          />
        }
      />
    ));

    expect(progView.container.querySelector("[data-rsg-dialog-spinner]")).not.toBeNull();
    progView.host.dispatchRemoteKey("back", true);
    expect(progView.host.isModalOpen()).toBe(true);
    expect(progEvents).toEqual([]);

    setProgClose(true);
    await progView.waitForTransaction();
    expect(progView.host.isModalOpen()).toBe(false);
    expect(progEvents).toEqual(["dlg.wasClosed", "modal.wasClosed"]);
    cleanupRsg();

    // C) Legacy <dialog> with focusButton, numberedBullets, optionsDialog=true
    const legacyEvents: string[] = [];
    const legacyView = await renderRsg(() => (
      <modal
        mounted={true}
        open={true}
        onWasClosed={() => legacyEvents.push("modal.wasClosed")}
        dialog={
          <dialog
            id="legacyDlg"
            title="Legacy Confirm"
            message={"Line 1\nLine 2"}
            bulletText={["First", "Second"]}
            numberedBullets={true}
            buttons={["Yes", "No", "Maybe"]}
            focusButton={1}
            optionsDialog={true}
            close={false}
            onButtonFocused={(i: number) => legacyEvents.push(`btnFocus:${i}`)}
            onButtonSelected={(i: number) => legacyEvents.push(`btnSel:${i}`)}
            onWasClosed={() => legacyEvents.push("dlg.wasClosed")}
          />
        }
      />
    ));

    expect(legacyView.host.isModalOpen()).toBe(true);
    expect(legacyView.container.querySelector('[data-rsg-dialog-bullet-list="numbered"]')?.textContent).toContain("1. First");

    legacyView.host.dispatchRemoteKey("up", true); // 1 -> 0
    legacyView.host.dispatchRemoteKey("down", true); // 0 -> 1
    legacyView.host.dispatchRemoteKey("OK", true); // btnSel:1 (stays open)
    expect(legacyView.host.isModalOpen()).toBe(true);

    legacyView.host.dispatchRemoteKey("options", true); // optionsDialog=true closes it!
    expect(legacyView.host.isModalOpen()).toBe(false);
    expect(legacyEvents).toEqual([
      "btnFocus:1",
      "btnFocus:0",
      "btnFocus:1",
      "btnSel:1",
      "dlg.wasClosed",
      "modal.wasClosed",
    ]);
    cleanupRsg();

    // D) StdDlgKeyboardItem inside StandardDialog
    const kbdItemTexts: string[] = [];
    const kbdItemView = await renderRsg(() => (
      <modal
        mounted={true}
        open={true}
        dialog={
          <standardDialogExt id="dlgWithKbdItem">
            <stdDlgTitleArea primaryTitle="PIN Entry" />
            <stdDlgContentArea>
              <stdDlgKeyboardItem
                id="inlinePinItem"
                keyLayoutType="pinpad"
                onText={(t: string) => kbdItemTexts.push(t)}
              />
            </stdDlgContentArea>
            <stdDlgButtonArea>
              <stdDlgButton text="Done" />
            </stdDlgButtonArea>
          </standardDialogExt>
        }
      />
    ));

    kbdItemView.host.dispatchRemoteKey("OK", true);
    kbdItemView.host.dispatchRemoteKey("right", true);
    kbdItemView.host.dispatchRemoteKey("OK", true);
    expect(kbdItemTexts).toEqual(["1", "12"]);
  });

  // ─── 9. Zero Unknown-Node Diagnostics for All Phase 17 Tags ────────────────

  it("registers all Phase 17 keyboard and dialog tags as known SceneGraph nodes with zero unknown-node warnings", async () => {
    const phase17Tags = [
      "dynamicKeyboard",
      "keyboardExt",
      "dynamicMiniKeyboard",
      "miniKeyboardExt",
      "dynamicPinPad",
      "pinPadExt",
      "dynamicKeyGrid",
      "keyGridExt",
      "customKeyboard",
      "voiceTextEditBox",
      "dialog",
      "standardDialog",
      "standardDialogExt",
      "standardMessageDialog",
      "standardMessageDialogExt",
      "standardKeyboardDialog",
      "standardKeyboardDialogExt",
      "standardPinPadDialog",
      "standardPinPadDialogExt",
      "standardProgressDialog",
      "standardProgressDialogExt",
      "stdDlgTitleArea",
      "stdDlgContentArea",
      "stdDlgButtonArea",
      "stdDlgSideCardArea",
      "stdDlgButton",
      "stdDlgItemGroup",
      "stdDlgActionCardItem",
      "stdDlgBulletTextItem",
      "stdDlgDeterminateProgressItem",
      "stdDlgGraphicItem",
      "stdDlgMultiStyleTextItem",
      "stdDlgKeyboardItem",
      "stdDlgProgressItem",
      "stdDlgTextItem",
      "stdDlgCustomItem",
    ];
    for (const tag of phase17Tags) {
      expect(isKnownNodeTag(tag)).toBe(true);
    }

    const view = await renderRsg(() => (
      <group>
        <keyboardExt />
        <miniKeyboardExt />
        <pinPadExt />
        <keyGridExt keyDefinitionUri={PHONE_KDF_URI} mode="phone" />
        <customKeyboard keyDefinitionUri={WIFI_KDF_URI} mode="ABC123Lower" />
        <voiceTextEditBox
          text=""
          hintText=""
          maxTextLength={15}
          cursorPosition={0}
          clearOnDownKey={false}
          active={false}
          secureMode={false}
          textColor="0xFFFFFFFF"
          hintTextColor="0x888888FF"
          voiceTextBoxWidth={555}
          backgroundUri=""
          leadingEllipsis={false}
        />
      </group>
    ));

    expect(view.host.getDiagnostics().filter((d) => d.category === "unknown-node")).toEqual([]);
  });
});
