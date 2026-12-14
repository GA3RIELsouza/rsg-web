import { createSignal, Show } from "@roku-sdk/solid";
import { afterEach, describe, expect, it, vi } from "vitest";

import { interpolateColorHsv, mountRsgApp } from "../src/index";

describe("Phase 1 & 2 rendering primitives", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("hides entire subtrees via data-rsg-visible when parent visible is false", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const [visible, setVisible] = createSignal(false);

    const mounted = mountRsgApp(
      () => (
        <group id="parent" visible={visible()}>
          <rectangle id="child" visible={true} width={100} height={50} color="0xFF0000FF" />
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();
    const parent = container.querySelector('[data-rsg-id="parent"]') as HTMLElement;
    const child = container.querySelector('[data-rsg-id="child"]') as HTMLElement;
    expect(parent.dataset.rsgVisible).toBe("false");
    expect(child.dataset.rsgVisible).toBeUndefined();

    setVisible(true);
    await mounted.awaitTransaction();
    expect(parent.dataset.rsgVisible).toBeUndefined();

    mounted.dispose();
  });

  it("resolves <font> node-refs, truncates fractional sizes, and updates reactively", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const [fontSize, setFontSize] = createSignal(36.7);

    const mounted = mountRsgApp(
      () => {
        const headingFont = <font uri="pkg:/fonts/heading.ttf" size={fontSize()} />;
        return (
          <group>
            <label id="heading" text="Title" font={headingFont} />
            <label id="sys" text="System" font="font:LargeBoldSystemFont" />
          </group>
        );
      },
      { container, pkgBaseUrl: "/assets" }
    );

    await mounted.awaitTransaction();

    const heading = container.querySelector('[data-rsg-id="heading"]') as HTMLElement;
    expect(heading.style.fontSize).toBe("36px");
    expect(heading.style.fontFamily).toContain("rsg-font-");

    const sys = container.querySelector('[data-rsg-id="sys"]') as HTMLElement;
    expect(sys.style.fontSize).toBe("36px");
    expect(sys.style.fontWeight).toBe("700");

    setFontSize(48);
    await mounted.awaitTransaction();
    expect(heading.style.fontSize).toBe("48px");

    mounted.dispose();
  });

  it("applies <effect> borderRadius, non-clipping outer borders, gradients, and reactive updates", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const [borderColor, setBorderColor] = createSignal("0x334455FF");

    const mounted = mountRsgApp(
      () => {
        const cardEffect = (
          <effect borderRadius={8} borderWidth={2} borderColor={borderColor()} />
        );
        const topBarEffect = (
          <effect
            borderRadius={[8, 8, 0, 0]}
            borderWidth={1}
            borderPadding={3}
            borderColor="0x00FF00FF"
          />
        );
        const gradientEffect = (
          <effect
            gradientStyle="linear"
            gradientAngle={90}
            gradientColors={["0xFF0000FF", "0x0000FFFF"]}
          />
        );
        return (
          <group>
            <rectangle id="card" width={300} height={200} color="0x111111FF" effect={cardEffect} />
            <rectangle id="topbar" width={300} height={6} color="0x00AA00FF" effect={topBarEffect} />
            <rectangle id="grad" width={200} height={100} effect={gradientEffect} />
          </group>
        );
      },
      { container }
    );

    await mounted.awaitTransaction();

    const card = container.querySelector('[data-rsg-id="card"]') as HTMLElement;
    expect(card.style.borderRadius).toMatch(/^8px/);
    expect(card.style.boxShadow).toContain("2px");
    expect(card.style.overflow).not.toBe("hidden");

    const topbar = container.querySelector('[data-rsg-id="topbar"]') as HTMLElement;
    expect(topbar.style.borderRadius).toBe("8px 8px 0px 0px");
    const outerFrame = topbar.querySelector("[data-rsg-effect-border]") as HTMLElement;
    expect(outerFrame).not.toBeNull();
    expect(outerFrame.style.inset).toBe("-4px");

    const grad = container.querySelector('[data-rsg-id="grad"]') as HTMLElement;
    expect(grad.style.backgroundImage).toContain("linear-gradient(90deg");

    // Mutating borderColor on the existing <effect> node re-syncs the referencing rectangle.
    setBorderColor("0xAABBCCFF");
    await mounted.awaitTransaction();
    expect(card.style.boxShadow.toLowerCase()).toMatch(/aabbcc|170, 187, 204/);

    mounted.dispose();
  });

  it("renders <poster> with loadDisplayMode, blendColor tint mask, and onLoadStatus", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const [tint, setTint] = createSignal("0x1884EFFF");
    const statuses: string[] = [];

    const mounted = mountRsgApp(
      () => (
        <poster
          id="icon"
          width={24}
          height={24}
          uri="pkg:/images/check.png"
          loadDisplayMode="scaleToFit"
          blendColor={tint()}
          onLoadStatus={(s: string) => statuses.push(s)}
        />
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const poster = container.querySelector('[data-rsg-id="icon"]') as HTMLElement;
    const img = poster.querySelector("[data-rsg-poster-img]") as HTMLImageElement;
    const tintEl = poster.querySelector("[data-rsg-poster-tint]") as HTMLElement;
    expect(img).not.toBeNull();
    expect(img.style.objectFit).toBe("contain");
    expect(tintEl).not.toBeNull();
    expect(tintEl.style.backgroundColor).toBeTruthy();
    expect(statuses).toContain("loading");

    // Resetting blendColor to opaque white removes the tint mask.
    setTint("0xFFFFFFFF");
    await mounted.awaitTransaction();
    expect(poster.querySelector("[data-rsg-poster-tint]")).toBeNull();
    expect(img.style.opacity).toBe("1");

    mounted.dispose();
  });

  it("renders <label> wrapping/ellipsis and <scrollingLabel> maxWidth clipping", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const mounted = mountRsgApp(
      () => (
        <group>
          <label id="auto" text="Auto" />
          <label id="clamped" width={200} wrap={true} maxLines={2} text="Long wrapped text" />
          <scrollingLabel id="marquee" maxWidth={180} repeatCount={0} text="Scrolling title" />
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const auto = container.querySelector('[data-rsg-id="auto"]') as HTMLElement;
    expect(auto.style.width).toBe("auto");

    const clampedSpan = container.querySelector(
      '[data-rsg-id="clamped"] [data-rsg-label-text]'
    ) as HTMLElement;
    expect(clampedSpan.style.whiteSpace).toBe("pre-wrap");
    expect(clampedSpan.dataset.rsgMaxLines).toBe("2");
    expect(clampedSpan.style.overflow).toBe("hidden");

    const marquee = container.querySelector('[data-rsg-id="marquee"]') as HTMLElement;
    expect(marquee.style.width).toBe("180px");
    expect(marquee.style.overflow).toBe("hidden");

    mounted.dispose();
  });

  it("drives <animation> float/vector2d/color interpolators and emits onState", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const states: string[] = [];
    const [control, setControl] = createSignal("stop");

    // Verify HSV color interpolation midpoint between red and blue goes through magenta/green cleanly.
    const midColor = interpolateColorHsv("0xFF0000FF", "0x00FF00FF", 0.5);
    expect(midColor).toBe("0xFFFF00FF");

    const mounted = mountRsgApp(
      () => (
        <group>
          <rectangle id="box" width={100} height={100} opacity={0} translation={[0, 0]} color="0xFF0000FF" />
          <animation
            duration={0.5}
            control={control()}
            onState={(s: string) => states.push(s)}
          >
            <floatFieldInterpolator fieldToInterp="box.opacity" key={[0, 1]} keyValue={[0, 1]} />
            <vector2dFieldInterpolator
              fieldToInterp="box.translation"
              key={[0, 1]}
              keyValue={[
                [0, 0],
                [200, 100],
              ]}
            />
          </animation>
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    setControl("finish");
    await mounted.awaitTransaction();

    const box = container.querySelector('[data-rsg-id="box"]') as HTMLElement;
    expect(box.style.opacity).toBe("1");
    expect(box.style.transform).toContain("translate(200px, 100px)");
    expect(states).toContain("stopped");

    mounted.dispose();
  });

  it("handles <audio> with <contentNode> playback state transitions", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const states: string[] = [];
    const [control, setControl] = createSignal("none");

    const mounted = mountRsgApp(
      () => (
        <audio control={control()} onState={(s: string) => states.push(s)}>
          <contentNode url="pkg:/sounds/chime.mp3" streamFormat="mp3" />
        </audio>
      ),
      { container }
    );

    await mounted.awaitTransaction();
    setControl("play");
    await mounted.awaitTransaction();
    setControl("stop");
    await mounted.awaitTransaction();

    expect(states).toContain("stopped");

    mounted.dispose();
  });

  it("renders StandardDialog and StandardKeyboardDialog overlays and pauses modal focus", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const [open, setOpen] = createSignal(true);
    const [kbOpen, setKbOpen] = createSignal(false);
    const modalStates: boolean[] = [];
    const onButtonSelected = vi.fn(() => setOpen(false));
    const onWasClosed = vi.fn(() => setOpen(false));
    const onText = vi.fn();
    const onKbButton = vi.fn(() => setKbOpen(false));

    const mounted = mountRsgApp(
      () => (
        <group>
          <Show when={open()}>
            <modal
              mounted={true}
              initialFocusId="stay"
              onWasClosed={onWasClosed}
              dialog={
                <standardDialogExt onButtonSelected={onButtonSelected}>
                  <stdDlgTitleArea primaryTitle="Confirm Action" />
                  <stdDlgContentArea>
                    <stdDlgTextItem text="Proceed with operation?" />
                  </stdDlgContentArea>
                  <stdDlgButtonArea>
                    <stdDlgButton id="stay" text="Stay" />
                    <stdDlgButton id="leave" text="Leave" />
                  </stdDlgButtonArea>
                </standardDialogExt>
              }
            />
          </Show>
          <Show when={kbOpen()}>
            <modal
              mounted={true}
              onWasClosed={() => setKbOpen(false)}
              dialog={
                <standardKeyboardDialogExt
                  title="Enter Host"
                  text="192.168.1.1"
                  buttons={["Save", "Cancel"]}
                  onText={onText}
                  onButtonSelected={onKbButton}
                />
              }
            />
          </Show>
        </group>
      ),
      {
        container,
        onModalOpenChange: (isOpen) => modalStates.push(isOpen),
      }
    );

    await mounted.awaitTransaction();
    expect(mounted.isModalOpen()).toBe(true);
    expect(modalStates).toEqual([true]);

    const dialogEl = container.querySelector('[data-rsg-dialog="standardDialogExt"]');
    expect(dialogEl).not.toBeNull();
    expect(dialogEl!.textContent).toContain("Confirm Action");

    // Move focus from "Stay" (0) to "Leave" (1) and press Enter.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await mounted.awaitTransaction();

    expect(onButtonSelected).toHaveBeenCalledWith(1);
    expect(mounted.isModalOpen()).toBe(false);
    expect(modalStates).toEqual([true, false]);

    // Open keyboard dialog, type into input, navigate down from keyboard to Save button (index 0), and confirm.
    setKbOpen(true);
    await mounted.awaitTransaction();
    const input = container.querySelector("[data-rsg-dialog-input]") as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe("192.168.1.1");
    input.value = "10.0.0.5";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(onText).toHaveBeenCalledWith("10.0.0.5");

    for (let i = 0; i < 4; i++) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    }
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await mounted.awaitTransaction();
    expect(onKbButton).toHaveBeenCalledWith(0);

    mounted.dispose();
  });
});
