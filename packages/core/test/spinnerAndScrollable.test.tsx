import { createSignal } from "@roku-sdk/solid";
import { afterEach, describe, expect, it } from "vitest";

import {
  getScrollableTextState,
  mountRsgApp,
  scrollScrollableTextBy,
  setScrollableTextOffset,
} from "../src/index";

describe("BusySpinner, BlendedBusySpinner & ScrollableText", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("renders BusySpinner clean-room ring fallback with control, direction, interval, and visibility pausing", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [control, setControl] = createSignal<"none" | "start" | "stop">("start");
    const [clockwise, setClockwise] = createSignal(true);
    const [spinInterval, setSpinInterval] = createSignal(1.5);
    const [visible, setVisible] = createSignal(true);

    const mounted = mountRsgApp(
      () => (
        <group>
          <busySpinner
            id="spinner"
            uri="theme:ActionHudSpinner"
            control={control()}
            clockwise={clockwise()}
            spinInterval={spinInterval()}
            visible={visible()}
          />
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const el = container.querySelector('[data-rsg-id="spinner"]') as HTMLElement;
    const rotator = el.querySelector("[data-rsg-spinner-rotator]") as HTMLElement;
    const ring = el.querySelector("[data-rsg-spinner-ring]") as HTMLElement;

    expect(el).not.toBeNull();
    expect(el.style.width).toBe("120px");
    expect(el.style.height).toBe("120px");
    expect(el.dataset.rsgSpinnerMode).toBe("ring");
    expect(el.dataset.rsgSpinnerState).toBe("running");
    expect(el.dataset.rsgSpinnerDirection).toBe("cw");
    expect(ring).not.toBeNull();
    expect(rotator.style.animationName).toBe("rsg-spin-cw");
    expect(rotator.style.animationDuration).toBe("1.5s");
    expect(rotator.style.animationPlayState).toBe("running");

    // Switch direction to counterclockwise and pause via control="stop".
    setClockwise(false);
    setControl("stop");
    await mounted.awaitTransaction();

    expect(el.dataset.rsgSpinnerState).toBe("paused");
    expect(el.dataset.rsgSpinnerDirection).toBe("ccw");
    expect(rotator.style.animationName).toBe("rsg-spin-ccw");
    expect(rotator.style.animationPlayState).toBe("paused");

    // Resume via control="start", then pause via visible=false.
    setControl("start");
    setVisible(false);
    await mounted.awaitTransaction();

    expect(el.dataset.rsgVisible).toBe("false");
    expect(el.dataset.rsgSpinnerState).toBe("paused");
    expect(rotator.style.animationPlayState).toBe("paused");

    // spinInterval=0 keeps the spinner stationary even when visible and started.
    setVisible(true);
    setSpinInterval(0);
    await mounted.awaitTransaction();

    expect(el.dataset.rsgSpinnerState).toBe("paused");
    expect(rotator.style.animationName).toBe("none");

    mounted.dispose();
  });

  it("supports custom poster node-ref on BusySpinner and blendColor tinting on BlendedBusySpinner", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [tintColor, setTintColor] = createSignal("0x38BDF8FF");

    const mounted = mountRsgApp(
      () => (
        <group>
          <busySpinner
            id="poster-spinner"
            poster={<poster uri="pkg:/images/custom-spinner.svg" width={72} height={72} />}
            spinInterval={2}
          />
          <blendedBusySpinner
            id="blended-spinner"
            width={80}
            height={80}
            uri="pkg:/images/demo-icon.svg"
            blendColor={tintColor()}
            control="start"
          />
        </group>
      ),
      { container, pkgBaseUrl: "/assets/" }
    );

    await mounted.awaitTransaction();

    const posterSpinner = container.querySelector('[data-rsg-id="poster-spinner"]') as HTMLElement;
    expect(posterSpinner.style.width).toBe("72px");
    expect(posterSpinner.style.height).toBe("72px");
    expect(posterSpinner.dataset.rsgSpinnerMode).toBe("image");
    const posterImg = posterSpinner.querySelector("[data-rsg-spinner-img]") as HTMLImageElement;
    expect(posterImg).not.toBeNull();
    expect(posterImg.getAttribute("src")).toBe("/assets/images/custom-spinner.svg");

    const blended = container.querySelector('[data-rsg-id="blended-spinner"]') as HTMLElement;
    expect(blended.dataset.rsgSpinnerMode).toBe("image");
    const tint = blended.querySelector("[data-rsg-spinner-tint]") as HTMLElement;
    expect(tint).not.toBeNull();
    expect(tint.style.maskImage || tint.style.webkitMaskImage).toContain(
      "/assets/images/demo-icon.svg"
    );

    // Updating blendColor to opaque white removes tint overlay and restores direct image visibility.
    setTintColor("0xFFFFFFFF");
    await mounted.awaitTransaction();
    expect(blended.querySelector("[data-rsg-spinner-tint]")).toBeNull();
    const blendedImg = blended.querySelector("[data-rsg-spinner-img]") as HTMLImageElement;
    expect(blendedImg.style.opacity).toBe("1");

    mounted.dispose();
  });

  it("renders ScrollableText with clipped viewport, scrollbar, programmatic scroll, and focused D-pad scrolling", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const longText = Array.from(
      { length: 12 },
      (_, idx) =>
        `Paragraph ${idx + 1}: This clean-room scrollable text block tests clipped vertical overflow and keyboard navigation.`
    ).join("\n");

    const [offset, setOffset] = createSignal(0);

    const mounted = mountRsgApp(
      () => (
        <group>
          <scrollableText
            id="terms"
            width={480}
            height={180}
            horizAlign="left"
            scrollSpeed={48}
            scrollOffset={offset()}
            text={longText}
          />
          <scrollableText
            id="short-box"
            width={480}
            height={180}
            horizAlign="center"
            text="Short text fits without a scrollbar."
          />
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const termsEl = container.querySelector('[data-rsg-id="terms"]') as HTMLElement;
    const shortEl = container.querySelector('[data-rsg-id="short-box"]') as HTMLElement;
    const termsNode = mounted.host.findNodeById("terms")!;

    expect(termsEl.style.overflow).toBe("hidden");
    expect(termsEl.dataset.rsgHasScrollbar).toBe("true");
    expect(termsEl.querySelector("[data-rsg-scrollbar-track]")).not.toBeNull();
    expect(termsEl.querySelector("[data-rsg-scrollbar-thumb]")).not.toBeNull();
    expect(Number(termsEl.dataset.rsgMaxScroll)).toBeGreaterThan(200);

    // Short text needs no scrollbar.
    expect(shortEl.dataset.rsgHasScrollbar).toBe("false");
    expect(shortEl.querySelector("[data-rsg-scrollbar-track]")).toBeNull();

    // Unfocused ScrollableText ignores ArrowDown key events.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true }));
    expect(getScrollableTextState(termsNode)?.scrollOffset).toBe(0);

    // Focus the ScrollableText node and press ArrowDown / ArrowUp.
    mounted.host.treeManipulationApi.setFocus(mounted.host.anchorNodeRef, termsNode.ref, true);
    mounted.host.commitTransaction();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true }));
    expect(getScrollableTextState(termsNode)?.scrollOffset).toBe(48);
    expect(termsEl.dataset.rsgScrollOffset).toBe("48");
    const contentEl = termsEl.querySelector("[data-rsg-scrollable-content]") as HTMLElement;
    expect(contentEl.style.transform).toBe("translateY(-48px)");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true }));
    expect(getScrollableTextState(termsNode)?.scrollOffset).toBe(96);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", cancelable: true }));
    expect(getScrollableTextState(termsNode)?.scrollOffset).toBe(48);

    // Programmatic helper + clamping.
    const maxScroll = getScrollableTextState(termsNode)!.maxScroll;
    expect(setScrollableTextOffset(termsNode, maxScroll + 500)).toBe(maxScroll);
    expect(scrollScrollableTextBy(termsNode, -20)).toBe(maxScroll - 20);

    // Reactive prop update resets scroll offset cleanly.
    setOffset(60);
    await mounted.awaitTransaction();
    expect(getScrollableTextState(termsNode)?.scrollOffset).toBe(60);

    mounted.dispose();
  });
});
