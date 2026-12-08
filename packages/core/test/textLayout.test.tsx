import { createSignal } from "@roku-sdk/solid";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  computeLabelLayout,
  mountRsgApp,
  normalizeEllipsizeOnBoundary,
  type BoundingRect,
} from "../src/index";

function getTranslate(el: HTMLElement): [number, number] {
  const match = el.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/);
  if (!match) {
    return [0, 0];
  }
  return [Number(match[1]), Number(match[2])];
}

describe("High-fidelity text layout & ellipsization (@roku-sdk/text-layout)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  const fixedWidthMeasurer = {
    measureWidth: (text: string) => text.length * 10,
    lineHeight: 24,
  };

  it("normalizes ellipsizeOnBoundary boolean and string modes", () => {
    expect(normalizeEllipsizeOnBoundary(true)).toBe(true);
    expect(normalizeEllipsizeOnBoundary("word")).toBe(true);
    expect(normalizeEllipsizeOnBoundary("WORD")).toBe(true);
    expect(normalizeEllipsizeOnBoundary(false)).toBe(false);
    expect(normalizeEllipsizeOnBoundary("truncate")).toBe(false);
    expect(normalizeEllipsizeOnBoundary(undefined)).toBe(false);
  });

  it("supports single-line ellipsization, word boundaries, custom ellipsisText, leadingEllipsis, and truncateOnDelimiter", () => {
    // Character truncation (ellipsizeOnBoundary=false / "truncate")
    const charTrunc = computeLabelLayout(
      { text: "Hello Wonderful World", width: 120, wrap: false, ellipsizeOnBoundary: "truncate" },
      null,
      undefined,
      { measurer: fixedWidthMeasurer }
    );
    expect(charTrunc.isTextEllipsized).toBe(true);
    expect(charTrunc.drawnLines).toEqual(["Hello Won..."]);

    // Word boundary truncation (ellipsizeOnBoundary="word" / true)
    const wordTrunc = computeLabelLayout(
      { text: "Hello Wonderful World", width: 120, wrap: false, ellipsizeOnBoundary: "word" },
      null,
      undefined,
      { measurer: fixedWidthMeasurer }
    );
    expect(wordTrunc.isTextEllipsized).toBe(true);
    expect(wordTrunc.drawnLines[0]).toMatch(/^Hello\s*\.\.\.$/);

    // Custom ellipsisText
    const customEllipsis = computeLabelLayout(
      {
        text: "Hello Wonderful World",
        width: 120,
        wrap: false,
        ellipsisText: "…",
      },
      null,
      undefined,
      { measurer: fixedWidthMeasurer }
    );
    expect(customEllipsis.isTextEllipsized).toBe(true);
    expect(customEllipsis.drawnLines[0].endsWith("…")).toBe(true);

    // Leading ellipsis
    const leading = computeLabelLayout(
      {
        text: "the quick brown fox jumps over",
        width: 150,
        wrap: false,
        leadingEllipsis: true,
      },
      null,
      undefined,
      { measurer: fixedWidthMeasurer }
    );
    expect(leading.isTextEllipsized).toBe(true);
    expect(leading.drawnLines[0].startsWith("...")).toBe(true);
    expect(leading.drawnLines[0].endsWith("over")).toBe(true);

    // truncateOnDelimiter overrides ellipsizeOnBoundary and drops trailing segment without ellipsis
    const delimited = computeLabelLayout(
      {
        text: "Action | Drama | Comedy | Sci-Fi",
        width: 180,
        wrap: false,
        truncateOnDelimiter: "|",
      },
      null,
      undefined,
      { measurer: fixedWidthMeasurer }
    );
    expect(delimited.isTextEllipsized).toBe(true);
    expect(delimited.drawnLines[0]).toBe("Action | Drama ");
  });

  it("wraps lines with wordBreakChars, lineSpacing, numLines, maxLines, and auto-sizing", () => {
    const wrapped = computeLabelLayout(
      {
        text: "alpha/beta/gamma/delta",
        width: 110,
        wrap: true,
        wordBreakChars: "/",
        lineSpacing: 10,
      },
      null,
      undefined,
      { measurer: fixedWidthMeasurer }
    );
    expect(wrapped.drawnLines.length).toBeGreaterThanOrEqual(2);
    expect(wrapped.numLines).toBe(wrapped.drawnLines.length);
    expect(wrapped.height).toBe(
      wrapped.drawnLines.length * 24 + (wrapped.drawnLines.length - 1) * 10
    );

    // maxLines caps wrapped output and ellipsizes last line
    const capped = computeLabelLayout(
      {
        text: "one two three four five six seven eight nine ten",
        width: 100,
        wrap: true,
        maxLines: 2,
        lineSpacing: 8,
      },
      null,
      undefined,
      { measurer: fixedWidthMeasurer }
    );
    expect(capped.drawnLines).toHaveLength(2);
    expect(capped.isTextEllipsized).toBe(true);
    expect(capped.drawnLines[1].endsWith("...")).toBe(true);
    expect(capped.height).toBe(2 * 24 + 8);

    // numLines reserves exact line height even when text is shorter
    const fixedLines = computeLabelLayout(
      {
        text: "Short",
        width: 200,
        wrap: true,
        numLines: 3,
        lineSpacing: 10,
      },
      null,
      undefined,
      { measurer: fixedWidthMeasurer }
    );
    expect(fixedLines.drawnLines).toEqual(["Short"]);
    expect(fixedLines.height).toBe(3 * 24 + 2 * 10);

    // width=0 auto-sizes single line without ellipsizing
    const auto = computeLabelLayout(
      { text: "Auto width", width: 0, wrap: false },
      null,
      undefined,
      { measurer: fixedWidthMeasurer }
    );
    expect(auto.width).toBe(100);
    expect(auto.height).toBe(24);
    expect(auto.isTextEllipsized).toBe(false);
  });

  it("renders multi-line wrapped labels in DOM, emits onIsTextEllipsized/onWrappedLines, and feeds LayoutGroup & BoundingTracker heights", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [bodyText, setBodyText] = createSignal(
      "This is a long paragraph that wraps cleanly across multiple lines inside the layout container."
    );
    const ellipsizedEvents: boolean[] = [];
    const wrappedEvents: number[] = [];
    const boundsEvents: BoundingRect[] = [];

    const mounted = mountRsgApp(
      () => (
        <group>
          <layoutGroup
            id="article"
            layoutDirection="vert"
            itemSpacings={[16]}
            addItemSpacingAfterChild={false}
          >
            <bounding-tracker
              id="label-tracker"
              onBoundsChange={(rect: BoundingRect) => boundsEvents.push(rect)}
            >
              <label
                id="body"
                width={320}
                wrap={true}
                maxLines={2}
                lineSpacing={10}
                font="font:SmallSystemFont"
                text={bodyText()}
                onIsTextEllipsized={(v: boolean) => ellipsizedEvents.push(v)}
                onWrappedLines={(n: number) => wrappedEvents.push(n)}
              />
            </bounding-tracker>
            <rectangle id="after-label" width={320} height={40} color="0x334155FF" />
          </layoutGroup>
          <simpleLabel
            id="simple"
            translation={[100, 100]}
            text="Badge"
            fontUri="font:BoldSystemFontFile"
            fontSize={20}
            horizOrigin="center"
            vertOrigin="bottom"
          />
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const bodyEl = container.querySelector('[data-rsg-id="body"]') as HTMLElement;
    const lineEls = bodyEl.querySelectorAll("[data-rsg-label-line]");
    expect(lineEls.length).toBe(2);
    expect(lineEls[1].textContent?.endsWith("...")).toBe(true);
    expect(ellipsizedEvents[ellipsizedEvents.length - 1]).toBe(true);
    expect(wrappedEvents[wrappedEvents.length - 1]).toBe(2);

    // SmallSystemFont is 22px -> lineHeight = ceil(22 * 1.2) = 27 -> 2 lines + 10px spacing = 64px.
    const expectedTwoLineHeight = 2 * 27 + 10;
    expect(boundsEvents[boundsEvents.length - 1]?.height).toBe(expectedTwoLineHeight);

    const afterEl = container.querySelector('[data-rsg-id="after-label"]') as HTMLElement;
    expect(getTranslate(afterEl)).toEqual([0, expectedTwoLineHeight + 16]);

    // Shortening text to a single line updates wrappedLines, isTextEllipsized, BoundingTracker, and LayoutGroup!
    setBodyText("Short");
    await mounted.awaitTransaction();

    expect(ellipsizedEvents[ellipsizedEvents.length - 1]).toBe(false);
    expect(wrappedEvents[wrappedEvents.length - 1]).toBe(1);
    expect(boundsEvents[boundsEvents.length - 1]?.height).toBe(27);
    expect(getTranslate(afterEl)).toEqual([0, 27 + 16]);

    // Verify SimpleLabel variable system font + origin transform.
    const simpleEl = container.querySelector('[data-rsg-id="simple"]') as HTMLElement;
    expect(simpleEl.style.fontSize).toBe("20px");
    expect(simpleEl.style.fontWeight).toBe("700");
    expect(simpleEl.style.transform).toContain("translate(-50%, -100%)");
    expect(simpleEl.textContent).toBe("Badge");

    mounted.dispose();
  });

  it("handles missing canvas 2D gracefully without throwing", () => {
    const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    try {
      const result = computeLabelLayout(
        { text: "Fallback measurement test", width: 120, wrap: true },
        { fontFamily: "sans-serif", fontSize: 24, fontWeight: "400" },
        document
      );
      expect(result.drawnLines.length).toBeGreaterThan(1);
      expect(result.height).toBeGreaterThan(24);
    } finally {
      spy.mockRestore();
    }
  });
});
