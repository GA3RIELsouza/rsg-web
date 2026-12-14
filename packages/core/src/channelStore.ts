import type { HostNode } from "./nodes.js";

export const CHANNEL_STORE_TAGS = new Set<string>([
  "channelStoreExt",
  "channelStore",
  "ChannelStore",
]);

export type ChannelStoreCommand =
  | "none"
  | "getUserData"
  | "getUserRegionData"
  | "storeChannelCredData"
  | "getChannelCred"
  | "getCatalog"
  | "doOrder"
  | "getPurchases"
  | "getAllPurchases"
  | "requestPartnerOrder"
  | "confirmPartnerOrder"
  | "getDeviceAttestationToken"
  | "getStoreStatus";

export interface ChannelStoreProduct {
  code: string;
  name: string;
  qty: number;
  productType: string;
  cost: string;
  freeTrialQuantity: number;
  freeTrialType: string;
  trialCost: number;
  trialQuantity: number;
  trialType: string;
  status: string;
  purchaseDate: string;
  id?: string;
  description?: string;
  inStock?: string;
  offerStartDate?: string;
  offerEndDate?: string;
  HDPosterUrl?: string;
  SDPosterUrl?: string;
  productImageUrl?: string;
  productImagePortrait?: string;
}

export interface ChannelStoreUserData {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
  birth?: string;
  gender?: string;
}

export interface ChannelStoreUserRegionData {
  state: string;
  zip: string;
  country: string;
}

export interface ChannelStoreStoreCredStatus {
  response: string;
  status: number;
}

export interface ChannelStoreChannelCred {
  channelId: string;
  errorCode: string;
  json: string;
  publisherDeviceId: string;
  status: number;
}

export interface ChannelStoreOrderItem {
  code: string;
  qty: number;
  action?: string;
}

export interface ChannelStoreOrderStatus {
  status: number;
  statusMessage: string;
}

export interface ChannelStorePurchase {
  code: string;
  cost: string;
  expirationDate: string;
  freeTrialQuantity: number;
  freeTrialType: string;
  inDunning: string;
  name: string;
  productType: string;
  purchaseChannel: string;
  purchaseContext: string;
  purchaseDate: string;
  purchaseId: string;
  qty: number;
  renewalDate: string;
  status: string;
  statusMessage: string;
  trialCost: number;
  trialQuantity: number;
  trialType: string;
}

export interface ChannelStorePurchasesStatus {
  status: number;
  statusMessage: string;
}

