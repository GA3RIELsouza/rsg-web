import { RemoteKey, type RemoteKeyEvent } from "@roku-sdk/interfaces";
import { createEffect, createSignal, Show } from "@roku-sdk/solid";
import { createKeyboardFocusBridge } from "@rsg-web/core";
import {
  cleanupRsg,
  findAllByRsgText,
  findByRsgId,
  findByRsgText,
  pressRemoteKey,
  queryAllByRsgText,
  queryByRsgId,
  queryByRsgText,
  renderRsg,
  waitForTransaction,
} from "@rsg-web/core/testing";
import { afterEach, describe, expect, it } from "vitest";

describe("@rsg-web/core/testing", () => {
  afterEach(() => {
    cleanupRsg();
  });

  it("renders a zero-arg component, queries by ID/text, and cleans up auto-created containers", async () => {
    const view = await renderRsg(() => (
      <group id="root">
        <label id="heading" text="Welcome to RSG" />
        <simpleLabel id="subhead" text="Subtitle Copy" />
        <label id="special:id[0]" text='Special "quoted" node' />
      </group>
    ));

    expect(view.container.parentNode).toBe(document.body);
    expect(view.findById("heading")).toBe(findByRsgId(view, "heading"));
    expect(findByRsgId(view.mounted, "subhead").dataset.rsgNode).toBe("simpleLabel");
    expect(findByRsgId(view.container, "special:id[0]").dataset.rsgId).toBe("special:id[0]");
    expect(queryByRsgId(view, "does-not-exist")).toBeNull();
    expect(view.queryById("does-not-exist")).toBeNull();

    expect(() => findByRsgId(view, "missing-node")).toThrow(
      /Unable to find RSG node with data-rsg-id="missing-node".*Available IDs:.*"heading".*"special:id\[0\]"/
    );

    const heading = view.findByText("Welcome");
    expect(heading.dataset.rsgNode).toBe("label");
    expect(heading.dataset.rsgId).toBe("heading");
    expect(findByRsgText(view, "Welcome to RSG", { exact: true })).toBe(heading);
    expect(queryByRsgText(view, "Welcome", { exact: true })).toBeNull();
    expect(findByRsgText(view, /^Subtitle/i).dataset.rsgId).toBe("subhead");

    cleanupRsg();
    expect(view.container.parentNode).toBeNull();
    expect(document.body.querySelector("[data-rsg-stage]")).toBeNull();
  });

  it("supports label, multiStyleLabel, scrollingLabel, scrollableText, dialog text, and hidden filtering", async () => {
    const [showDialog, setShowDialog] = createSignal(false);

    const view = await renderRsg(() => (
      <group id="text-suite">
        <label id="plain-label" text="Catalog Item Alpha" />
        <multiStyleLabel
          id="styled-label"
          text="Featured <badge>4K HDR</badge> Stream"
          drawingStyles={{
            badge: { color: "0x38BDF8FF", fontSize: 24 },
          }}
        />
        <scrollingLabel id="marquee-label" text="Catalog Item Beta Marquee" maxWidth={400} repeatCount={0} />
        <scrollableText
          id="long-text"
          width={360}
          height={140}
          text="Episode synopsis paragraph covering orbital telescope research."
        />
        <group id="hidden-group" visible={false}>
          <label id="hidden-label" text="Secret Panel Text" />
        </group>
        <Show when={showDialog()}>
          <modal
            id="confirm-modal"
            mounted={true}
            open={true}
            dialog={
              <standardDialogExt
                id="confirm-dialog"
                title="Confirm Playback"
                message="Start from the beginning?"
                buttons={["Resume", "Restart"]}
              />
            }
          />
        </Show>
      </group>
    ));

    const multi = view.findByText("Featured 4K HDR Stream");
    expect(multi.dataset.rsgNode).toBe("multiStyleLabel");
    expect(multi.dataset.rsgId).toBe("styled-label");

    const marquee = view.findByText(/Beta Marquee$/);
    expect(marquee.dataset.rsgNode).toBe("scrollingLabel");
    expect(marquee.dataset.rsgId).toBe("marquee-label");

    const scrollable = view.findByText("orbital telescope");
    expect(scrollable.dataset.rsgNode).toBe("scrollableText");
    expect(scrollable.dataset.rsgId).toBe("long-text");

    // Multiple matches throw in findByText / queryByText and succeed in findAllByText.
    const catalogMatches = view.findAllByText("Catalog Item");
    expect(catalogMatches.map((el) => el.dataset.rsgId)).toEqual(["plain-label", "marquee-label"]);
    expect(() => view.findByText("Catalog Item")).toThrow(/Found 2 RSG text elements/);
    expect(() => view.queryByText("Catalog Item")).toThrow(/Found 2 RSG text elements/);

    // Hidden nodes are excluded by default unless includeHidden: true is passed.
    expect(view.queryByText("Secret Panel Text")).toBeNull();
    expect(view.findByText("Secret Panel Text", { includeHidden: true }).dataset.rsgId).toBe(
      "hidden-label"
    );

    // Non-matching findAllByText / findByText throws helpful snippets.
    expect(queryAllByRsgText(view, "Nonexistent Copy")).toEqual([]);
    expect(() => findAllByRsgText(view, "Nonexistent Copy")).toThrow(
      /Unable to find RSG text matching "Nonexistent Copy".*Catalog Item Alpha/
    );
    expect(() => view.findByText("Nonexistent Copy")).toThrow(
      /Unable to find RSG text matching "Nonexistent Copy"/
    );

    // Dialog overlays pause focusActive and expose title/body/button text cleanly.
    expect(view.focusActive()).toBe(true);
    setShowDialog(true);
    await waitForTransaction(view);

    expect(view.focusActive()).toBe(false);
    expect(view.findByText("Confirm Playback").dataset.rsgDialogTitle).toBe("");
    expect(view.findByText("Start from the beginning?").textContent).toBe(
      "Start from the beginning?"
    );
    expect(view.findByText("Restart").dataset.rsgDialogButton).toBe("1");

    const blocked = await pressRemoteKey(view, RemoteKey.Right);
    expect(blocked).toEqual({ handledDown: false, handledUp: false, handled: false });

    setShowDialog(false);
    await view.waitForTransaction();
    expect(view.focusActive()).toBe(true);
  });

  it("supports focus-wired render functions, pressRemoteKey modes, handledKeys gating, and getFocusedNode", async () => {
    const events: RemoteKeyEvent[] = [];

    const view = await renderRsg((ctx) => {
      const [index, setIndex] = createSignal(0);

      ctx.setHandledKeys({
        [RemoteKey.Left]: true,
        [RemoteKey.Right]: true,
        [RemoteKey.Select]: true,
      });

      createEffect(() => {
        const ev = ctx.keyEvent();
        if (!ev) {
          return;
        }
        events.push(ev);
        if (ev.press && ev.key === RemoteKey.Right) {
          setIndex((i) => Math.min(2, i + 1));
        } else if (ev.press && ev.key === RemoteKey.Left) {
          setIndex((i) => Math.max(0, i - 1));
        }
      });

      return (
        <group id="focus-root">
          <rectangle id="tile-0" gainFocus={index() === 0} width={200} height={100} />
          <rectangle id="tile-1" gainFocus={index() === 1} width={200} height={100} />
          <rectangle id="tile-2" gainFocus={index() === 2} width={200} height={100} />
          <label id="active-idx" text={`Index: ${index()}`} />
        </group>
      );
    });

    expect(view.getFocusedNode()?.props.id).toBe("tile-0");
    expect(view.findById("active-idx").textContent).toBe("Index: 0");

    // Tap dispatches press: true then press: false and awaits transaction settlement.
    const tapResult = await view.pressKey(RemoteKey.Right);
    expect(tapResult).toEqual({ handledDown: true, handledUp: true, handled: true });
    expect(view.findById("active-idx").textContent).toBe("Index: 1");
    expect(view.getFocusedNode()?.props.id).toBe("tile-1");

    // Down-only and up-only modes.
    const downRes = await pressRemoteKey(view, RemoteKey.Right, { press: "down" });
    expect(downRes).toEqual({ handledDown: true, handledUp: false, handled: true });
    expect(view.findById("active-idx").textContent).toBe("Index: 2");

    const upRes = await pressRemoteKey(view, RemoteKey.Right, { press: "up" });
    expect(upRes).toEqual({ handledDown: false, handledUp: true, handled: true });
    expect(view.findById("active-idx").textContent).toBe("Index: 2");

    // Unhandled keys are gated by handledKeys.
    const unhandled = await pressRemoteKey(view, RemoteKey.Info);
    expect(unhandled).toEqual({ handledDown: false, handledUp: false, handled: false });

    // focusActive=false blocks key dispatch.
    view.setFocusActive(false);
    const inactive = await pressRemoteKey(view, RemoteKey.Left);
    expect(inactive).toEqual({ handledDown: false, handledUp: false, handled: false });
    expect(view.findById("active-idx").textContent).toBe("Index: 2");

    expect(events).toEqual([
      { key: RemoteKey.Right, press: true },
      { key: RemoteKey.Right, press: false },
      { key: RemoteKey.Right, press: true },
      { key: RemoteKey.Right, press: false },
    ]);
  });

  it("supports bare KeyboardFocusBridge targets and reactive signal updates with waitForTransaction", async () => {
    const received: RemoteKeyEvent[] = [];
    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => received.push(ev),
    });

    let customAwaitCalls = 0;
    const res = await pressRemoteKey(bridge, RemoteKey.Select, {
      awaitTransaction: async () => {
        customAwaitCalls++;
      },
    });
    expect(res).toEqual({ handledDown: true, handledUp: true, handled: true });
    expect(customAwaitCalls).toBe(1);
    expect(received).toEqual([
      { key: RemoteKey.Select, press: true },
      { key: RemoteKey.Select, press: false },
    ]);

    const [count, setCount] = createSignal(1);
    const view = await renderRsg(() => <label id="counter" text={`Count: ${count()}`} />);
    expect(view.findByText("Count: 1").dataset.rsgId).toBe("counter");

    setCount(42);
    await waitForTransaction(view.mounted, { ticks: 2 });
    expect(view.findByText("Count: 42").dataset.rsgId).toBe("counter");
  });

  it("excludes HUD labels from stage queries and lets render errors throw by default", async () => {
    const view = await renderRsg(
      () => (
        <group id="main">
          <label id="app-title" text="App Content" />
        </group>
      ),
      { hud: { defaultOpen: true } }
    );

    // HUD renders "Inspector" / "Focus" / "Registry" tabs, which must not leak into stage text queries.
    expect(view.hud).toBeDefined();
    expect(queryByRsgText(view.container, "Inspector")).toBeNull();
    expect(view.findByText("App Content").dataset.rsgId).toBe("app-title");
    view.unmount();

    // errorOverlay defaults to false in renderRsg so render crashes fail Vitest cleanly.
    const ThrowingApp = () => {
      throw new Error("Intentional render failure");
    };

    await expect(renderRsg(() => ThrowingApp())).rejects.toThrow("Intentional render failure");
    // Auto-created container is cleaned up even when initial render throws.
    expect(document.body.children.length).toBe(0);
  });

  it("preserves a caller-provided container on unmount", async () => {
    const customContainer = document.createElement("section");
    document.body.appendChild(customContainer);

    const view = await renderRsg(() => <label id="inside" text="Custom Root" />, {
      container: customContainer,
    });

    expect(view.container).toBe(customContainer);
    expect(view.findByText("Custom Root").dataset.rsgId).toBe("inside");

    view.unmount();
    expect(customContainer.parentNode).toBe(document.body);
    expect(customContainer.querySelector("[data-rsg-stage]")).toBeNull();
    customContainer.remove();
  });
});
