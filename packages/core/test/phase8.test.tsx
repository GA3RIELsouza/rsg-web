import { RemoteKey, type RemoteKeyEvent } from "@roku-sdk/interfaces";
import { createSignal } from "@roku-sdk/solid";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createKeyboardFocusBridge,
  getRuntimeRegistry,
  installRuntimeShims,
  mountRsgApp,
  mountRsgAppWithHmr,
  type HmrHotContext,
  type KeyboardBridgeEventRecord,
} from "../src/index";

describe("Phase 8 — Dev HUD Debugging Suite & Keyboard Bridge Input Safety", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    try {
      globalThis.localStorage?.clear();
    } catch {
      // Ignore environments without localStorage.
    }
    installRuntimeShims();
    vi.restoreAllMocks();
  });

  it("ignores editable targets by default in createKeyboardFocusBridge, supports opt-out, and emits structured onKeyAttempt records", () => {
    let focusActive = true;
    let handledKeys: Record<string, boolean> | undefined = undefined;
    const received: RemoteKeyEvent[] = [];
    const attempts: KeyboardBridgeEventRecord[] = [];

    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => received.push(ev),
      isFocusActive: () => focusActive,
      getHandledKeys: () => handledKeys,
      keyMap: { x: RemoteKey.Fwd },
    });
    const unsubscribeAttempts = bridge.onKeyAttempt((entry) => attempts.push(entry));
    const detach = bridge.attach(window);

    expect(bridge.getFocusActive()).toBe(true);
    expect(bridge.getHandledKeys()).toBeUndefined();
    expect(bridge.getKeyMap().x).toBe(RemoteKey.Fwd);
    expect(bridge.getKeyMap().ArrowRight).toBe(RemoteKey.Right);

    // 1. Editable controls: <input>, <textarea>, <select>, [contenteditable], and descendant inside contenteditable.
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const select = document.createElement("select");
    const ceHost = document.createElement("div");
    ceHost.setAttribute("contenteditable", "true");
    const ceChild = document.createElement("span");
    ceHost.appendChild(ceChild);
    const ceDisabled = document.createElement("div");
    ceDisabled.setAttribute("contenteditable", "false");
    ceHost.appendChild(ceDisabled);
    document.body.append(input, textarea, select, ceHost);

    for (const el of [input, textarea, select, ceHost, ceChild]) {
      const ev = new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(false);
    }

    // Active element fallback when event is dispatched directly on window.
    input.focus();
    const winEv = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(winEv);
    expect(winEv.defaultPrevented).toBe(false);
    expect(received).toEqual([]);
    expect(attempts).toEqual([]);
    input.blur();

    // Non-editable child with contenteditable="false" still dispatches normally.
    const allowedEv = new KeyboardEvent("keydown", {
      key: "ArrowRight",
      bubbles: true,
      cancelable: true,
    });
    ceDisabled.dispatchEvent(allowedEv);
    expect(allowedEv.defaultPrevented).toBe(true);
    expect(received).toEqual([{ key: RemoteKey.Right, press: true }]);
    expect(attempts[attempts.length - 1]).toMatchObject({
      key: RemoteKey.Right,
      press: true,
      source: "keyboard",
      outcome: "handled",
    });

    // 2. Programmatic dispatch + blocked_focus_inactive + unhandled_key outcomes.
    focusActive = false;
    expect(bridge.getFocusActive()).toBe(false);
    expect(bridge.dispatchKey(RemoteKey.Select, true)).toBe(false);
    expect(attempts[attempts.length - 1]).toMatchObject({
      key: RemoteKey.Select,
      press: true,
      source: "programmatic",
      outcome: "blocked_focus_inactive",
    });

    focusActive = true;
    handledKeys = { [RemoteKey.Up]: true, [RemoteKey.Down]: false };
    expect(bridge.getHandledKeys()).toEqual({
      [RemoteKey.Up]: true,
      [RemoteKey.Down]: false,
    });
    expect(bridge.dispatchKey(RemoteKey.Down, true)).toBe(false);
    expect(attempts[attempts.length - 1]).toMatchObject({
      key: RemoteKey.Down,
      press: true,
      source: "programmatic",
      outcome: "unhandled_key",
    });

    expect(bridge.dispatchKey(RemoteKey.Up, true)).toBe(true);
    expect(attempts[attempts.length - 1]).toMatchObject({
      key: RemoteKey.Up,
      press: true,
      source: "programmatic",
      outcome: "handled",
    });

    unsubscribeAttempts();
    detach();

    // 3. Opt-out ignoreEditableTargets: false allows editable targets to trigger remote keys.
    const optOutReceived: RemoteKeyEvent[] = [];
    const optOutBridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => optOutReceived.push(ev),
      ignoreEditableTargets: false,
    });
    const detachOptOut = optOutBridge.attach(window);
    const optOutEv = new KeyboardEvent("keydown", {
      key: "ArrowLeft",
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(optOutEv);
    expect(optOutEv.defaultPrevented).toBe(true);
    expect(optOutReceived).toEqual([{ key: RemoteKey.Left, press: true }]);
    detachOptOut();
  });

  it("renders Focus & Input Debugger panel with live focusActive, handledKeys, clickable ancestor chain, key event stream, and tab state persistence", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const [focusActive, setFocusActive] = createSignal(true);
    let handledKeys: Record<string, boolean> | undefined = undefined;

    const bridge = createKeyboardFocusBridge({
      onKeyEvent: () => {},
      isFocusActive: () => focusActive(),
      getHandledKeys: () => handledKeys,
    });

    const mounted = mountRsgApp(
      () => (
        <group id="scene-root">
          <layoutGroup id="nav-container" layoutDirection="horiz">
            <group id="nav-tile" gainFocus={true}>
              <rectangle id="tile-bg" width={200} height={100} color="0x1E293BFF" />
            </group>
          </layoutGroup>
        </group>
      ),
      {
        container,
        hud: { focusBridge: bridge, defaultOpen: true },
      }
    );

    await mounted.awaitTransaction();

    // Default active tab is Inspector and getState() stays backward-compatible without activeTab.
    expect(mounted.hud!.getActiveTab()).toBe("inspector");
    expect(mounted.hud!.getState().activeTab).toBeUndefined();

    // Switch to Focus tab via UI tab button.
    const focusTabBtn = container.querySelector('[data-rsg-hud-tab="focus"]') as HTMLButtonElement;
    focusTabBtn.click();
    expect(mounted.hud!.getActiveTab()).toBe("focus");
    expect(focusTabBtn.dataset.rsgHudTabActive).toBe("true");
    expect(mounted.hud!.getState().activeTab).toBe("focus");

    // Verify focusActive badge and unrestricted handledKeys.
    const focusBadge = container.querySelector("[data-rsg-hud-focus-active]") as HTMLElement;
    expect(focusBadge.dataset.rsgHudFocusActive).toBe("true");
    expect(focusBadge.textContent).toBe("Active");

    const handledBox = container.querySelector("[data-rsg-hud-handled-keys]") as HTMLElement;
    expect(handledBox.textContent).toContain("All keys allowed (unrestricted)");

    // Dispatch keys across all 3 outcomes and verify live stream + badges update.
    bridge.dispatchKey(RemoteKey.Right, true);

    handledKeys = { [RemoteKey.Right]: true, [RemoteKey.Back]: false };
    bridge.dispatchKey(RemoteKey.Back, true);

    setFocusActive(false);
    bridge.dispatchKey(RemoteKey.Select, true);

    expect(focusBadge.dataset.rsgHudFocusActive).toBe("false");
    expect(focusBadge.textContent).toContain("Paused");
    expect(
      handledBox
        .querySelector(`[data-rsg-hud-handled-key="${RemoteKey.Right}"]`)
        ?.getAttribute("data-rsg-hud-handled-allowed")
    ).toBe("true");
    expect(
      handledBox
        .querySelector(`[data-rsg-hud-handled-key="${RemoteKey.Back}"]`)
        ?.getAttribute("data-rsg-hud-handled-allowed")
    ).toBe("false");

    const logRows = Array.from(container.querySelectorAll("[data-rsg-hud-key-event]")) as HTMLElement[];
    expect(logRows.length).toBe(3);
    // Newest first: Select (blocked), Back (unhandled), Right (handled).
    expect(logRows[0].dataset.rsgHudKeyName).toBe(RemoteKey.Select);
    expect(logRows[0].dataset.rsgHudKeyOutcome).toBe("blocked_focus_inactive");
    expect(logRows[1].dataset.rsgHudKeyName).toBe(RemoteKey.Back);
    expect(logRows[1].dataset.rsgHudKeyOutcome).toBe("unhandled_key");
    expect(logRows[2].dataset.rsgHudKeyName).toBe(RemoteKey.Right);
    expect(logRows[2].dataset.rsgHudKeyOutcome).toBe("handled");

    // Clear log resets key event stream.
    const clearBtn = container.querySelector("[data-rsg-hud-key-log-clear]") as HTMLButtonElement;
    clearBtn.click();
    expect(container.querySelectorAll("[data-rsg-hud-key-event]").length).toBe(0);
    expect(container.querySelector("[data-rsg-hud-key-log-empty]")).not.toBeNull();

    // Verify ring buffer caps at 50 entries.
    setFocusActive(true);
    handledKeys = undefined;
    for (let i = 0; i < 60; i++) {
      bridge.dispatchKey(RemoteKey.Up, true);
    }
    expect(container.querySelectorAll("[data-rsg-hud-key-event]").length).toBe(50);
    clearBtn.click();
    expect(container.querySelectorAll("[data-rsg-hud-key-event]").length).toBe(0);

    // Verify Focused Ancestor Chain walks from anchor -> scene-root -> nav-container -> nav-tile.
    const crumbs = Array.from(container.querySelectorAll("[data-rsg-hud-focus-crumb]")) as HTMLButtonElement[];
    expect(crumbs.map((c) => c.textContent)).toEqual([
      "anchor",
      "group#scene-root",
      "layoutGroup#nav-container",
      "group#nav-tile",
    ]);

    // Clicking a breadcrumb selects that node and switches to Inspector tab.
    crumbs[2].click();
    expect(mounted.hud!.getActiveTab()).toBe("inspector");
    expect(mounted.hud!.getSelectedNode()?.props.id).toBe("nav-container");
    expect((container.querySelector("[data-rsg-hud-props]") as HTMLElement).textContent).toContain(
      "<layoutGroup#nav-container>"
    );

    mounted.dispose();

    // Verify activeTab restores across HMR cycles.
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
    const first = mountRsgAppWithHmr(() => <group id="hmr-tab" />, {
      container: hmrContainer,
      hud: { defaultOpen: true },
      hot,
    });
    await first.awaitTransaction();
    first.hud!.setActiveTab("registry");
    disposeCb!(hotData);

    const second = mountRsgAppWithHmr(() => <group id="hmr-tab" />, {
      container: hmrContainer,
      hud: true,
      hot,
    });
    await second.awaitTransaction();
    expect(second.hud!.getActiveTab()).toBe("registry");
    second.dispose();
  });

  it("manages Registry entries in the Registry Inspector tab without leaking typed keys to focusBridge", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const leakedKeys: RemoteKeyEvent[] = [];
    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (ev) => leakedKeys.push(ev),
    });
    const detachBridge = bridge.attach(window);

    const mounted = mountRsgApp(() => <group id="reg-scene" />, {
      container,
      hud: { focusBridge: bridge, defaultOpen: true },
    });
    await mounted.awaitTransaction();

    const registry = getRuntimeRegistry();
    expect(registry).not.toBeNull();
    registry!.create("auth").write("token", "initial-tok");
    registry!.create("prefs").write("theme", "dark");

    // Switch to Registry tab.
    const regTabBtn = container.querySelector('[data-rsg-hud-tab="registry"]') as HTMLButtonElement;
    regTabBtn.click();
    expect(mounted.hud!.getActiveTab()).toBe("registry");

    // Lists both sections and their keys.
    expect(container.querySelector('[data-rsg-hud-registry-section="auth"]')).not.toBeNull();
    expect(container.querySelector('[data-rsg-hud-registry-section="prefs"]')).not.toBeNull();

    // Live-edit existing value inline and verify typing remote keys does not leak to focusBridge.
    const tokenInput = container.querySelector(
      '[data-rsg-hud-registry-value-input][data-rsg-hud-registry-key="token"]'
    ) as HTMLInputElement;
    expect(tokenInput.value).toBe("initial-tok");

    tokenInput.focus();
    for (const key of ["ArrowRight", "Enter", "Backspace", "o", " "]) {
      tokenInput.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }
    expect(leakedKeys).toEqual([]);

    tokenInput.value = "updated-tok";
    tokenInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(registry!.get("auth").read("token")).toBe("updated-tok");

    // Add a new entry via the form.
    const addSection = container.querySelector("[data-rsg-hud-registry-add-section]") as HTMLInputElement;
    const addKey = container.querySelector("[data-rsg-hud-registry-add-key]") as HTMLInputElement;
    const addValue = container.querySelector("[data-rsg-hud-registry-add-value]") as HTMLInputElement;
    const addForm = container.querySelector("[data-rsg-hud-registry-add-form]") as HTMLFormElement;

    addSection.value = "playback";
    addKey.value = "resumePos";
    addValue.value = "142";
    addForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    expect(registry!.get("playback").read("resumePos")).toBe("142");
    expect(container.querySelector('[data-rsg-hud-registry-section="playback"]')).not.toBeNull();

    // Delete individual key.
    const delTokenBtn = container.querySelector(
      '[data-rsg-hud-registry-delete-key="token"][data-rsg-hud-registry-section-name="auth"]'
    ) as HTMLButtonElement;
    delTokenBtn.click();
    expect(registry!.get("auth").read("token")).toBeNull();

    // Clear individual section.
    const clearPrefsBtn = container.querySelector(
      '[data-rsg-hud-registry-clear-section="prefs"]'
    ) as HTMLButtonElement;
    clearPrefsBtn.click();
    expect(registry!.getSectionList().map((s) => s.name)).not.toContain("prefs");

    // Refresh reflects external writes.
    registry!.create("external").write("flag", "on");
    (container.querySelector("[data-rsg-hud-registry-refresh]") as HTMLButtonElement).click();
    expect(container.querySelector('[data-rsg-hud-registry-section="external"]')).not.toBeNull();

    // Clear all removes every section and renders empty state.
    (container.querySelector("[data-rsg-hud-registry-clear-all]") as HTMLButtonElement).click();
    expect(registry!.getSectionList()).toEqual([]);
    expect(container.querySelector("[data-rsg-hud-registry-empty]")?.textContent).toContain(
      "No registry entries stored."
    );

    detachBridge();
    mounted.dispose();
  });

  it("upgrades Node Inspector with runtimeFields, live tree search/filter, toggle visible, copy node path, and shortcut cheat sheet", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const bridge = createKeyboardFocusBridge({
      onKeyEvent: () => {},
      keyMap: { m: RemoteKey.Fwd },
    });

    const mounted = mountRsgApp(
      () => (
        <group id="root-scene">
          <layoutGroup layoutDirection="vert">
            <label id="title" text="Featured Episode" width={400} height={48} />
            <poster id="hero-poster" uri="pkg:/images/hero.png" width={320} height={180} />
            <video id="main-player" width={1280} height={720} />
          </layoutGroup>
        </group>
      ),
      {
        container,
        hud: { focusBridge: bridge, defaultOpen: true },
      }
    );

    await mounted.awaitTransaction();

    // 1. Verify runtimeFields display for Poster and Video.
    const posterNode = mounted.host.findNodeById("hero-poster")!;
    mounted.host.dispatchFieldChange(posterNode.ref, "loadStatus", "ready");
    mounted.host.dispatchFieldChange(posterNode.ref, "bitmapWidth", 320);
    mounted.host.dispatchFieldChange(posterNode.ref, "bitmapHeight", 180);

    const videoNode = mounted.host.findNodeById("main-player")!;
    mounted.host.dispatchFieldChange(videoNode.ref, "state", "playing");
    mounted.host.dispatchFieldChange(videoNode.ref, "position", 42.5);
    mounted.host.dispatchFieldChange(videoNode.ref, "duration", 120);

    mounted.hud!.selectNode(posterNode);
    const propsBox = container.querySelector("[data-rsg-hud-props]") as HTMLElement;
    expect(propsBox.dataset.rsgHudHasRuntimeFields).toBe("true");
    expect(propsBox.textContent).toContain("Runtime Fields:");
    expect(propsBox.textContent).toContain('loadStatus: "ready"');
    expect(propsBox.textContent).toContain("bitmapWidth: 320");
    expect(propsBox.textContent).toContain("bitmapHeight: 180");

    mounted.hud!.selectNode(videoNode);
    expect(propsBox.textContent).toContain("Runtime Fields:");
    expect(propsBox.textContent).toContain('state: "playing"');
    expect(propsBox.textContent).toContain("position: 42.5");
    expect(propsBox.textContent).toContain("duration: 120");

    // 2. Verify live tree search by text, id, and tag (keeping ancestor chain visible).
    const searchInput = container.querySelector("[data-rsg-hud-tree-search]") as HTMLInputElement;
    const matchCount = container.querySelector("[data-rsg-hud-tree-match-count]") as HTMLElement;
    const clearSearchBtn = container.querySelector("[data-rsg-hud-tree-search-clear]") as HTMLButtonElement;

    // Filter by label text ("episode" case-insensitive) -> keeps root-scene > layoutGroup > label#title.
    searchInput.value = "episode";
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(matchCount.textContent).toBe("1 match");
    const visibleAfterTextFilter = Array.from(
      container.querySelectorAll("[data-rsg-hud-node]")
    ).map((el) => `${el.getAttribute("data-rsg-hud-node-tag")}${el.getAttribute("data-rsg-hud-node-id") ? `#${el.getAttribute("data-rsg-hud-node-id")}` : ""}`);
    expect(visibleAfterTextFilter).toEqual(["group#root-scene", "layoutGroup", "label#title"]);

    // Filter by tag ("poster").
    searchInput.value = "poster";
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(matchCount.textContent).toBe("1 match");
    expect(container.querySelector('[data-rsg-hud-node-id="hero-poster"]')).not.toBeNull();
    expect(container.querySelector('[data-rsg-hud-node-id="title"]')).toBeNull();

    // Non-matching filter renders empty state.
    searchInput.value = "does-not-exist";
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(matchCount.textContent).toBe("0 matches");
    expect(container.querySelector("[data-rsg-hud-tree-empty]")).not.toBeNull();

    // Clear restores all nodes.
    clearSearchBtn.click();
    expect(container.querySelector('[data-rsg-hud-node-id="title"]')).not.toBeNull();
    expect(container.querySelector('[data-rsg-hud-node-id="hero-poster"]')).not.toBeNull();
    expect(container.querySelector('[data-rsg-hud-node-id="main-player"]')).not.toBeNull();

    // 3. Quick actions: Copy Node Path and Toggle Visible.
    const titleNode = mounted.host.findNodeById("title")!;
    mounted.hud!.selectNode(titleNode);

    const copyBtn = container.querySelector("[data-rsg-hud-action-copy-path]") as HTMLButtonElement;
    copyBtn.click();
    const expectedPath = "anchor > group#root-scene > layoutGroup[0] > label#title";
    expect(copyBtn.dataset.rsgHudLastCopiedPath).toBe(expectedPath);
    expect(copyBtn.textContent).toBe("Copied");
    expect(writeText).toHaveBeenCalledWith(expectedPath);

    const toggleVisBtn = container.querySelector(
      "[data-rsg-hud-action-toggle-visible]"
    ) as HTMLButtonElement;
    const titleEl = container.querySelector('[data-rsg-id="title"]') as HTMLElement;
    expect(titleEl.dataset.rsgVisible).toBeUndefined();

    toggleVisBtn.click();
    expect(titleNode.props.visible).toBe(false);
    expect(titleEl.dataset.rsgVisible).toBe("false");
    expect(toggleVisBtn.dataset.rsgHudNodeVisible).toBe("false");

    toggleVisBtn.click();
    expect(titleNode.props.visible).toBe(true);
    expect(titleEl.dataset.rsgVisible).toBeUndefined();
    expect(toggleVisBtn.dataset.rsgHudNodeVisible).toBe("true");

    // 4. Collapsible Keyboard Shortcuts cheat sheet.
    const shortcutsToggle = container.querySelector(
      "[data-rsg-hud-shortcuts-toggle]"
    ) as HTMLButtonElement;
    const shortcutsList = container.querySelector("[data-rsg-hud-shortcuts-list]") as HTMLElement;
    expect(shortcutsToggle.getAttribute("aria-expanded")).toBe("false");
    expect(shortcutsList.style.display).toBe("none");

    shortcutsToggle.click();
    expect(shortcutsToggle.getAttribute("aria-expanded")).toBe("true");
    expect(shortcutsList.style.display).toBe("grid");
    expect(shortcutsList.textContent).toContain("F12");
    expect(shortcutsList.textContent).toContain("Toggle Dev HUD");
    expect(shortcutsList.textContent).toContain("Cancel Node Picker");
    expect(shortcutsList.textContent).toContain(RemoteKey.Fwd);

    mounted.dispose();
  });
});