export interface ChannelStorePartnerOrder {
  priceDisplay: string;
  price: string;
  couponCode?: string;
  contentKey: string;
  code: string;
  title?: string;
  orderID?: string;
  pin?: string;
  status?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface ChannelStoreDeviceAttestationToken {
  status: number;
  nonce: string;
  token: string;
}

export interface ChannelStoreRequest {
  command?: string;
  params?: Record<string, string | number | boolean>;
  context?: Record<string, string>;
}

export interface ChannelStoreRequestStatusEvent {
  command: string;
  context: Record<string, string>;
  requestid: number;
  result: Record<string, string | number | boolean>;
  status: number;
  statusmessage: string;
}

export interface ChannelStoreOrderHandlerResult {
  status: number;
  statusMessage: string;
  items?: ChannelStorePurchase[];
}

export interface ChannelStoreFixtures {
  catalog?: ChannelStoreProduct[];
  /** Set to `null` to simulate the user canceling the RFI screen (emits `{}`). */
  userData?: ChannelStoreUserData | null;
  userRegionData?: ChannelStoreUserRegionData;
  purchases?: ChannelStorePurchase[];
  allPurchases?: ChannelStorePurchase[];
  /** Set to `null` to simulate a failed purchases lookup (emits `{}` + `[]`). */
  purchasesStatus?: ChannelStorePurchasesStatus | null;
  channelCredData?: string;
  channelCred?: Partial<ChannelStoreChannelCred>;
  storeChannelCredDataStatus?: ChannelStoreStoreCredStatus;
  orderStatus?: ChannelStoreOrderStatus;
  orderHandler?: (
    items: ChannelStoreOrderItem[],
    context: { catalog: ChannelStoreProduct[]; purchases: ChannelStorePurchase[] }
  ) => ChannelStoreOrderHandlerResult;
  requestPartnerOrderHandler?: (
    order: ChannelStorePartnerOrder
  ) => Record<string, unknown>;
  confirmPartnerOrderHandler?: (
    order: ChannelStorePartnerOrder
  ) => Record<string, unknown>;
  deviceAttestationToken?: Partial<ChannelStoreDeviceAttestationToken>;
  storeStatus?: {
    status?: number;
    statusmessage?: string;
    result?: Record<string, string | number | boolean>;
  };
  requestHandler?: (
    request: ChannelStoreRequest,
    requestId: number
  ) => Partial<ChannelStoreRequestStatusEvent> | undefined;
  /** Simulated response latency in ms (default: 0 = microtask). */
  latencyMs?: number;
}

export interface ChannelStoreLogEntry {
  id: number;
  timestamp: number;
  nodeId?: string;
  command: string;
  input?: unknown;
  status?: number | string;
  outputField: string;
  output: unknown;
}

export interface ChannelStoreStateSnapshot {
  mountedNodeCount: number;
  catalogCount: number;
  purchasesCount: number;
  hasStoredCredData: boolean;
  rfiCancelled: boolean;
  orderFailureMode: boolean;
  historyCount: number;
}

export type ChannelStoreFieldDispatcher = (
  nodeRef: object,
  fieldName: string,
  value: unknown
) => boolean;

export type ChannelStoreListener = () => void;

export interface ChannelStoreController {
  notifyPropWritten: (node: HostNode, propName: string, value: unknown) => void;
  syncNode: (node: HostNode) => void;
  removeNode: (node: HostNode) => void;
  setFixtures: (fixtures: Partial<ChannelStoreFixtures>) => void;
  resetFixtures: () => void;
  getFixtures: () => ChannelStoreFixtures;
  getHistory: () => ChannelStoreLogEntry[];
  clearHistory: () => void;
  getSnapshot: () => ChannelStoreStateSnapshot;
  subscribe: (listener: ChannelStoreListener) => () => void;
  dispose: () => void;
}

interface ChannelStoreNodeState {
  workingOrder: ChannelStoreOrderItem[];
  pendingCommand?: string;
  pendingRequest?: ChannelStoreRequest;
}

const MAX_HISTORY_ENTRIES = 60;

const DEFAULT_USER_DATA: ChannelStoreUserData = {
  email: "viewer@example.com",
  phone: "555-0100",
  firstName: "Alex",
  lastName: "Viewer",
  street: "123 Preview Ave",
  city: "San Jose",
  state: "CA",
  zip: "95110",
  country: "US",
  birth: "1990-01-01",
  gender: "U",
};

const DEFAULT_USER_REGION: ChannelStoreUserRegionData = {
  state: "CA",
  zip: "95110",
  country: "US",
};

const USER_DATA_FIELD_MAP: Record<string, keyof ChannelStoreUserData> = {
  email: "email",
  phone: "phone",
  firstname: "firstName",
  lastname: "lastName",
  street: "street",
  city: "city",
  state: "state",
  zip: "zip",
  country: "country",
  birth: "birth",
  gender: "gender",
};

export function isChannelStoreTag(tag: string): boolean {
  return CHANNEL_STORE_TAGS.has(tag);
}

function toBase64Url(input: string): string {
  const g = globalThis as unknown as {
    btoa?: (s: string) => string;
    Buffer?: { from: (s: string, enc: string) => { toString: (enc: string) => string } };
  };
  let b64: string;
  if (typeof g.btoa === "function") {
    b64 = g.btoa(input);
  } else if (g.Buffer) {
    b64 = g.Buffer.from(input, "utf8").toString("base64");
  } else {
    b64 = input;
  }
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function createMockAttestationJwt(nonce: string, channelId: string): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = toBase64Url(
    JSON.stringify({
      alg: "RS256",
      typ: "JWT",
    })
  );
  const payload = toBase64Url(
    JSON.stringify({
      iss: "urn:rsg-web:mock:device-attestation",
      exp: nowSec + 86400,
      nbf: nowSec - 3600,
      "x-roku-attestation-data": {
        nonce,
        channelId,
        developerId: "rsg-web-dev",
        timestampMs: Date.now(),
      },
    })
  );
  const signature = toBase64Url(`rsg-web-mock-sig-${nonce}`);
  return `${header}.${payload}.${signature}`;
}

function normalizeOrderItems(raw: unknown): ChannelStoreOrderItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: ChannelStoreOrderItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const obj = entry as Record<string, unknown>;
    if (typeof obj.code !== "string" || obj.code.length === 0) {
      continue;
    }
    const qty = typeof obj.qty === "number" && Number.isFinite(obj.qty) ? obj.qty : 1;
    const item: ChannelStoreOrderItem = { code: obj.code, qty };
    if (typeof obj.action === "string") {
      item.action = obj.action;
    }
    result.push(item);
  }
  return result;
}

