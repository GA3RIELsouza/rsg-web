import { RemoteKey, type RemoteKeyEvent } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { createKeyboardFocusBridge, mountRsgApp } from "@rsg-web/core";
import { afterEach, describe, expect, it } from "vitest";

import { App } from "../src/App";

describe("examples/hello-rsg", () => {
  afterEach(() => {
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

    bridge.dispatchKey(RemoteKey.Right, true);
    bridge.dispatchKey(RemoteKey.Right, false);
    await mounted.awaitTransaction();

    const browseCard = container.querySelector('[data-rsg-id="card-browse"]') as HTMLElement;
    expect(browseCard.textContent).toContain("[ Browse ]");

    bridge.dispatchKey(RemoteKey.Select, true);
    bridge.dispatchKey(RemoteKey.Select, false);
    await mounted.awaitTransaction();

    expect(status.textContent).toBe("Last selected: Browse");

    mounted.dispose();
  });
});
