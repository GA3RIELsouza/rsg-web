import { RuntimeInterfaces } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  installRuntimeShims,
  mountRsgApp,
  mountRsgAppWithHmr,
  type HmrHotContext,
} from "../src/index";

describe("Phase 11 — Runtime Diagnostics, Unknown-Node Warnings & Asset Visibility", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    installRuntimeShims();
    vi.restoreAllMocks();
  });

  it("records zero false positives for implemented tags and records deduplicated warnings for unimplemented SceneGraph tags", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const knownMounted = mountRsgApp(
      () => (
        <group id="known-root">
          <rectangle id="box" width={200} height={100} color="0x1E293BFF">
            <effect borderRadius={8} />
          </rectangle>
          <layoutGroup id="lg" layoutDirection="vert">
            <label id="lbl" text="Hello" width={200} height={40} />
            <simpleLabel id="slbl" text="Simple" />
            <multiStyleLabel id="mslbl" text="Styled" />
            <scrollingLabel id="scrlbl" text="Scrolling" maxWidth={200} />
            <scrollableText id="scrtxt" text="Long text" width={200} height={80} />
            <poster id="img" width={120} height={80} />
            <busySpinner id="spin" width={60} height={60} />
            <blendedBusySpinner id="bspin" width={60} height={60} />
            <video id="vid" width={320} height={180} />
          </layoutGroup>
          <maskGroup id="mask" width={100} height={100} />
          <bounding-tracker id="bt" />
          <animation id="anim" duration={1}>
            <floatFieldInterpolator key={[0, 1]} keyValue={[0, 1]} fieldToInterp="box.opacity" />
          </animation>
          <audio id="aud">
            <contentNode url="pkg:/audio/beep.mp3" />
          </audio>
          <rsgPalette id="pal" />
        </group>
      ),
      { container }
    );

    await knownMounted.awaitTransaction();
    expect(knownMounted.host.getDiagnostics()).toEqual([]);
    knownMounted.dispose();

    // Now mount unimplemented SceneGraph tags and verify fallback rendering + deduplication.
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const [bannerId, setBannerId] = createSignal("promo-1");

    const unknownMounted = mountRsgApp(
      () => (
        <group id="unknown-root">
          <customCarousel id="rails-1" translation={[40, 80]} />
          <customCarousel id="rails-2" translation={[40, 380]} />
          <customBanner id={bannerId()} />
        </group>
      ),
      { container }
    );

    await unknownMounted.awaitTransaction();

    // Fallback DOM nodes still render cleanly.
    expect(
      container.querySelector('[data-rsg-node="customCarousel"][data-rsg-id="rails-1"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[data-rsg-node="customCarousel"][data-rsg-id="rails-2"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[data-rsg-node="customBanner"][data-rsg-id="promo-1"]')
    ).not.toBeNull();

    // Console warnings stay quiet by default.
    expect(warnSpy).not.toHaveBeenCalled();

    const diags = unknownMounted.host.getDiagnostics();
    expect(diags.length).toBe(2);
    expect(unknownMounted.host.diagnostics.getUniqueCount()).toBe(2);
    expect(unknownMounted.host.diagnostics.getTotalCount()).toBe(3);

    const carouselDiag = diags.find((d) => d.tag === "customCarousel");
    expect(carouselDiag).toMatchObject({
      id: "unknown-node:customCarousel",
      category: "unknown-node",
      severity: "warning",
      tag: "customCarousel",
      nodeId: "rails-2",
      count: 2,
    });
    expect(carouselDiag?.nodeRef).toBe(unknownMounted.host.findNodeById("rails-2")?.ref);

    const bannerDiag = diags.find((d) => d.tag === "customBanner");
    expect(bannerDiag).toMatchObject({
      id: "unknown-node:customBanner",
      category: "unknown-node",
      severity: "warning",
      tag: "customBanner",
      nodeId: "promo-1",
      count: 1,
    });

    // Updating the node id reactively updates the recorded diagnostic's nodeId.
    setBannerId("promo-updated");
    await unknownMounted.awaitTransaction();
    expect(
      unknownMounted.host.getDiagnostics().find((d) => d.tag === "customBanner")?.nodeId
    ).toBe("promo-updated");

    unknownMounted.dispose();
  });

  it("records and deduplicates failed <Poster> image loads with raw URI, resolved URL, and nodeRef", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const mounted = mountRsgApp(
      () => (
        <group id="poster-scene">
          <poster
            id="missing-hero"
            uri="pkg:/images/missing-hero.png"
            width={320}
            height={180}
          />
        </group>
      ),
      { container, pkgBaseUrl: "/assets" }
    );

    await mounted.awaitTransaction();

    const posterNode = mounted.host.findNodeById("missing-hero")!;
    const img = container.querySelector("[data-rsg-poster-img]") as HTMLImageElement;
    expect(img).not.toBeNull();

    img.dispatchEvent(new Event("error"));

    let diags = mounted.host.getDiagnostics();
    expect(diags.length).toBe(1);
    expect(diags[0]).toMatchObject({
      id: "poster-load:pkg:/images/missing-hero.png",
      category: "poster-load",
      severity: "error",
      tag: "poster",
      nodeId: "missing-hero",
      uri: "pkg:/images/missing-hero.png",
      resolvedUrl: "/assets/images/missing-hero.png",
      count: 1,
    });
    expect(diags[0].nodeRef).toBe(posterNode.ref);
    expect(posterNode.runtimeFields?.loadStatus).toBe("failed");

    // Repeated failure on the same URI increments count without creating duplicate entries.
    img.dispatchEvent(new Event("error"));
    diags = mounted.host.getDiagnostics();
    expect(diags.length).toBe(1);
    expect(diags[0].count).toBe(2);

    mounted.dispose();
  });

  it("records failed <Font> loads when FontFace.load() rejects and deduplicates across labels", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const OriginalFontFace = globalThis.FontFace;
    const originalDocFonts = Object.getOwnPropertyDescriptor(document, "fonts");
    const addedFaces: unknown[] = [];

    class FailingFontFace {
      family: string;
      source: string;
      constructor(family: string, source: string) {
        this.family = family;
        this.source = source;
      }
      load(): Promise<this> {
        return Promise.reject(new Error("404 Font Not Found"));
      }
    }

    (globalThis as unknown as { FontFace: unknown }).FontFace = FailingFontFace;
    Object.defineProperty(document, "fonts", {
      value: {
        add: (face: unknown) => {
          addedFaces.push(face);
        },
        ready: Promise.resolve(),
      },
      configurable: true,
    });

    try {
      const [labelText, setLabelText] = createSignal("Initial Heading");
      const [showSecondLabel, setShowSecondLabel] = createSignal(false);

      const mounted = mountRsgApp(
        () => (
          <group id="font-scene">
            <label
              id="broken-font-label"
              text={labelText()}
              font={<font uri="pkg:/fonts/missing-display-phase11.ttf" size={32} />}
            />
            {showSecondLabel() ? (
              <label
                id="second-broken-font-label"
                text="Second Heading"
                font={<font uri="pkg:/fonts/missing-display-phase11.ttf" size={24} />}
              />
            ) : null}
          </group>
        ),
        { container, pkgBaseUrl: "/static" }
      );

      await mounted.awaitTransaction();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(addedFaces.length).toBe(1);
      const labelNode = mounted.host.findNodeById("broken-font-label")!;
      let diags = mounted.host.getDiagnostics();
      expect(diags.length).toBe(1);
      expect(diags[0]).toMatchObject({
        id: "font-load:pkg:/fonts/missing-display-phase11.ttf",
        category: "font-load",
        severity: "error",
        tag: "label",
        nodeId: "broken-font-label",
        uri: "pkg:/fonts/missing-display-phase11.ttf",
        resolvedUrl: "/static/fonts/missing-display-phase11.ttf",
        count: 1,
      });
      expect(diags[0].message).toContain("404 Font Not Found");
      expect(diags[0].nodeRef).toBe(labelNode.ref);

      // Re-rendering the same label with different text does not inflate the font error count.
      setLabelText("Updated Heading");
      await mounted.awaitTransaction();
      expect(mounted.host.getDiagnostics()[0].count).toBe(1);

      // A second distinct label referencing the same failed font increments the deduplicated count.
      setShowSecondLabel(true);
      await mounted.awaitTransaction();
      diags = mounted.host.getDiagnostics();
      expect(diags.length).toBe(1);
      expect(diags[0].count).toBe(2);
      expect(diags[0].nodeId).toBe("second-broken-font-label");

      mounted.dispose();
    } finally {
      (globalThis as unknown as { FontFace: unknown }).FontFace = OriginalFontFace;
      if (originalDocFonts) {
        Object.defineProperty(document, "fonts", originalDocFonts);
      } else {
        delete (document as unknown as { fonts?: unknown }).fonts;
      }
    }
  });

  it("records unsupported getRuntimeSingletonSync / getRuntimeSingleton requests while staying silent for supported and custom singletons", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const mounted = mountRsgApp(() => <group id="singleton-scene" />, {
      container,
      runtime: {
        singletons: {
          CustomMetrics: { track: () => "ok" },
        },
      },
      diagnostics: { consoleWarnings: true },
    });

    try {
      await mounted.awaitTransaction();

      const rokuGlobal = (
        globalThis as unknown as {
          roku: {
            getRuntimeSingletonSync: (name: string) => unknown;
            getRuntimeSingleton: (name: string) => Promise<unknown>;
          };
        }
      ).roku;

      // Built-in and custom singletons succeed with zero diagnostics.
      expect(rokuGlobal.getRuntimeSingletonSync(RuntimeInterfaces.DeviceInfo)).toBeDefined();
      expect(rokuGlobal.getRuntimeSingletonSync(RuntimeInterfaces.AppInfo)).toBeDefined();
      expect(rokuGlobal.getRuntimeSingletonSync("CustomMetrics")).toBeDefined();
      expect(mounted.host.getDiagnostics()).toEqual([]);

      // Sync unsupported singleton throws and records diagnostic.
      expect(() => rokuGlobal.getRuntimeSingletonSync("UnsupportedHardwareApi")).toThrow(
        /runtime: \{ singletons:/
      );

      // Async unsupported singleton rejects and increments deduplicated diagnostic count.
      await expect(rokuGlobal.getRuntimeSingleton("UnsupportedHardwareApi")).rejects.toThrow(
        /runtime: \{ singletons:/
      );

      const diags = mounted.host.getDiagnostics();
      expect(diags.length).toBe(1);
      expect(diags[0]).toMatchObject({
        id: "unsupported-singleton:UnsupportedHardwareApi",
        category: "unsupported-singleton",
        severity: "error",
        singletonName: "UnsupportedHardwareApi",
        count: 2,
      });
      expect(diags[0].message).toContain("singletons");

      // Console logging ran because diagnostics.consoleWarnings was explicitly enabled.
      expect(errorSpy).toHaveBeenCalledTimes(2);
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      mounted.dispose();
    }
  });

  it("surfaces live warning badges, filtering, console toggle, click-to-inspect navigation, Clear, HMR tab persistence, and clean disposal in Dev HUD", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const mounted = mountRsgApp(
      () => (
        <group id="hud-diag-root">
          <poster id="broken-poster" uri="pkg:/images/404.png" width={300} height={180} />
          <customCarousel id="unimpl-carousel" translation={[40, 260]} />
        </group>
      ),
      {
        container,
        hud: { defaultOpen: false },
      }
    );

    await mounted.awaitTransaction();

    const toggleBtn = container.querySelector("[data-rsg-hud-toggle]") as HTMLButtonElement;
    const toggleBadge = container.querySelector("[data-rsg-hud-toggle-badge]") as HTMLElement;
    const diagTabBtn = container.querySelector('[data-rsg-hud-tab="diagnostics"]') as HTMLButtonElement;
    const diagTabBadge = container.querySelector("[data-rsg-hud-diag-tab-badge]") as HTMLElement;

    // 1 unknown-node warning already recorded on initial mount -> badges immediately reflect count=1 even while collapsed.
    expect(toggleBtn.dataset.rsgHudWarningCount).toBe("1");
    expect(toggleBadge.style.display).toBe("inline-flex");
    expect(toggleBadge.textContent).toBe("1");
    expect(diagTabBadge.style.display).toBe("inline-flex");
    expect(diagTabBadge.textContent).toBe("1");

    // Trigger a poster failure and an unsupported singleton request.
    const posterImg = container.querySelector("[data-rsg-poster-img]") as HTMLImageElement;
    posterImg.dispatchEvent(new Event("error"));
    posterImg.dispatchEvent(new Event("error"));

    const rokuGlobal = (
      globalThis as unknown as { roku: { getRuntimeSingletonSync: (name: string) => unknown } }
    ).roku;
    try {
      rokuGlobal.getRuntimeSingletonSync("MissingPlatformBridge");
    } catch {
      // Expected throw from unsupported singleton.
    }

    // Total count = 1 (rowList) + 2 (poster-load) + 1 (unsupported-singleton) = 4 (3 unique).
    expect(toggleBadge.textContent).toBe("4");
    expect(toggleBadge.dataset.rsgHudDiagUniqueCount).toBe("3");
    expect(diagTabBadge.textContent).toBe("4");

    // Open HUD and switch to Diagnostics tab.
    toggleBtn.click();
    diagTabBtn.click();
    expect(mounted.hud!.getActiveTab()).toBe("diagnostics");
    expect(mounted.hud!.getState().activeTab).toBe("diagnostics");

    const allItems = Array.from(container.querySelectorAll("[data-rsg-hud-diag-item]")) as HTMLElement[];
    expect(allItems.length).toBe(3);

    const posterItem = container.querySelector(
      '[data-rsg-hud-diag-category="poster-load"]'
    ) as HTMLElement;
    expect(posterItem.dataset.rsgHudDiagCount).toBe("2");
    expect(posterItem.querySelector("[data-rsg-hud-diag-count-badge]")?.textContent).toBe("×2");

    // Filter by category: Posters -> only poster-load item visible.
    const posterFilterBtn = container.querySelector(
      '[data-rsg-hud-diag-filter="poster-load"]'
    ) as HTMLButtonElement;
    posterFilterBtn.click();
    expect(posterFilterBtn.dataset.rsgHudDiagFilterActive).toBe("true");
    expect(container.querySelectorAll("[data-rsg-hud-diag-item]").length).toBe(1);

    // Filter by Fonts -> empty category state.
    const fontsFilterBtn = container.querySelector(
      '[data-rsg-hud-diag-filter="font-load"]'
    ) as HTMLButtonElement;
    fontsFilterBtn.click();
    expect(container.querySelectorAll("[data-rsg-hud-diag-item]").length).toBe(0);
    expect(container.querySelector("[data-rsg-hud-diag-empty]")?.textContent).toContain(
      "No diagnostics in this category."
    );

    // Filter back to All.
    (container.querySelector('[data-rsg-hud-diag-filter="all"]') as HTMLButtonElement).click();
    expect(container.querySelectorAll("[data-rsg-hud-diag-item]").length).toBe(3);

    // Toggle Log to Console checkbox.
    const consoleToggle = container.querySelector(
      "[data-rsg-hud-diag-console-toggle]"
    ) as HTMLInputElement;
    expect(consoleToggle.checked).toBe(false);
    expect(mounted.host.diagnostics.isConsoleWarningsEnabled()).toBe(false);
    consoleToggle.checked = true;
    consoleToggle.dispatchEvent(new Event("change", { bubbles: true }));
    expect(mounted.host.diagnostics.isConsoleWarningsEnabled()).toBe(true);
    consoleToggle.checked = false;
    consoleToggle.dispatchEvent(new Event("change", { bubbles: true }));
    expect(mounted.host.diagnostics.isConsoleWarningsEnabled()).toBe(false);

    // Click Inspect Node on the broken poster item -> switches to Inspector and selects broken-poster.
    const inspectPosterBtn = container.querySelector(
      '[data-rsg-hud-diag-category="poster-load"] [data-rsg-hud-diag-inspect]'
    ) as HTMLButtonElement;
    expect(inspectPosterBtn).not.toBeNull();
    inspectPosterBtn.click();

    expect(mounted.hud!.getActiveTab()).toBe("inspector");
    expect(mounted.hud!.getSelectedNode()?.props.id).toBe("broken-poster");
    expect((container.querySelector("[data-rsg-hud-props]") as HTMLElement).textContent).toContain(
      "<poster#broken-poster>"
    );

    // Unsupported singleton row has no live SceneGraph node, so it has no Inspect Node button.
    diagTabBtn.click();
    expect(
      container.querySelector(
        '[data-rsg-hud-diag-category="unsupported-singleton"] [data-rsg-hud-diag-inspect]'
      )
    ).toBeNull();

    // Clear button resets diagnostics and hides badges cleanly.
    const clearBtn = container.querySelector("[data-rsg-hud-diag-clear]") as HTMLButtonElement;
    clearBtn.click();
    expect(mounted.host.getDiagnostics()).toEqual([]);
    expect(container.querySelectorAll("[data-rsg-hud-diag-item]").length).toBe(0);
    expect(container.querySelector("[data-rsg-hud-diag-empty]")).not.toBeNull();
    expect(toggleBadge.style.display).toBe("none");
    expect(diagTabBadge.style.display).toBe("none");
    expect(toggleBtn.dataset.rsgHudWarningCount).toBeUndefined();

    // Clean disposal: listeners do not fire after mounted.dispose().
    const listenerSpy = vi.fn();
    mounted.host.onDiagnosticsChange(listenerSpy);
    mounted.dispose();

    try {
      rokuGlobal.getRuntimeSingletonSync("AfterDisposeSingleton");
    } catch {
      // Expected throw.
    }
    mounted.host.recordDiagnostic({
      category: "unknown-node",
      tag: "postDisposeTag",
      message: "Should not notify after dispose",
    });
    expect(listenerSpy).not.toHaveBeenCalled();

    // Verify diagnostics tab persists across HMR remounts.
    const hotData: Record<string, unknown> = {};
    let disposeCb: ((data: Record<string, unknown>) => void) | null = null;
    const hot: HmrHotContext = {
      data: hotData,
      dispose: (cb) => {
        disposeCb = cb;
      },
    };
    const hmrContainer = document.createElement("div");
    document.body.appendChild(hmrContainer);
    const first = mountRsgAppWithHmr(() => <group id="hmr-diag" />, {
      container: hmrContainer,
      hud: { defaultOpen: true },
      hot,
    });
    await first.awaitTransaction();
    first.hud!.setActiveTab("diagnostics");
    disposeCb!(hotData);

    const second = mountRsgAppWithHmr(() => <group id="hmr-diag" />, {
      container: hmrContainer,
      hud: true,
      hot,
    });
    await second.awaitTransaction();
    expect(second.hud!.getActiveTab()).toBe("diagnostics");
    second.dispose();
  });
});