function applyDeltaOrderItem(
  order: ChannelStoreOrderItem[],
  rawDelta: unknown
): ChannelStoreOrderItem[] {
  if (!rawDelta || typeof rawDelta !== "object") {
    return order;
  }
  const obj = rawDelta as Record<string, unknown>;
  if (typeof obj.code !== "string" || obj.code.length === 0) {
    return order;
  }
  const deltaQty = typeof obj.qty === "number" && Number.isFinite(obj.qty) ? obj.qty : 0;
  const next = order.map((item) => ({ ...item }));
  const existingIdx = next.findIndex((item) => item.code === obj.code);
  if (existingIdx !== -1) {
    const updatedQty = next[existingIdx].qty + deltaQty;
    if (updatedQty <= 0) {
      next.splice(existingIdx, 1);
    } else {
      next[existingIdx].qty = updatedQty;
      if (typeof obj.action === "string") {
        next[existingIdx].action = obj.action;
      }
    }
  } else if (deltaQty > 0) {
    const added: ChannelStoreOrderItem = { code: obj.code, qty: deltaQty };
    if (typeof obj.action === "string") {
      added.action = obj.action;
    }
    next.push(added);
  }
  return next;
}

function filterUserData(
  source: ChannelStoreUserData | null,
  requestedUserData: unknown
): Record<string, unknown> {
  if (source === null) {
    return {};
  }
  const requested =
    typeof requestedUserData === "string" && requestedUserData.trim().length > 0
      ? requestedUserData.trim()
      : "all";
  if (requested.toLowerCase() === "all") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(source)) {
      if (v !== undefined) {
        out[k] = v;
      }
    }
    return out;
  }

  const out: Record<string, unknown> = {};
  const parts = requested.split(",");
  for (const part of parts) {
    const normalized = part.trim().toLowerCase();
    const mapped = USER_DATA_FIELD_MAP[normalized];
    if (mapped && source[mapped] !== undefined) {
      out[mapped] = source[mapped];
    }
  }
  return out;
}

function normalizeContext(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (v !== undefined && v !== null) {
        out[k] = String(v);
      }
    }
  }
  return out;
}

function buildPurchaseFromOrderItem(
  item: ChannelStoreOrderItem,
  catalog: ChannelStoreProduct[],
  purchaseSeq: number
): ChannelStorePurchase {
  const matched = catalog.find((p) => p.code === item.code);
  const nowIso = new Date().toISOString();
  const nextMonthIso = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  return {
    code: item.code,
    cost: matched?.cost ?? "$0.00",
    expirationDate: nextMonthIso,
    freeTrialQuantity: matched?.freeTrialQuantity ?? 0,
    freeTrialType: matched?.freeTrialType ?? "None",
    inDunning: "false",
    name: matched?.name ?? item.code,
    productType: matched?.productType ?? "NonConsumable",
    purchaseChannel: "device",
    purchaseContext: "iap",
    purchaseDate: nowIso,
    purchaseId: `rsg-web-purchase-${purchaseSeq}`,
    qty: item.qty,
    renewalDate: matched?.productType?.toLowerCase().includes("sub") ? nextMonthIso : "",
    status: "Valid",
    statusMessage: "Order Successful",
    trialCost: matched?.trialCost ?? 0,
    trialQuantity: matched?.trialQuantity ?? 0,
    trialType: matched?.trialType ?? "None",
  };
}

export function createSampleChannelStoreCatalog(): ChannelStoreProduct[] {
  return [
    {
      id: "monthly_plus",
      code: "monthly_plus",
      name: "Monthly Plus Plan",
      description: "Ad-free streaming subscription (sample fixture)",
      qty: 1,
      productType: "MonthlySub",
      cost: "$9.99",
      freeTrialQuantity: 7,
      freeTrialType: "Days",
      trialCost: 0,
      trialQuantity: 0,
      trialType: "None",
      status: "approved for sale",
      purchaseDate: "",
      inStock: "true",
    },
    {
      id: "annual_plus",
      code: "annual_plus",
      name: "Annual Plus Plan",
      description: "Full-year subscription (sample fixture)",
      qty: 1,
      productType: "YearlySub",
      cost: "$89.99",
      freeTrialQuantity: 1,
      freeTrialType: "Months",
      trialCost: 0,
      trialQuantity: 0,
      trialType: "None",
      status: "approved for sale",
      purchaseDate: "",
      inStock: "true",
    },
  ];
}

