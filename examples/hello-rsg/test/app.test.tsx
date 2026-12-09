import { RemoteKey, type RemoteKeyEvent } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { createKeyboardFocusBridge, mountRsgApp } from "@rsg-web/core";
import { cleanupRsg, pressRemoteKey, renderRsg } from "@rsg-web/core/testing";
import { afterEach, describe, expect, it } from "vitest";

import { App } from "../src/App";

describe("examples/hello-rsg", () => {
  afterEach(() => {
    cleanupRsg();
    document.body.innerHTML = "";
  });

  it("mounts real @roku-sdk components and navigates with keyboard D-pad events", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);
    let handledKeys: Record<string, boolean> | undefined;

    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => setKeyEvent(ev),
      getHandledKeys: () => handledKeys,
    });

    const mounted = mountRsgApp(
      () => (
        <App
          keyEvent={keyEvent()}
          focusActive={true}
          setHandledKeys={(keys) => {
            handledKeys = keys;
          }}
        />
      ),
      { container }
    );

    await mounted.awaitTransaction();

    const status = container.querySelector('[data-rsg-id="status"]') as HTMLElement;
    expect(status).not.toBeNull();
    expect(status.textContent).toBe("Last selected: None");

    const homeCard = container.querySelector('[data-rsg-id="card-home"]') as HTMLElement;
    expect(homeCard.textContent).toContain("[ Home ]");
    // LayoutGroup centers 3 cards (480px each + 60px gaps = 1560px) around x = 0: [-780, -240, 300].
    expect(homeCard.style.transform).toContain("translate(-780px, -140px)");

    bridge.dispatchKey(RemoteKey.Right, true);
    bridge.dispatchKey(RemoteKey.Right, false);
    await mounted.awaitTransaction();

    const browseCard = container.querySelector('[data-rsg-id="card-browse"]') as HTMLElement;
    expect(browseCard.textContent).toContain("[ Browse ]");
    expect(browseCard.style.transform).toContain("translate(-240px, -140px)");

    bridge.dispatchKey(RemoteKey.Select, true);
    bridge.dispatchKey(RemoteKey.Select, false);
    await mounted.awaitTransaction();

    expect(status.textContent).toBe("Last selected: Browse");

    mounted.dispose();
  });

  it("drives @roku-sdk/navigation focus via the HUD virtual remote", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);
    let handledKeys: Record<string, boolean> | undefined;

    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => setKeyEvent(ev),
      getHandledKeys: () => handledKeys,
    });

    const mounted = mountRsgApp(
      () => (
        <App
          keyEvent={keyEvent()}
          focusActive={true}
          setHandledKeys={(keys) => {
            handledKeys = keys;
          }}
        />
      ),
      { container, hud: { focusBridge: bridge, defaultOpen: true } }
    );

    await mounted.awaitTransaction();

    const rightBtn = container.querySelector(
      `[data-rsg-hud-key="${RemoteKey.Right}"]`
    ) as HTMLButtonElement;
    const okBtn = container.querySelector(
      `[data-rsg-hud-key="${RemoteKey.Select}"]`
    ) as HTMLButtonElement;

    rightBtn.click();
    await mounted.awaitTransaction();
    rightBtn.click();
    await mounted.awaitTransaction();
    okBtn.click();
    await mounted.awaitTransaction();

    const status = container.querySelector('[data-rsg-id="status"]') as HTMLElement;
    expect(status.textContent).toBe("Last selected: Settings");

    mounted.dispose();
  });

  it("navigates RootFocusBoundary with zero boilerplate using @rsg-web/core/testing", async () => {
    const view = await renderRsg((ctx) => (
      <App
        keyEvent={ctx.keyEvent()}
        focusActive={ctx.focusActive()}
        setHandledKeys={ctx.setHandledKeys}
      />
    ));

    expect(view.findById("status").textContent).toBe("Last selected: None");
    expect(view.findByText("[ Home ]").dataset.rsgNode).toBe("label");

    await pressRemoteKey(view, RemoteKey.Right);
    expect(view.findByText("[ Browse ]").dataset.rsgNode).toBe("label");
    expect(view.findById("card-browse").textContent).toContain("[ Browse ]");

    await view.pressKey(RemoteKey.Select);
    expect(view.findByText("Last selected: Browse").dataset.rsgId).toBe("status");
  });
});
