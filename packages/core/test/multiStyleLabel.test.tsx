import { createSignal } from "@roku-sdk/solid";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  computeMultiStyleLayout,
  mountRsgApp,
  parseMultiStyleMarkup,
  type BoundingRect,
} from "../src/index";

function getTranslate(el: HTMLElement): [number, number] {
  const match = el.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/);
  if (!match) {
    return [0, 0];
  }
  return [Number(match[1]), Number(match[2])];
}

describe("MultiStyleLabel", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  const styles = {
    bold: { fontUri: "font:MediumBoldSystemFont", color: "0xFFFFFFFF" },
    accent: { fontSize: 34, color: "0x38BDF8FF" },
  };

  it("parses known drawingStyles tags and preserves unknown, unclosed, and stray tags literally", () => {
    expect(
      parseMultiStyleMarkup("Normal <bold>strong</bold> and <accent>bright</accent>", styles)
    ).toEqual([
      { text: "Normal ", styleChain: [] },
      { text: "strong", styleChain: ["bold"] },
      { text: " and ", styleChain: [] },
      { text: "bright", styleChain: ["accent"] },
    ]);

    // Nested known tags inherit outer style and layer inner overrides.
    expect(parseMultiStyleMarkup("<bold>Hello <accent>world</accent>!</bold>", styles)).toEqual([
      { text: "Hello ", styleChain: ["bold"] },
      { text: "world", styleChain: ["bold", "accent"] },
      { text: "!", styleChain: ["bold"] },
    ]);

    // Unknown & XSS-like tags remain literal text.
    expect(
      parseMultiStyleMarkup("Safe <script>alert(1)</script> & <unknown>tag</unknown>", styles)
    ).toEqual([
      { text: "Safe <script>alert(1)</script> & <unknown>tag</unknown>", styleChain: [] },
    ]);

    // Unclosed opening tag and stray closing tag remain literal text.
    expect(parseMultiStyleMarkup("Unclosed <bold>text only", styles)).toEqual([
      { text: "Unclosed <bold>text only", styleChain: [] },
    ]);
    expect(parseMultiStyleMarkup("Stray </bold> tag", styles)).toEqual([
      { text: "Stray </bold> tag", styleChain: [] },
    ]);

    // Overlapping tag keeps inner unclosed tag literal inside outer styled span.
    expect(parseMultiStyleMarkup("<bold>a <accent>b</bold> c", styles)).toEqual([
      { text: "a <accent>b", styleChain: ["bold"] },
      { text: " c", styleChain: [] },
    ]);
  });

  it("computes multi-style wrapping, maxLines, numLines, word-boundary ellipsization, and custom ellipsisText", () => {
    const fixedMeasurer = (font: { fontSize: number }) => ({
      measureWidth: (text: string) => text.length * Math.round(font.fontSize * 0.5),
      lineHeight: Math.round(font.fontSize * 1.2),
    });

    const wrapped = computeMultiStyleLayout(
      {
        text: "Watch <bold>featured episodes</bold> and <accent>live sports</accent> tonight in HD",
        width: 240,
        wrap: true,
        maxLines: 2,
        ellipsizeOnBoundary: true,
        ellipsisText: "…",
        drawingStyles: {
          bold: { fontSize: 20, color: "#FFFFFFFF" },
          accent: { fontSize: 20, color: "#38BDF8FF" },
        },
        font: { props: { size: 20 } },
      },
      undefined,
      { measurerFactory: fixedMeasurer }
    );

    expect(wrapped.drawnLines).toHaveLength(2);
    expect(wrapped.isTextEllipsized).toBe(true);
    const lastLineText = wrapped.drawnLines[1].runs.map((r) => r.text).join("");
    expect(lastLineText.endsWith("…")).toBe(true);
    expect(wrapped.height).toBeGreaterThan(24);

    // numLines reserves vertical space even when text is shorter than numLines.
    const reserved = computeMultiStyleLayout(
      {
        text: "Short",
        width: 300,
        wrap: true,
        numLines: 3,
        lineSpacing: 8,
        font: { props: { size: 20 } },
      },
      undefined,
      { measurerFactory: fixedMeasurer }
    );
    expect(reserved.drawnLines).toHaveLength(1);
    expect(reserved.isTextEllipsized).toBe(false);
    expect(reserved.height).toBe(3 * 24 + 2 * 8);
  });

  it("renders styled spans safely in the DOM without innerHTML XSS and dispatches onIsTextEllipsized", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [text, setText] = createSignal(
      "Press <key>OK</key> to launch <script>alert(1)</script> or <accent>explore</accent>"
    );
    const onEllipsized = vi.fn();

    const mounted = mountRsgApp(
      () => (
        <group>
          <multiStyleLabel
            id="msl"
            width={1200}
            horizAlign="center"
            vertAlign="center"
            color="0xCBD5E1FF"
            drawingStyles={{
              key: { fontUri: "font:MediumBoldSystemFont", color: "0xF59E0BFF" },
              accent: { fontSize: 34, color: "0x38BDF8FF" },
            }}
            text={text()}
            onIsTextEllipsized={onEllipsized}
          />
        </group>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const el = container.querySelector('[data-rsg-id="msl"]') as HTMLElement;
    expect(el).not.toBeNull();
    expect(el.style.justifyContent).toBe("center");
    expect(el.style.alignItems).toBe("center");
    expect(el.querySelector("script")).toBeNull();
    expect(el.textContent).toBe("Press OK to launch <script>alert(1)</script> or explore");

    const keySpan = el.querySelector('[data-rsg-style-name="key"]') as HTMLElement;
    expect(keySpan).not.toBeNull();
    expect(keySpan.textContent).toBe("OK");
    expect(keySpan.style.fontWeight).toBe("700");

    const accentSpan = el.querySelector('[data-rsg-style-name="accent"]') as HTMLElement;
    expect(accentSpan).not.toBeNull();
    expect(accentSpan.textContent).toBe("explore");
    expect(accentSpan.style.fontSize).toBe("34px");

    expect(onEllipsized).toHaveBeenCalledWith(false);

    // Overflowing single-line text triggers ellipsization event.
    setText(
      "A very long styled string with <key>highlighted segments</key> that easily exceeds 1200 pixels in single-line mode and must ellipsize cleanly at the right edge"
    );
    await mounted.awaitTransaction();

    expect(onEllipsized).toHaveBeenLastCalledWith(true);
    expect(el.textContent?.endsWith("...")).toBe(true);

    mounted.dispose();
  });

  it("reports auto-sized multi-line bounds to LayoutGroup and BoundingTracker", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const boundsCalls: BoundingRect[] = [];

    const mounted = mountRsgApp(
      () => (
        <layoutGroup
          id="stack"
          layoutDirection="vert"
          itemSpacings={[16]}
          addItemSpacingAfterChild={false}
        >
          <bounding-tracker
            id="tracker"
            onBoundsChange={(rect: BoundingRect) => boundsCalls.push(rect)}
          >
            <multiStyleLabel
              id="wrapped-msl"
              width={260}
              wrap={true}
              drawingStyles={{
                em: { fontUri: "font:MediumBoldSystemFont", color: "0x38BDF8FF" },
              }}
              text="This <em>multi-style</em> paragraph wraps across multiple lines inside a vertical LayoutGroup cleanly."
            />
          </bounding-tracker>
          <rectangle id="below" width={200} height={40} color="0x10B981FF" />
        </layoutGroup>
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const below = container.querySelector('[data-rsg-id="below"]') as HTMLElement;
    const [, belowY] = getTranslate(below);
    expect(belowY).toBeGreaterThan(80);

    const lastBounds = boundsCalls[boundsCalls.length - 1];
    expect(lastBounds).toBeDefined();
    expect(lastBounds.width).toBe(260);
    expect(lastBounds.height).toBeGreaterThan(60);

    mounted.dispose();
  });
});