export function createChannelStoreController(
  dispatchFieldChange: ChannelStoreFieldDispatcher,
  initialFixtures: ChannelStoreFixtures = {}
): ChannelStoreController {
  const nodeStates = new Map<object, ChannelStoreNodeState>();
  const activeTimers = new Set<ReturnType<typeof setTimeout>>();
  const listeners = new Set<ChannelStoreListener>();
  const history: ChannelStoreLogEntry[] = [];

  let fixtures: ChannelStoreFixtures = {};
  let storedCredData = "";
  let livePurchases: ChannelStorePurchase[] = [];
  let requestIdCounter = 0;
  let purchaseIdCounter = 0;
  let partnerOrderCounter = 0;
  let logSeq = 0;
  let disposed = false;

  const notifyListeners = () => {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // Keep controller resilient to observer errors.
      }
    }
  };

  const applyFixtures = (next: Partial<ChannelStoreFixtures>, replace = false) => {
    fixtures = replace ? { ...next } : { ...fixtures, ...next };
    if ("channelCredData" in next && typeof next.channelCredData === "string") {
      storedCredData = next.channelCredData;
    } else if (replace) {
      storedCredData = "";
    }
    if ("purchases" in next) {
      livePurchases = Array.isArray(next.purchases)
        ? next.purchases.map((p) => ({ ...p }))
        : [];
    } else if (replace) {
      livePurchases = [];
    }
    notifyListeners();
  };

  applyFixtures(initialFixtures, true);

  const getOrCreateNodeState = (node: HostNode): ChannelStoreNodeState => {
    let state = nodeStates.get(node.ref);
    if (!state) {
      state = {
        workingOrder: normalizeOrderItems(node.props.orderObject ?? node.props.order),
      };
      nodeStates.set(node.ref, state);
      notifyListeners();
    }
    return state;
  };

  const recordLog = (
    node: HostNode,
    command: string,
    outputField: string,
    output: unknown,
    options: { input?: unknown; status?: number | string } = {}
  ) => {
    const nodeId = typeof node.props.id === "string" && node.props.id ? node.props.id : undefined;
    history.push({
      id: ++logSeq,
      timestamp: Date.now(),
      nodeId,
      command,
      input: options.input,
      status: options.status,
      outputField,
      output,
    });
    if (history.length > MAX_HISTORY_ENTRIES) {
      history.splice(0, history.length - MAX_HISTORY_ENTRIES);
    }
    notifyListeners();
  };

  const scheduleExecution = (node: HostNode, fn: () => void) => {
    const latencyMs =
      typeof fixtures.latencyMs === "number" && fixtures.latencyMs > 0 ? fixtures.latencyMs : 0;

    const run = () => {
      if (disposed || !nodeStates.has(node.ref)) {
        return;
      }
      fn();
    };

    if (latencyMs > 0) {
      const timer = setTimeout(() => {
        activeTimers.delete(timer);
        run();
      }, latencyMs);
      activeTimers.add(timer);
    } else {
      void Promise.resolve().then(run);
    }
  };

  const emitWithBaseAlias = (
    node: HostNode,
    extField: string,
    baseField: string,
    value: unknown
  ) => {
    dispatchFieldChange(node.ref, extField, value);
    if (baseField && baseField !== extField) {
      dispatchFieldChange(node.ref, baseField, value);
    }
  };

  const executeRequest = (node: HostNode, request: ChannelStoreRequest) => {
    const command = typeof request.command === "string" ? request.command : "";
    const context = normalizeContext(request.context);
    const requestid = ++requestIdCounter;

    const custom = fixtures.requestHandler?.(request, requestid);
    if (custom) {
      const payload: ChannelStoreRequestStatusEvent = {
        command: custom.command ?? command,
        context: custom.context ?? context,
        requestid: custom.requestid ?? requestid,
        result: custom.result ?? {},
        status: custom.status ?? 1,
        statusmessage: custom.statusmessage ?? "Success",
      };
      dispatchFieldChange(node.ref, "requestStatus", payload);
      recordLog(node, `request:${command || "unknown"}`, "requestStatus", payload, {
        input: request,
        status: payload.status,
      });
      return;
    }

    if (command === "getStoreStatus") {
      const storeCfg = fixtures.storeStatus;
      const payload: ChannelStoreRequestStatusEvent = {
        command: "getStoreStatus",
        context,
        requestid,
        result: storeCfg?.result ? { ...storeCfg.result } : { status: "OK", isAvailable: true },
        status: storeCfg?.status ?? 1,
        statusmessage: storeCfg?.statusmessage ?? "Success",
      };
      dispatchFieldChange(node.ref, "requestStatus", payload);
      recordLog(node, "getStoreStatus", "requestStatus", payload, {
        input: request,
        status: payload.status,
      });
      return;
    }

    // Verified on Roku OS 16.0.4: unrecognized request commands return status -4 "Invalid request".
    const payload: ChannelStoreRequestStatusEvent = {
      command,
      context,
      requestid,
      result: {},
      status: -4,
      statusmessage: "Invalid request",
    };
    dispatchFieldChange(node.ref, "requestStatus", payload);
    recordLog(node, `request:${command || "unknown"}`, "requestStatus", payload, {
      input: request,
      status: payload.status,
    });
  };

  const executeCommand = (node: HostNode, state: ChannelStoreNodeState, command: string) => {
    if (!command || command === "none") {
      return;
    }

    const catalog = (fixtures.catalog ?? []).map((item) => ({ ...item }));

    switch (command) {
      case "getCatalog": {
        emitWithBaseAlias(node, "catalogObject", "catalog", catalog);
        recordLog(node, command, "catalogObject", catalog, { status: 1 });
        return;
      }

      case "getUserData": {
        const source = fixtures.userData === undefined ? DEFAULT_USER_DATA : fixtures.userData;
        const data = filterUserData(source, node.props.requestedUserData);
        emitWithBaseAlias(node, "userDataObject", "userData", data);
        recordLog(node, command, "userDataObject", data, {
          input: {
            requestedUserData: node.props.requestedUserData ?? "all",
            requestedUserDataInfoObject: node.props.requestedUserDataInfoObject,
          },
          status: source === null ? "cancelled" : "ok",
        });
        return;
      }

      case "getUserRegionData": {
        const region: ChannelStoreUserRegionData = {
          ...(fixtures.userRegionData ?? DEFAULT_USER_REGION),
        };
        emitWithBaseAlias(node, "userRegionDataObject", "userRegionData", region);
        recordLog(node, command, "userRegionDataObject", region, { status: "ok" });
        return;
      }

      case "getPurchases":
      case "getAllPurchases": {
        if (fixtures.purchasesStatus === null) {
          // Matches channelStoreExt.brs: failed purchases emits {} on purchasesStatusObject and [].
          dispatchFieldChange(node.ref, "purchasesStatusObject", {});
          emitWithBaseAlias(node, "purchasesObject", "purchases", []);
          recordLog(node, command, "purchasesObject", [], { status: "failed" });
          return;
        }

        const statusObj: ChannelStorePurchasesStatus = fixtures.purchasesStatus
          ? { ...fixtures.purchasesStatus }
          : { status: 1, statusMessage: "Success" };

        const allList =
          fixtures.allPurchases !== undefined
            ? fixtures.allPurchases.map((p) => ({ ...p }))
            : livePurchases.map((p) => ({ ...p }));

        const items =
          command === "getAllPurchases"
            ? allList
            : livePurchases
                .filter((p) => !p.status || p.status.toLowerCase() === "valid")
                .map((p) => ({ ...p }));

        // Verified on Roku OS 16.0.4: purchasesStatusObject fires before purchasesObject.
        dispatchFieldChange(node.ref, "purchasesStatusObject", statusObj);
        emitWithBaseAlias(node, "purchasesObject", "purchases", items);
        recordLog(node, command, "purchasesObject", items, { status: statusObj.status });
        return;
      }

      case "doOrder": {
        const orderItems =
          state.workingOrder.length > 0
            ? state.workingOrder.map((i) => ({ ...i }))
            : normalizeOrderItems(node.props.orderObject ?? node.props.order);

        let result: ChannelStoreOrderHandlerResult;
        if (fixtures.orderHandler) {
          result = fixtures.orderHandler(orderItems, {
            catalog,
            purchases: livePurchases.map((p) => ({ ...p })),
          });
        } else if (orderItems.length === 0) {
          result = { status: -4, statusMessage: "Invalid request", items: [] };
        } else if (fixtures.orderStatus && fixtures.orderStatus.status !== 1) {
          result = {
            status: fixtures.orderStatus.status,
            statusMessage: fixtures.orderStatus.statusMessage,
            items: [],
          };
        } else if (orderItems.some((item) => item.code === "FAILPROD")) {
          result = { status: 0, statusMessage: "Purchase Failure", items: [] };
        } else {
          const purchased = orderItems.map((item) =>
            buildPurchaseFromOrderItem(item, catalog, ++purchaseIdCounter)
          );
          livePurchases.push(...purchased);
          result = {
            status: fixtures.orderStatus?.status ?? 1,
            statusMessage: fixtures.orderStatus?.statusMessage ?? "Order Successful",
            items: purchased,
          };
        }

        const statusPayload: ChannelStoreOrderStatus = {
          status: result.status,
          statusMessage: result.statusMessage,
        };
        const itemsPayload = result.items ?? [];

        // Verified on Roku OS 16.0.4 (channelStoreExt.brs): orderStatusObject fires before orderItemsStatusObject.
        emitWithBaseAlias(node, "orderStatusObject", "orderStatus", statusPayload);
        dispatchFieldChange(node.ref, "orderItemsStatusObject", itemsPayload);
        recordLog(node, command, "orderStatusObject", { status: statusPayload, items: itemsPayload }, {
          input: orderItems,
          status: statusPayload.status,
        });
        return;
      }

      case "requestPartnerOrder": {
        const order = ((node.props.requestPartnerOrderObject ??
          node.props.requestPartnerOrder) ??
          {}) as ChannelStorePartnerOrder;
        const response = fixtures.requestPartnerOrderHandler
          ? fixtures.requestPartnerOrderHandler(order)
          : order.code
            ? {
                ...order,
                orderID: order.orderID ?? `rsg-web-partner-order-${++partnerOrderCounter}`,
                status: "Success",
              }
            : {
                status: "Failure",
                errorCode: "InvalidOrder",
                errorMessage: "Missing partner order code",
              };

        emitWithBaseAlias(
          node,
          "requestPartnerOrderStatusObject",
          "requestPartnerOrderStatus",
          response
        );
        recordLog(node, command, "requestPartnerOrderStatusObject", response, {
          input: order,
          status: typeof response.status === "string" || typeof response.status === "number"
            ? response.status
            : undefined,
        });
        return;
      }

      case "confirmPartnerOrder": {
        const order = ((node.props.confirmPartnerOrderObject ??
          node.props.confirmPartnerOrder) ??
          {}) as ChannelStorePartnerOrder;
        const response = fixtures.confirmPartnerOrderHandler
          ? fixtures.confirmPartnerOrderHandler(order)
          : order.code
            ? {
                ...order,
                orderID: order.orderID ?? `rsg-web-partner-order-${++partnerOrderCounter}`,
                status: "Success",
              }
            : {
                status: "Failure",
                errorCode: "InvalidOrder",
                errorMessage: "Missing partner order code",
              };

        emitWithBaseAlias(
          node,
          "confirmPartnerOrderStatusObject",
          "confirmPartnerOrderStatus",
          response
        );
        recordLog(node, command, "confirmPartnerOrderStatusObject", response, {
          input: order,
          status: typeof response.status === "string" || typeof response.status === "number"
            ? response.status
            : undefined,
        });
        return;
      }

      case "storeChannelCredData": {
        const credData = typeof node.props.channelCredData === "string" ? node.props.channelCredData : "";
        storedCredData = credData;
        const statusObj: ChannelStoreStoreCredStatus = fixtures.storeChannelCredDataStatus
          ? { ...fixtures.storeChannelCredDataStatus }
          : {
              status: 0,
              response: JSON.stringify({ status: 0, error: "", error_detail: "" }),
            };
        emitWithBaseAlias(
          node,
          "storeChannelCredDataStatusObject",
          "storeChannelCredDataStatus",
          statusObj
        );
        recordLog(node, command, "storeChannelCredDataStatusObject", statusObj, {
          input: credData,
          status: statusObj.status,
        });
        return;
      }

      case "getChannelCred": {
        const overrides = fixtures.channelCred ?? {};
        const defaultJson = JSON.stringify({
          roku_pucid: "rsg-web-pucid-0001",
          token_type: "rsg-web-mock",
          channel_data: storedCredData,
          error: "",
        });
        const cred: ChannelStoreChannelCred = {
          channelId: overrides.channelId ?? "dev",
          errorCode: overrides.errorCode ?? "",
          json: overrides.json ?? defaultJson,
          publisherDeviceId: overrides.publisherDeviceId ?? "rsg-web-device-0001",
          status: overrides.status ?? 0,
        };
        emitWithBaseAlias(node, "channelCredObject", "channelCred", cred);
        recordLog(node, command, "channelCredObject", cred, { status: cred.status });
        return;
      }

      case "getStoreStatus": {
        executeRequest(node, { command: "getStoreStatus" });
        return;
      }

      case "getDeviceAttestationToken": {
        const overrides = fixtures.deviceAttestationToken ?? {};
        const nonce =
          overrides.nonce ??
          `RSGWEB${String(Date.now()).slice(-10)}${String(++requestIdCounter).padStart(6, "0")}`.toUpperCase();
        const channelId = fixtures.channelCred?.channelId ?? "dev";
        const tokenObj: ChannelStoreDeviceAttestationToken = {
          status: overrides.status ?? 0,
          nonce,
          token: overrides.token ?? createMockAttestationJwt(nonce, channelId),
        };
        emitWithBaseAlias(
          node,
          "deviceAttestationTokenObject",
          "deviceAttestationToken",
          tokenObj
        );
        recordLog(node, command, "deviceAttestationTokenObject", tokenObj, {
          status: tokenObj.status,
        });
        return;
      }

      default: {
        executeRequest(node, { command });
      }
    }
  };

  const notifyPropWritten = (node: HostNode, propName: string, value: unknown): void => {
    if (!isChannelStoreTag(node.tag)) {
      return;
    }
    const state = getOrCreateNodeState(node);

    if (propName === "orderObject" || propName === "order") {
      state.workingOrder = normalizeOrderItems(value);
    } else if (propName === "deltaOrder" || propName === "deltaOrderObject") {
      state.workingOrder = applyDeltaOrderItem(state.workingOrder, value);
    } else if (propName === "command") {
      if (typeof value === "string" && value !== "none") {
        state.pendingCommand = value;
      } else {
        state.pendingCommand = undefined;
      }
    } else if (propName === "request") {
      if (value && typeof value === "object") {
        state.pendingRequest = value as ChannelStoreRequest;
      } else {
        state.pendingRequest = undefined;
      }
    }
  };

  const syncNode = (node: HostNode): void => {
    if (!isChannelStoreTag(node.tag)) {
      return;
    }
    const state = getOrCreateNodeState(node);

    if (state.pendingCommand) {
      const cmd = state.pendingCommand;
      state.pendingCommand = undefined;
      scheduleExecution(node, () => executeCommand(node, state, cmd));
    }

    if (state.pendingRequest) {
      const req = state.pendingRequest;
      state.pendingRequest = undefined;
      scheduleExecution(node, () => executeRequest(node, req));
    }
  };

  const removeNode = (node: HostNode): void => {
    if (nodeStates.delete(node.ref)) {
      notifyListeners();
    }
  };

  return {
    notifyPropWritten,
    syncNode,
    removeNode,
    setFixtures: (partial) => applyFixtures(partial, false),
    resetFixtures: () => applyFixtures({}, true),
    getFixtures: () => ({ ...fixtures }),
    getHistory: () => [...history],
    clearHistory: () => {
      history.length = 0;
      notifyListeners();
    },
    getSnapshot: () => ({
      mountedNodeCount: nodeStates.size,
      catalogCount: fixtures.catalog?.length ?? 0,
      purchasesCount: livePurchases.length,
      hasStoredCredData: storedCredData.length > 0,
      rfiCancelled: fixtures.userData === null,
      orderFailureMode: Boolean(fixtures.orderStatus && fixtures.orderStatus.status !== 1),
      historyCount: history.length,
    }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose: () => {
      disposed = true;
      for (const timer of activeTimers) {
        clearTimeout(timer);
      }
      activeTimers.clear();
      nodeStates.clear();
      listeners.clear();
    },
  };
}
