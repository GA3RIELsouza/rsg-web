import "../src/runtime/autoInstall";

import { RemoteKey, type RemoteKeyEvent } from "@roku-sdk/interfaces";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";

import {
  createKeyboardFocusBridge,
  createSampleChannelStoreCatalog,
  mountRsgApp,
  type ChannelStoreChannelCred,
  type ChannelStoreDeviceAttestationToken,
  type ChannelStoreOrderStatus,
  type ChannelStorePartnerOrder,
  type ChannelStoreProduct,
  type ChannelStorePurchase,
  type ChannelStorePurchasesStatus,
  type ChannelStoreRequestStatusEvent,
  type ChannelStoreStoreCredStatus,
  type ChannelStoreUserData,
  type ChannelStoreUserRegionData,
} from "../src";
import { cleanupRsg, renderRsg } from "../src/testing";

async function flushMicrotasks(ticks = 3): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve();
  }
}

describe("Phase 15 — Native SceneGraph Focus/Key Routing & <ChannelStore> Controller", () => {
  afterEach(() => {
    cleanupRsg();
  });

  // ─── Part 1: Native Focus & Key Routing ────────────────────────────────────

  it("routes focus via <focusable-group> pickFocus, directional nextFocus*, rememberLastFocus, and onFocusedChild", async () => {
    const focusedChildLog: Array<{ node: string; childId: string | null }> = [];
    const outerKeyEvents: RemoteKeyEvent[] = [];
    const innerKeyEvents: RemoteKeyEvent[] = [];

    const view = await renderRsg(() => (
      <key-handler
        id="outerKH"
        keys={[RemoteKey.Back, RemoteKey.Info, RemoteKey.Down]}
        bubbleUnhandledKeys={true}
        onKeyEvent={(e: RemoteKeyEvent) => outerKeyEvents.push(e)}
        onFocusedChild={(id: string | null) => focusedChildLog.push({ node: "outerKH", childId: id })}
      >
        <focusable-group
          id="outerFG"
          gainFocus={true}
          rememberLastFocus={true}
          onFocusedChild={(id: string | null) => focusedChildLog.push({ node: "outerFG", childId: id })}
        >
          <focusable
            id="fA"
            nextFocusRight="fB"
            nextFocusDown="fgSub"
            hasPreferredFocus={false}
            onFocusedChild={(id: string | null) => focusedChildLog.push({ node: "fA", childId: id })}
          >
            <rectangle id="rectA" width={120} height={60} />
          </focusable>

          <focusable
            id="fB"
            nextFocusLeft="fA"
            nextFocusDown="fgSub"
            nextFocusOk="fA"
            hasPreferredFocus={true}
            onFocusedChild={(id: string | null) => focusedChildLog.push({ node: "fB", childId: id })}
          >
            <key-handler
              id="innerKH"
              keys={[RemoteKey.Select, RemoteKey.Play]}
              bubbleUnhandledKeys={true}
              onKeyEvent={(e: RemoteKeyEvent) => innerKeyEvents.push(e)}
              onFocusedChild={(id: string | null) =>
                focusedChildLog.push({ node: "innerKH", childId: id })
              }
            >
              <rectangle id="rectB" width={120} height={60} />
            </key-handler>
          </focusable>

          <focusable id="fSubWrap" nextFocusUp="fA">
            <focusable-group id="fgSub" rememberLastFocus={true}>
              <focusable id="fSub1" nextFocusRight="fSub2" nextFocusUp="fA">
                <rectangle id="rectSub1" width={120} height={60} />
              </focusable>
              <focusable id="fSub2" nextFocusLeft="fSub1" nextFocusUp="fB">
                <rectangle id="rectSub2" width={120} height={60} />
              </focusable>
            </focusable-group>
          </focusable>
        </focusable-group>
      </key-handler>
    ));

    // Initial focus: outerFG delegates via hasPreferredFocus=true -> fB -> child(0) = innerKH
    expect(view.getFocusedNode()?.props.id).toBe("innerKH");
    expect(view.findById("innerKH").dataset.rsgFocused).toBe("true");
    expect(view.host.getFocusChain().map((n) => n.props.id)).toEqual([
      "outerKH",
      "outerFG",
      "fB",
      "innerKH",
    ]);

    // Step A: OK is handled by innerKH and does NOT trigger fB.nextFocusOk="fA"
    await view.pressKey(RemoteKey.Select);
    expect(innerKeyEvents).toEqual([
      { key: RemoteKey.Select, press: true },
      { key: RemoteKey.Select, press: false },
    ]);
    expect(view.getFocusedNode()?.props.id).toBe("innerKH");

    // Step C: Info ("options") bubbles from innerKH -> outerFG -> outerKH
    await view.pressKey(RemoteKey.Info);
    expect(outerKeyEvents).toEqual([
      { key: RemoteKey.Info, press: true },
      { key: RemoteKey.Info, press: false },
    ]);

    // Step D: Left bubbles from innerKH -> outerFG handles fB.nextFocusLeft="fA"
    focusedChildLog.length = 0;
    await view.pressKey(RemoteKey.Left);
    expect(view.getFocusedNode()?.props.id).toBe("fA");
    expect(focusedChildLog).toContainEqual({ node: "innerKH", childId: null });
    expect(focusedChildLog).toContainEqual({ node: "fB", childId: null });
    expect(focusedChildLog).toContainEqual({ node: "outerFG", childId: "fA" });
    expect(focusedChildLog).toContainEqual({ node: "fA", childId: "fA" });

    // Step E: Down moves fA -> fgSub (pickFocus -> rectSub1); press=true consumed by outerFG,
    // press=false bubbles to outerKH (matches Roku OS 16.0.4!)
    outerKeyEvents.length = 0;
    await view.pressKey(RemoteKey.Down);
    expect(view.getFocusedNode()?.props.id).toBe("rectSub1");
    expect(outerKeyEvents).toEqual([{ key: RemoteKey.Down, press: false }]);

    // Step F: Right inside fgSub moves fSub1 -> fSub2 (remembered by fgSub)
    await view.pressKey(RemoteKey.Right);
    expect(view.getFocusedNode()?.props.id).toBe("fSub2");

    // Step G: Up bubbles out of fgSub ("fB" not in fgSub) -> outerFG reads fSubWrap.nextFocusUp="fA"
    await view.pressKey(RemoteKey.Up);
    expect(view.getFocusedNode()?.props.id).toBe("fA");

    // Step H: Down back into fgSub remembers lastFocusedNode (fSub2)
    await view.pressKey(RemoteKey.Down);
    expect(view.getFocusedNode()?.props.id).toBe("fSub2");
  });

  it("matches Roku OS 16.0.4 bubbleUnhandledKeys=false, handleAllKeys=true, and rememberLastFocus=false", async () => {
    const parentEvents: RemoteKeyEvent[] = [];
    const childEvents: RemoteKeyEvent[] = [];

    const view = await renderRsg(() => (
      <key-handler
        id="parentAll"
        handleAllKeys={true}
        onKeyEvent={(e: RemoteKeyEvent) => parentEvents.push(e)}
      >
        <key-handler
          id="childBlock"
          keys={[RemoteKey.Select]}
          bubbleUnhandledKeys={false}
          onKeyEvent={(e: RemoteKeyEvent) => childEvents.push(e)}
        >
          <rectangle id="leafBlock" gainFocus={true} width={80} height={40} />
        </key-handler>
      </key-handler>
    ));

    // Unlisted key "down" on bubbleUnhandledKeys=false still fires child keyEvent AND stops bubbling
    await view.pressKey(RemoteKey.Down);
    expect(childEvents).toEqual([
      { key: RemoteKey.Down, press: true },
      { key: RemoteKey.Down, press: false },
    ]);
    expect(parentEvents).toEqual([]);

    view.unmount();

    // Verify rememberLastFocus=false resets to first/preferred item when re-entering group
    const view2 = await renderRsg(() => (
      <focusable-group id="rootFG" gainFocus={true}>
        <focusable id="topItem" nextFocusDown="noMemSub">
          <rectangle id="topRect" width={100} height={40} />
        </focusable>
        <focusable id="subWrap" nextFocusUp="topItem">
          <focusable-group id="noMemSub" rememberLastFocus={false}>
            <focusable id="sub1" nextFocusRight="sub2">
              <rectangle id="subRect1" width={100} height={40} />
            </focusable>
            <focusable id="sub2" nextFocusLeft="sub1">
              <rectangle id="subRect2" width={100} height={40} />
            </focusable>
          </focusable-group>
        </focusable>
      </focusable-group>
    ));

    expect(view2.getFocusedNode()?.props.id).toBe("topRect");
    await view2.pressKey(RemoteKey.Down);
    expect(view2.getFocusedNode()?.props.id).toBe("subRect1");
    await view2.pressKey(RemoteKey.Right);
    expect(view2.getFocusedNode()?.props.id).toBe("sub2");
    await view2.pressKey(RemoteKey.Up);
    expect(view2.getFocusedNode()?.props.id).toBe("topItem");
    await view2.pressKey(RemoteKey.Down);
    expect(view2.getFocusedNode()?.props.id).toBe("subRect1");
  });

  it("enforces modal dialog precedence over native <key-handler>, coexists with JS focus boundary, and cleans up removed focus", async () => {
    const khEvents: RemoteKeyEvent[] = [];
    const fallbackEvents: RemoteKeyEvent[] = [];
    const [showModal, setShowModal] = createSignal(false);
    const [showLeaf, setShowLeaf] = createSignal(true);
    const parentFocusEvents: Array<string | null> = [];

    const container = document.createElement("div");
    document.body.appendChild(container);

    const bridge = createKeyboardFocusBridge({
      onKeyEvent: (e) => fallbackEvents.push(e),
    });

    const mounted = mountRsgApp(
      () => (
        <group
          id="screenRoot"
          onFocusedChild={(id: string | null) => parentFocusEvents.push(id)}
        >
          <key-handler
            id="kh"
            keys={[RemoteKey.Info]}
            bubbleUnhandledKeys={true}
            onKeyEvent={(e: RemoteKeyEvent) => khEvents.push(e)}
          >
            {showLeaf() ? <rectangle id="leaf" gainFocus={true} width={100} height={50} /> : null}
          </key-handler>
          <modal-dialog
            id="testModal"
            mounted={showModal()}
            open={showModal()}
            dialog={
              showModal() ? (
                <standardMessageDialogExt
                  id="confirmDlg"
                  title="Confirm"
                  message={["Modal active"]}
                  buttons={["OK"]}
                />
              ) : null
            }
          />
        </group>
      ),
      {
        container,
        hud: { focusBridge: bridge, defaultOpen: true, defaultTab: "focus" },
      }
    );

    await mounted.awaitTransaction();

    // 1. Key handled by <key-handler> does NOT reach fallback JS onKeyEvent
    expect(bridge.dispatchKey(RemoteKey.Info, true)).toBe(true);
    expect(khEvents).toEqual([{ key: RemoteKey.Info, press: true }]);
    expect(fallbackEvents).toEqual([]);

    // Dev HUD Focus tab records handledBy metadata
    const handledRow = mounted.hud!.element.querySelector<HTMLElement>(
      '[data-rsg-hud-key-handled-by="key-handler#kh"]'
    );
    expect(handledRow).not.toBeNull();

    // 2. Unhandled key bubbles past <key-handler> to JS fallback onKeyEvent
    expect(bridge.dispatchKey(RemoteKey.Left, true)).toBe(true);
    expect(fallbackEvents).toEqual([{ key: RemoteKey.Left, press: true }]);

    // 3. Opening a modal dialog blocks BOTH native <key-handler> AND fallback onKeyEvent
    setShowModal(true);
    await mounted.awaitTransaction();
    expect(mounted.isModalOpen()).toBe(true);

    khEvents.length = 0;
    fallbackEvents.length = 0;
    expect(bridge.dispatchKey(RemoteKey.Info, true)).toBe(false);
    expect(bridge.dispatchKey(RemoteKey.Left, true)).toBe(false);
    expect(khEvents).toEqual([]);
    expect(fallbackEvents).toEqual([]);

    // 4. Closing modal restores native <key-handler> routing
    setShowModal(false);
    await mounted.awaitTransaction();
    expect(bridge.dispatchKey(RemoteKey.Info, true)).toBe(true);
    expect(khEvents).toEqual([{ key: RemoteKey.Info, press: true }]);

    // 5. Removing the focused node clears focus and dispatches focusedChild=null to ancestors
    parentFocusEvents.length = 0;
    setShowLeaf(false);
    await mounted.awaitTransaction();
    expect(mounted.host.getFocusedNode()).toBeNull();
    expect(parentFocusEvents).toContain(null);

    mounted.dispose();
    container.remove();
  });

  // ─── Part 2: <ChannelStore> (<channelStoreExt>) Node Controller ────────────

  it("handles full <ChannelStore> (<channelStoreExt>) command/event lifecycle with programmable fixtures", async () => {
    const sampleCatalog = createSampleChannelStoreCatalog();
    const expiredPurchase: ChannelStorePurchase = {
      code: "legacy_plan",
      cost: "$4.99",
      expirationDate: "2024-01-01T00:00:00Z",
      freeTrialQuantity: 0,
      freeTrialType: "None",
      inDunning: "false",
      name: "Legacy Plan",
      productType: "MonthlySub",
      purchaseChannel: "device",
      purchaseContext: "iap",
      purchaseDate: "2023-12-01T00:00:00Z",
      purchaseId: "purchase-legacy-1",
      qty: 1,
      renewalDate: "",
      status: "Invalid",
      statusMessage: "Canceled",
      trialCost: 0,
      trialQuantity: 0,
      trialType: "None",
    };

    const [cmd, setCmd] = createSignal<string>("none");
    const [reqUserData, setReqUserData] = createSignal<string>("email,firstname,lastname");
    const [credData, setCredData] = createSignal<string>("");
    const [orderObj, setOrderObj] = createSignal<Array<{ code: string; qty: number }>>([]);
    const [deltaOrder, setDeltaOrder] = createSignal<{ code: string; qty: number } | undefined>(
      undefined
    );
    const [partnerOrder, setPartnerOrder] = createSignal<ChannelStorePartnerOrder | undefined>(
      undefined
    );
    const [confirmPartner, setConfirmPartner] = createSignal<ChannelStorePartnerOrder | undefined>(
      undefined
    );
    const [customRequest, setCustomRequest] = createSignal<
      { command: string; context?: Record<string, string> } | undefined
    >(undefined);

    const catalogs: ChannelStoreProduct[][] = [];
    const userDatas: ChannelStoreUserData[] = [];
    const regions: ChannelStoreUserRegionData[] = [];
    const storeCredStatuses: ChannelStoreStoreCredStatus[] = [];
    const channelCreds: ChannelStoreChannelCred[] = [];
    const orderEvents: string[] = [];
    const orderStatuses: ChannelStoreOrderStatus[] = [];
    const orderItemsList: ChannelStorePurchase[][] = [];
    const purchaseEvents: string[] = [];
    const purchaseStatuses: ChannelStorePurchasesStatus[] = [];
    const purchaseLists: ChannelStorePurchase[][] = [];
    const reqPartnerStatuses: ChannelStorePartnerOrder[] = [];
    const confirmPartnerStatuses: ChannelStorePartnerOrder[] = [];
    const attestationTokens: ChannelStoreDeviceAttestationToken[] = [];
    const requestStatuses: ChannelStoreRequestStatusEvent[] = [];

    const view = await renderRsg(
      () => (
        <channelStoreExt
          id="store"
          command={cmd()}
          requestedUserData={reqUserData()}
          channelCredData={credData()}
          orderObject={orderObj()}
          deltaOrder={deltaOrder()}
          requestPartnerOrderObject={partnerOrder()}
          confirmPartnerOrderObject={confirmPartner()}
          request={customRequest()}
          onCatalogObject={(items: ChannelStoreProduct[]) => catalogs.push(items)}
          onUserDataObject={(u: ChannelStoreUserData) => userDatas.push(u)}
          onUserRegionDataObject={(r: ChannelStoreUserRegionData) => regions.push(r)}
          onStoreChannelCredDataStatusObject={(s: ChannelStoreStoreCredStatus) =>
            storeCredStatuses.push(s)
          }
          onChannelCredObject={(c: ChannelStoreChannelCred) => channelCreds.push(c)}
          onOrderStatusObject={(s: ChannelStoreOrderStatus) => {
            orderEvents.push("status");
            orderStatuses.push(s);
          }}
          onOrderItemsStatusObject={(items: ChannelStorePurchase[]) => {
            orderEvents.push("items");
            orderItemsList.push(items);
          }}
          onPurchasesStatusObject={(s: ChannelStorePurchasesStatus) => {
            purchaseEvents.push("status");
            purchaseStatuses.push(s);
          }}
          onPurchasesObject={(items: ChannelStorePurchase[]) => {
            purchaseEvents.push("items");
            purchaseLists.push(items);
          }}
          onRequestPartnerOrderStatusObject={(s: ChannelStorePartnerOrder) =>
            reqPartnerStatuses.push(s)
          }
          onConfirmPartnerOrderStatusObject={(s: ChannelStorePartnerOrder) =>
            confirmPartnerStatuses.push(s)
          }
          onDeviceAttestationTokenObject={(t: ChannelStoreDeviceAttestationToken) =>
            attestationTokens.push(t)
          }
          onRequestStatus={(r: ChannelStoreRequestStatusEvent) => requestStatuses.push(r)}
        />
      ),
      {
        channelStore: {
          catalog: sampleCatalog,
          purchases: [expiredPurchase],
          userRegionData: { state: "SP", zip: "01000-000", country: "BR" },
        },
      }
    );

    // Non-visual metadata node: no DOM element on stage and zero unknown-node warnings
    expect(view.queryById("store")).toBeNull();
    expect(view.host.findNodeById("store")?.isMetadata).toBe(true);
    expect(view.host.getDiagnostics()).toEqual([]);

    // 1. getCatalog
    setCmd("getCatalog");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(catalogs).toHaveLength(1);
    expect(catalogs[0].map((p) => p.code)).toEqual(["monthly_plus", "annual_plus"]);

    // 2. getUserData with comma-separated fields (case-insensitive) + RFI cancel
    setCmd("getUserData");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(userDatas[0]).toEqual({
      email: "viewer@example.com",
      firstName: "Alex",
      lastName: "Viewer",
    });

    view.channelStore.setFixtures({ userData: null });
    setCmd("none");
    await view.waitForTransaction();
    setReqUserData("all");
    setCmd("getUserData");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(userDatas[1]).toEqual({});

    // 3. getUserRegionData
    setCmd("getUserRegionData");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(regions[0]).toEqual({ state: "SP", zip: "01000-000", country: "BR" });

    // 4. storeChannelCredData -> getChannelCred round-trip
    setCredData("opaque-auth-token-999");
    setCmd("storeChannelCredData");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(storeCredStatuses[0].status).toBe(0);

    setCmd("getChannelCred");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(channelCreds[0].status).toBe(0);
    expect(JSON.parse(channelCreds[0].json).channel_data).toBe("opaque-auth-token-999");

    // 5. doOrder with orderObject + deltaOrder, verifying status-before-items ordering
    setOrderObj([{ code: "monthly_plus", qty: 1 }]);
    setDeltaOrder({ code: "annual_plus", qty: 2 });
    setCmd("doOrder");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(orderEvents).toEqual(["status", "items"]);
    expect(orderStatuses[0]).toEqual({ status: 1, statusMessage: "Order Successful" });
    expect(orderItemsList[0].map((p) => ({ code: p.code, qty: p.qty }))).toEqual([
      { code: "monthly_plus", qty: 1 },
      { code: "annual_plus", qty: 2 },
    ]);

    // 6. getPurchases returns only active "Valid" purchases (the 2 just bought);
    //    getAllPurchases includes the expired "Invalid" purchase too; status fires before items.
    setCmd("getPurchases");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(purchaseEvents).toEqual(["status", "items"]);
    expect(purchaseStatuses[0]).toEqual({ status: 1, statusMessage: "Success" });
    expect(purchaseLists[0].map((p) => p.code)).toEqual(["monthly_plus", "annual_plus"]);

    setCmd("getAllPurchases");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(purchaseLists[1].map((p) => p.code)).toEqual([
      "legacy_plan",
      "monthly_plus",
      "annual_plus",
    ]);

    // 7. requestPartnerOrder & confirmPartnerOrder
    setPartnerOrder({
      priceDisplay: "4.99",
      price: "3.99",
      contentKey: "movie-42",
      code: "tvod_rent",
      title: "Sample Movie",
    });
    setCmd("requestPartnerOrder");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(reqPartnerStatuses[0].status).toBe("Success");
    expect(reqPartnerStatuses[0].orderID).toBeTruthy();

    setConfirmPartner({
      priceDisplay: "4.99",
      price: "3.99",
      contentKey: "movie-42",
      code: "tvod_rent",
      orderID: reqPartnerStatuses[0].orderID,
    });
    setCmd("confirmPartnerOrder");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(confirmPartnerStatuses[0].status).toBe("Success");

    // 8. getDeviceAttestationToken returns Roku OS 16.0.4 JWT structure
    setCmd("getDeviceAttestationToken");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(attestationTokens[0].status).toBe(0);
    expect(attestationTokens[0].nonce.length).toBeGreaterThan(0);
    const jwtParts = attestationTokens[0].token.split(".");
    expect(jwtParts).toHaveLength(3);
    const decodedPayload = JSON.parse(
      Buffer.from(jwtParts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
    );
    expect(decodedPayload["x-roku-attestation-data"].nonce).toBe(attestationTokens[0].nonce);

    // 9. request: getStoreStatus + unrecognized request (-4 Invalid request, monotonic requestid)
    setCustomRequest({ command: "getStoreStatus", context: { trace: "a1" } });
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(requestStatuses[0]).toMatchObject({
      command: "getStoreStatus",
      context: { trace: "a1" },
      status: 1,
      statusmessage: "Success",
      result: { status: "OK", isAvailable: true },
    });

    setCustomRequest({ command: "bogusCommand", context: { trace: "a2" } });
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(requestStatuses[1]).toMatchObject({
      command: "bogusCommand",
      context: { trace: "a2" },
      status: -4,
      statusmessage: "Invalid request",
      result: {},
    });
    expect(requestStatuses[1].requestid).toBeGreaterThan(requestStatuses[0].requestid);
  });

  it("exposes live <ChannelStore> inspection and fixture controls in the Dev HUD", async () => {
    const [cmd, setCmd] = createSignal<string>("none");
    const results: ChannelStoreProduct[][] = [];

    const view = await renderRsg(
      () => (
        <channelStoreExt
          id="hudStore"
          command={cmd()}
          onCatalogObject={(items: ChannelStoreProduct[]) => results.push(items)}
        />
      ),
      {
        hud: { defaultOpen: true, defaultTab: "diagnostics" },
      }
    );

    const hudEl = view.hud!.element;
    const csSection = hudEl.querySelector<HTMLElement>("[data-rsg-hud-channel-store]");
    expect(csSection).not.toBeNull();

    // Seed sample catalog directly via HUD button
    const seedBtn = hudEl.querySelector<HTMLButtonElement>("[data-rsg-hud-cs-seed]")!;
    seedBtn.click();
    expect(view.channelStore.getSnapshot().catalogCount).toBe(2);

    // Execute command and verify HUD logs the activity
    setCmd("getCatalog");
    await view.waitForTransaction();
    await flushMicrotasks();
    expect(results[0]).toHaveLength(2);

    const entry = hudEl.querySelector<HTMLElement>(
      '[data-rsg-hud-cs-entry][data-rsg-hud-cs-command="getCatalog"]'
    );
    expect(entry).not.toBeNull();

    // Toggle RFI Cancel & Order Fail buttons in HUD
    const rfiBtn = hudEl.querySelector<HTMLButtonElement>("[data-rsg-hud-cs-rfi-toggle]")!;
    rfiBtn.click();
    expect(view.channelStore.getSnapshot().rfiCancelled).toBe(true);

    const orderBtn = hudEl.querySelector<HTMLButtonElement>("[data-rsg-hud-cs-order-toggle]")!;
    orderBtn.click();
    expect(view.channelStore.getSnapshot().orderFailureMode).toBe(true);

    // Reset button restores defaults & clears log
    const resetBtn = hudEl.querySelector<HTMLButtonElement>("[data-rsg-hud-cs-reset]")!;
    resetBtn.click();
    expect(view.channelStore.getSnapshot().catalogCount).toBe(0);
    expect(view.channelStore.getHistory()).toHaveLength(0);
  });
});
