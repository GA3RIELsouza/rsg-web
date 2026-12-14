import "./runtime/autoInstall.js";

import type {
  AppBeaconName,
  DomNode,
  Registry,
  RemoteKeyEvent,
  RemoteKeyName,
  SuspendOrResumeReason,
} from "@roku-sdk/interfaces";
import type { JSX } from "@roku-sdk/solid";
import { createSignal, type Accessor, type Setter } from "solid-js";

import type { AudioTestHandle } from "./audio.js";
import {
  mountRsgApp,
  type MountedRsgApp,
  type MountHudOptions,
  type MountRsgAppOptions,
} from "./bootstrap.js";
import type { ChannelStoreController, ChannelStoreFixtures } from "./channelStore.js";
import type { DevHudHandle } from "./hud.js";
import {
  createKeyboardFocusBridge,
  type KeyboardFocusBridge,
} from "./input/focusBridge.js";
import type { HostNode } from "./nodes.js";
import {
  createFirmwareFetchEnvironment,
  installFirmwareFetch,
  isFirmwareFetchInstalled,
  restoreFirmwareFetch,
  type FirmwareFetchEnvironment,
  type FirmwareFetchError,
  type FirmwareFetchOptions,
} from "./runtime/firmwareFetch.js";
import {
  clearDevConsoleLogs,
  clearRecordedBeacons,
  clearRuntimeRegistry,
  clearSpeechLog,
  dispatchRuntimeInternetStatus,
  dispatchRuntimeLinkStatus,
  dispatchRuntimeLowGeneralMemory,
  dispatchRuntimeMemoryWarning,
  dispatchRuntimeResume,
  dispatchRuntimeScreensaverExited,
  dispatchRuntimeSuspend,
  ensureRuntimeShims,
  getDevConsoleLogs,
  getRecordedBeacons,
  getRuntimeLifecycleState,
  getRuntimeRegistry,
  getSpeechLog,
  installRuntimeShims,
  MEMORY_LEVEL,
  updateRuntimeResolution,
  type DevConsoleLogEntry,
  type DevConsoleLogLevel,
  type RuntimeLifecycleState,
  type SignalBeaconRecord,
  type SpeechLogEntry,
} from "./runtime/shims.js";
import {
  DEFAULT_STAGE_HEIGHT,
  DEFAULT_STAGE_WIDTH,
  type StageHandle,
} from "./stage.js";
import {
  getActiveFakeClock,
  installFakeClock,
  restoreFakeClock,
  type AdvanceClockOptions,
  type FakeClockHandle,
  type FakeClockOptions,
  type RunAllTimersAndFramesOptions,
} from "./testingClock.js";
import type { DomTreeHost } from "./treeApi.js";
import type { VideoTestHandle } from "./video.js";

export {
  clearDevConsoleLogs,
  clearRecordedBeacons,
  clearSpeechLog,
  createFirmwareFetchEnvironment,
  getActiveFakeClock,
  getDevConsoleLogs,
  getRecordedBeacons,
  getRuntimeLifecycleState as getLifecycleState,
  getSpeechLog,
  installFakeClock,
  installFirmwareFetch,
  isFirmwareFetchInstalled,
  restoreFakeClock,
  restoreFirmwareFetch,
  type AdvanceClockOptions,
  type DevConsoleLogEntry,
  type DevConsoleLogLevel,
  type FakeClockHandle,
  type FakeClockOptions,
  type FirmwareFetchEnvironment,
  type FirmwareFetchError,
  type FirmwareFetchOptions,
  type RunAllTimersAndFramesOptions,
  type RuntimeLifecycleState,
  type SignalBeaconRecord,
  type SpeechLogEntry,
};

export interface RenderRsgContext {
  keyEvent: Accessor<RemoteKeyEvent | null>;
  focusActive: Accessor<boolean>;
  setFocusActive: Setter<boolean>;
  setHandledKeys: (keys: Record<string, boolean>) => void;
}

export type RenderRsgUi = (ctx: RenderRsgContext) => DomNode | JSX.Element;

export interface RenderRsgOptions extends Omit<MountRsgAppOptions, "container"> {
  /** Custom container element. When omitted, a fresh `<div>` is appended to `document.body` and removed on unmount. */
  container?: HTMLElement;
  /** Initial `focusActive` signal value passed to `ctx.focusActive` (default: `true`). */
  initialFocusActive?: boolean;
  /** Optional custom desktop-to-remote key bindings forwarded to `createKeyboardFocusBridge`. */
  keyMap?: Record<string, RemoteKeyName>;
  /** Ignore keyboard events originating from editable controls (default: `true`). */
  ignoreEditableTargets?: boolean;
  /** Attach `focusBridge` to `window` keyboard listeners while mounted (default: `true`). */
  attachKeyboard?: boolean;
}

export interface PressRemoteKeyOptions {
  /** `"tap"` dispatches press `true` then `false` (default); `"down"` or `"up"` dispatches a single edge. */
  press?: "tap" | "down" | "up";
  /**
   * Automatically await transaction settlement after key dispatch.
   * Defaults to `true` when targeting a `RenderRsgResult`, or pass a custom async callback.
   */
  awaitTransaction?: boolean | (() => Promise<void>);
}

export interface PressRemoteKeyResult {
  handledDown: boolean;
  handledUp: boolean;
  handled: boolean;
}

export type RsgTextMatcher = string | RegExp;

export interface FindByRsgTextOptions {
  /**
   * When `false` (default), string matchers match any trimmed substring; when `true`, string matchers
   * require exact trimmed equality. RegExp matchers always run `.test()` against the trimmed text.
   */
  exact?: boolean;
  /** Include nodes hidden via `visible={false}` (default: `false`). */
  includeHidden?: boolean;
}

export interface WaitForTransactionOptions {
  /** Number of transaction + microtask flush cycles to await (default: `1`). */
  ticks?: number;
}

export interface WaitForOptions {
  /** Maximum time in ms to wait before rejecting (default: `1000`). */
  timeout?: number;
  /** Polling interval in ms between retry checks (default: `20`). */
  interval?: number;
  /** Optional root (`RenderRsgResult`, `MountedRsgApp`, or `ParentNode`) observed for DOM mutations and flushed for pending transactions. */
  target?: RsgQueryRoot;
  /** Customize the error thrown when `waitFor` times out. */
  onTimeout?: (error: Error) => Error;
}

export interface WaitForElementToBeRemovedOptions extends WaitForOptions {
  /** Treat RSG elements hidden via `visible={false}` as removed (default: `true`). Set `false` to require DOM disconnection. */
  treatHiddenAsRemoved?: boolean;
}

export interface AdvanceFramesOptions {
  /** Frame step in ms (default: active clock's `frameIntervalMs` or `1000 / 60`). */
  frameIntervalMs?: number;
  /** Optional mounted RSG view/app whose pending SceneGraph transaction will be awaited after advancement. */
  target?: RenderRsgResult | MountedRsgApp;
}

export interface CleanupRsgOptions {
  /** Clear all `Registry` (`localStorage` + in-memory) sections/keys (default: `true`). */
  resetRegistry?: boolean;
  /** Reinstall fresh default runtime singletons via `installRuntimeShims()` (default: `true`). */
  resetSingletons?: boolean;
  /** Restore any fake clock installed via `installFakeClock()` (default: `true`). */
  restoreClock?: boolean;
  /** Restore host `fetch` if `installFirmwareFetch()` was enabled during the test (default: `true`). */
  restoreFirmwareFetch?: boolean;
}

export type RegistrySeedData = Record<string, Record<string, string | null | undefined>>;

export interface SeedRegistryOptions {
  /** Clear existing Registry entries before writing `sections` (default: `false`). */
  clear?: boolean;
}

export type ChannelStoreMockTarget =
  | RenderRsgResult
  | MountedRsgApp
  | DomTreeHost
  | ChannelStoreController;

export interface TriggerLifecycleSuspendOptions {
  /** Suspend reason (default: `"home"`). */
  reason?: SuspendOrResumeReason;
  /** Optional mounted RSG view/app whose pending transaction will be awaited after dispatch. */
  target?: RenderRsgResult | MountedRsgApp;
}

export interface TriggerLifecycleResumeOptions {
  /** Resume reason (defaults to the last suspend reason or `"home"`). */
  reason?: SuspendOrResumeReason;
  /** Extra launchParams merged into `ResumeParams.launchParams`. */
  launchParams?: Record<string, string>;
  /** Optional mounted RSG view/app whose pending transaction will be awaited after dispatch. */
  target?: RenderRsgResult | MountedRsgApp;
}

export interface TriggerLifecycleResult {
  /** Whether an application lifecycle handler was registered and invoked. */
  handled: boolean;
  /** Current lifecycle state after dispatch. */
  state: RuntimeLifecycleState;
}

export type MemoryLevelInput = number | "low" | "normal" | "critical";

export type DeviceTestEvent =
  | { type: "linkStatus"; connected: boolean }
  | { type: "internetStatus"; connected: boolean }
  | { type: "network"; online?: boolean; linkStatus?: boolean; internetStatus?: boolean }
  | { type: "lowGeneralMemory"; level: MemoryLevelInput }
  | { type: "memoryWarning"; memoryUsagePercent: number }
  | { type: "screensaverExited"; exited?: boolean }
  | { type: "resolution"; width: number; height: number };

export interface DispatchDeviceEventOptions {
  /** Optional mounted RSG view/app whose pending transaction will be awaited after dispatch. */
  target?: RenderRsgResult | MountedRsgApp;
}

export interface ExpectBeaconOptions {
  /** Assert an exact emission count for the beacon name. */
  times?: number;
}

export interface GetAudioGuideUtterancesOptions {
  /** Include `TextToSpeech` entries in addition to `AudioGuide` (default: `false`). */
  includeTextToSpeech?: boolean;
  /** Include `"silence"` and `"flush"` entries in addition to `"say"` utterances (default: `false`). */
  includeControlEvents?: boolean;
}

export type RsgQueryRoot = RenderRsgResult | MountedRsgApp | ParentNode;

export interface RenderRsgResult {
  mounted: MountedRsgApp;
  container: HTMLElement;
  stage: StageHandle;
  host: DomTreeHost;
  channelStore: ChannelStoreController;
  getVideo: (id?: string) => VideoTestHandle | null;
  getAudio: (id?: string) => AudioTestHandle | null;
  focusBridge: KeyboardFocusBridge;
  hud?: DevHudHandle;
  keyEvent: Accessor<RemoteKeyEvent | null>;
  focusActive: Accessor<boolean>;
  setFocusActive: Setter<boolean>;
  setHandledKeys: (keys: Record<string, boolean>) => void;
  pressKey: (
    key: RemoteKeyName,
    options?: PressRemoteKeyOptions
  ) => Promise<PressRemoteKeyResult>;
  findById: (id: string) => HTMLElement;
  queryById: (id: string) => HTMLElement | null;
  findByText: (matcher: RsgTextMatcher, options?: FindByRsgTextOptions) => HTMLElement;
  queryByText: (matcher: RsgTextMatcher, options?: FindByRsgTextOptions) => HTMLElement | null;
  findAllByText: (matcher: RsgTextMatcher, options?: FindByRsgTextOptions) => HTMLElement[];
  queryAllByText: (matcher: RsgTextMatcher, options?: FindByRsgTextOptions) => HTMLElement[];
  waitForTransaction: (options?: WaitForTransactionOptions) => Promise<void>;
  getFocusedNode: () => HostNode | null;
  unmount: () => void;
}

const TEXT_NODE_SELECTOR = [
  '[data-rsg-node="label"]',
  '[data-rsg-node="simpleLabel"]',
  '[data-rsg-node="multiStyleLabel"]',
  '[data-rsg-node="scrollingLabel"]',
  '[data-rsg-node="scrollableText"]',
].join(", ");

const MAX_DIAGNOSTIC_ITEMS = 25;
const activeUnmounts = new Set<() => void>();
const activeViews = new Set<RenderRsgResult>();
let pendingChannelStoreFixtures: ChannelStoreFixtures | null = null;

function isRenderRsgResult(value: unknown): value is RenderRsgResult {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    "mounted" in (value as Record<string, unknown>) &&
    "focusBridge" in (value as Record<string, unknown>)
  );
}

function isMountedRsgApp(value: unknown): value is MountedRsgApp {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    "stage" in (value as Record<string, unknown>) &&
    "host" in (value as Record<string, unknown>) &&
    "awaitTransaction" in (value as Record<string, unknown>)
  );
}

function isDomTreeHost(value: unknown): value is DomTreeHost {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    "channelStore" in (value as Record<string, unknown>) &&
    "treeManipulationApi" in (value as Record<string, unknown>)
  );
}

function isChannelStoreController(value: unknown): value is ChannelStoreController {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    "setFixtures" in (value as Record<string, unknown>) &&
    "getHistory" in (value as Record<string, unknown>)
  );
}

function resolveQueryRoot(root: RsgQueryRoot): ParentNode {
  if (isRenderRsgResult(root)) {
    return root.stage.stage;
  }
  if (isMountedRsgApp(root)) {
    return root.stage.stage;
  }
  return root;
}

function isInsideHud(el: Element): boolean {
  return typeof el.closest === "function" && el.closest("[data-rsg-hud]") !== null;
}

function isHiddenRsgElement(el: HTMLElement): boolean {
  if (typeof el.closest === "function") {
    if (el.closest('[data-rsg-visible="false"]') !== null) {
      return true;
    }
    const dialogLayer = el.closest<HTMLElement>("[data-rsg-dialog-layer]");
    if (dialogLayer && dialogLayer.style.display === "none") {
      return true;
    }
  }
  return false;
}

function extractTextFromElement(el: HTMLElement): string {
  const lineEls = el.querySelectorAll<HTMLElement>("[data-rsg-label-line]");
  if (lineEls.length > 0) {
    return Array.from(lineEls)
      .map((line) => line.textContent ?? "")
      .join(" ")
      .trim();
  }
  return (el.textContent ?? "").trim();
}

function collectTextCandidates(
  searchRoot: ParentNode,
  includeHidden: boolean
): Array<{ element: HTMLElement; text: string }> {
  const seen = new Set<HTMLElement>();
  const results: Array<{ element: HTMLElement; text: string }> = [];

  const pushCandidate = (el: HTMLElement) => {
    if (seen.has(el) || isInsideHud(el)) {
      return;
    }
    if (!includeHidden && isHiddenRsgElement(el)) {
      return;
    }
    seen.add(el);
    results.push({ element: el, text: extractTextFromElement(el) });
  };

  for (const el of Array.from(searchRoot.querySelectorAll<HTMLElement>(TEXT_NODE_SELECTOR))) {
    pushCandidate(el);
  }

  for (const dialog of Array.from(searchRoot.querySelectorAll<HTMLElement>("[data-rsg-dialog]"))) {
    if (isInsideHud(dialog)) {
      continue;
    }
    for (const child of Array.from(dialog.children)) {
      if (!(child instanceof HTMLElement)) {
        continue;
      }
      if ("rsgDialogButtons" in child.dataset) {
        for (const btn of Array.from(
          child.querySelectorAll<HTMLElement>("[data-rsg-dialog-button]")
        )) {
          pushCandidate(btn);
        }
      } else if (child.tagName.toUpperCase() !== "INPUT") {
        pushCandidate(child);
      }
    }
  }

  return results;
}

function matchesText(text: string, matcher: RsgTextMatcher, exact: boolean): boolean {
  if (matcher instanceof RegExp) {
    if (matcher.global || matcher.sticky) {
      matcher.lastIndex = 0;
    }
    return matcher.test(text);
  }
  const needle = matcher.trim();
  return exact ? text === needle : text.includes(needle);
}

function formatDiagnosticList(items: string[]): string {
  if (items.length === 0) {
    return "(none)";
  }
  const shown = items.slice(0, MAX_DIAGNOSTIC_ITEMS).map((item) => JSON.stringify(item));
  const extra =
    items.length > MAX_DIAGNOSTIC_ITEMS ? ` ... (+${items.length - MAX_DIAGNOSTIC_ITEMS} more)` : "";
  return `${shown.join(", ")}${extra}`;
}

function formatMatcher(matcher: RsgTextMatcher): string {
  return matcher instanceof RegExp ? matcher.toString() : JSON.stringify(matcher);
}

function findDeepestFocusedNode(node: HostNode): HostNode | null {
  for (const child of node.children) {
    const found = findDeepestFocusedNode(child);
    if (found) {
      return found;
    }
  }
  return node.focused ? node : null;
}

async function flushTargetOrActiveViews(
  target?: RenderRsgResult | MountedRsgApp
): Promise<void> {
  if (target) {
    await waitForTransaction(target);
    return;
  }
  if (activeViews.size === 0) {
    await Promise.resolve();
    return;
  }
  for (const view of Array.from(activeViews)) {
    await view.waitForTransaction();
  }
}

export function queryByRsgId(root: RsgQueryRoot, id: string): HTMLElement | null {
  const searchRoot = resolveQueryRoot(root);
  const candidates = searchRoot.querySelectorAll<HTMLElement>("[data-rsg-id]");
  for (const el of Array.from(candidates)) {
    if (isInsideHud(el)) {
      continue;
    }
    if (el.dataset.rsgId === id) {
      return el;
    }
  }
  return null;
}

export function findByRsgId(root: RsgQueryRoot, id: string): HTMLElement {
  const found = queryByRsgId(root, id);
  if (found) {
    return found;
  }
  const searchRoot = resolveQueryRoot(root);
  const availableIds = Array.from(
    new Set(
      Array.from(searchRoot.querySelectorAll<HTMLElement>("[data-rsg-id]"))
        .filter((el) => !isInsideHud(el))
        .map((el) => el.dataset.rsgId)
        .filter((val): val is string => typeof val === "string" && val.length > 0)
    )
  );
  throw new Error(
    `Unable to find RSG node with data-rsg-id=${JSON.stringify(id)}. Available IDs: ${formatDiagnosticList(availableIds)}`
  );
}

export function queryAllByRsgText(
  root: RsgQueryRoot,
  matcher: RsgTextMatcher,
  options: FindByRsgTextOptions = {}
): HTMLElement[] {
  const searchRoot = resolveQueryRoot(root);
  const exact = options.exact === true;
  const includeHidden = options.includeHidden === true;
  const candidates = collectTextCandidates(searchRoot, includeHidden);
  return candidates
    .filter((entry) => matchesText(entry.text, matcher, exact))
    .map((entry) => entry.element);
}

export function findAllByRsgText(
  root: RsgQueryRoot,
  matcher: RsgTextMatcher,
  options: FindByRsgTextOptions = {}
): HTMLElement[] {
  const matches = queryAllByRsgText(root, matcher, options);
  if (matches.length > 0) {
    return matches;
  }
  const searchRoot = resolveQueryRoot(root);
  const snippets = collectTextCandidates(searchRoot, options.includeHidden === true)
    .map((entry) => entry.text)
    .filter((text) => text.length > 0);
  throw new Error(
    `Unable to find RSG text matching ${formatMatcher(matcher)}. Visible text nodes: ${formatDiagnosticList(snippets)}`
  );
}

export function queryByRsgText(
  root: RsgQueryRoot,
  matcher: RsgTextMatcher,
  options: FindByRsgTextOptions = {}
): HTMLElement | null {
  const matches = queryAllByRsgText(root, matcher, options);
  if (matches.length === 0) {
    return null;
  }
  if (matches.length > 1) {
    const snippets = matches.map((el) => extractTextFromElement(el));
    throw new Error(
      `Found ${matches.length} RSG text elements matching ${formatMatcher(matcher)} (${formatDiagnosticList(snippets)}). Use findAllByRsgText / queryAllByRsgText or pass { exact: true }.`
    );
  }
  return matches[0];
}

export function findByRsgText(
  root: RsgQueryRoot,
  matcher: RsgTextMatcher,
  options: FindByRsgTextOptions = {}
): HTMLElement {
  const match = queryByRsgText(root, matcher, options);
  if (match) {
    return match;
  }
  const searchRoot = resolveQueryRoot(root);
  const snippets = collectTextCandidates(searchRoot, options.includeHidden === true)
    .map((entry) => entry.text)
    .filter((text) => text.length > 0);
  throw new Error(
    `Unable to find RSG text matching ${formatMatcher(matcher)}. Visible text nodes: ${formatDiagnosticList(snippets)}`
  );
}

export async function waitForTransaction(
  target: RenderRsgResult | MountedRsgApp,
  options: WaitForTransactionOptions = {}
): Promise<void> {
  const mounted = isRenderRsgResult(target) ? target.mounted : target;
  const ticks = Math.max(1, Math.trunc(options.ticks ?? 1));
  for (let i = 0; i < ticks; i++) {
    await mounted.awaitTransaction();
    if (i + 1 < ticks) {
      await Promise.resolve();
    }
  }
}

// ─── Async & Timing Utilities ───────────────────────────────────────────────

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

export async function waitFor<T>(
  callback: () => T | Promise<T>,
  options: WaitForOptions = {}
): Promise<T> {
  const timeout =
    typeof options.timeout === "number" && Number.isFinite(options.timeout) && options.timeout >= 0
      ? options.timeout
      : 1000;
  const interval =
    typeof options.interval === "number" && Number.isFinite(options.interval) && options.interval > 0
      ? options.interval
      : 20;
  const target = options.target;
  const rsgTarget =
    isRenderRsgResult(target) || isMountedRsgApp(target) ? target : undefined;

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let inFlight = false;
    let recheckQueued = false;
    let lastError: Error | undefined;
    let observer: MutationObserver | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (pollTimer !== null) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
      if (timeoutTimer !== null) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
    };

    const succeed = (value: T) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(value);
    };

    const fail = (err: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(options.onTimeout ? options.onTimeout(err) : err);
    };

    const schedulePoll = () => {
      if (settled || pollTimer !== null) {
        return;
      }
      pollTimer = setTimeout(() => {
        pollTimer = null;
        void runCheck();
      }, interval);
    };

    const runCheck = async () => {
      if (settled) {
        return;
      }
      if (inFlight) {
        recheckQueued = true;
        return;
      }
      inFlight = true;
      try {
        if (rsgTarget) {
          await waitForTransaction(rsgTarget);
        }
        const result = await callback();
        succeed(result);
        return;
      } catch (err) {
        lastError = toError(err);
      } finally {
        inFlight = false;
      }

      if (settled) {
        return;
      }
      if (recheckQueued) {
        recheckQueued = false;
        queueMicrotask(() => {
          void runCheck();
        });
        return;
      }
      schedulePoll();
    };

    timeoutTimer = setTimeout(() => {
      const baseError = lastError ?? new Error(`Timed out in waitFor after ${timeout}ms.`);
      fail(baseError);
    }, timeout);

    if (typeof MutationObserver !== "undefined") {
      const observeRoot: Node | null = target
        ? resolveQueryRoot(target)
        : typeof document !== "undefined"
          ? document.body ?? document.documentElement
          : null;
      if (observeRoot) {
        try {
          observer = new MutationObserver(() => {
            if (!settled) {
              queueMicrotask(() => {
                void runCheck();
              });
            }
          });
          observer.observe(observeRoot, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true,
          });
        } catch {
          observer = null;
        }
      }
    }

    // Run immediately; if it fails before a pending microtask/transaction settles, schedule one microtask recheck.
    void runCheck().then(() => {
      if (!settled) {
        queueMicrotask(() => {
          void runCheck();
        });
      }
    });
  });
}

type RemovableElementInput =
  | Element
  | null
  | undefined
  | ReadonlyArray<Element | null | undefined>;

function normalizeElements(value: RemovableElementInput): Element[] {
  if (!value) {
    return [];
  }
  if (Array.isArray(value)) {
    return value.filter((item): item is Element => Boolean(item));
  }
  return [value as Element];
}

function isElementRemoved(el: Element, treatHiddenAsRemoved: boolean): boolean {
  if (!el.isConnected) {
    return true;
  }
  if (treatHiddenAsRemoved && typeof HTMLElement !== "undefined" && el instanceof HTMLElement) {
    return isHiddenRsgElement(el);
  }
  return false;
}

export async function waitForElementToBeRemoved<T extends RemovableElementInput>(
  callback: T | (() => T),
  options: WaitForElementToBeRemovedOptions = {}
): Promise<void> {
  const { treatHiddenAsRemoved = true, ...waitOptions } = options;
  const isFn = typeof callback === "function";

  const initialRaw = isFn ? (callback as () => T)() : callback;
  const initialElements = normalizeElements(initialRaw);
  const hasPresentInitial = initialElements.some(
    (el) => !isElementRemoved(el, treatHiddenAsRemoved)
  );
  if (!hasPresentInitial) {
    throw new Error(
      "The element(s) given to waitForElementToBeRemoved are already removed. Ensure the element exists before waiting for removal."
    );
  }

  await waitFor(() => {
    if (isFn) {
      let currentRaw: T;
      try {
        currentRaw = (callback as () => T)();
      } catch {
        // Getter threw (e.g. `() => view.findByText("Loading")`), meaning the element is gone.
        return;
      }
      const currentElements = normalizeElements(currentRaw);
      const stillPresent = currentElements.some(
        (el) => !isElementRemoved(el, treatHiddenAsRemoved)
      );
      if (stillPresent) {
        throw new Error(
          "Timed out in waitForElementToBeRemoved: element(s) are still present in the document."
        );
      }
      return;
    }

    const stillPresent = initialElements.some(
      (el) => !isElementRemoved(el, treatHiddenAsRemoved)
    );
    if (stillPresent) {
      throw new Error(
        "Timed out in waitForElementToBeRemoved: element(s) are still present in the document."
      );
    }
  }, waitOptions);
}

export async function advanceAnimationFrames(
  frames = 1,
  options: AdvanceFramesOptions = {}
): Promise<void> {
  const count = Math.trunc(frames);
  if (!Number.isFinite(count) || count < 0) {
    throw new RangeError(
      `advanceAnimationFrames requires a non-negative integer frame count (got ${frames}).`
    );
  }

  const clock = getActiveFakeClock();
  if (clock) {
    await clock.advanceFrames(count, {
      frameIntervalMs: options.frameIntervalMs,
      afterAdvance: () => flushTargetOrActiveViews(options.target),
    });
    return;
  }

  const fallbackDelay =
    typeof options.frameIntervalMs === "number" && options.frameIntervalMs > 0
      ? options.frameIntervalMs
      : 1000 / 60;

  for (let i = 0; i < count; i++) {
    await new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(() => resolve(), fallbackDelay);
      }
    });
    await Promise.resolve();
  }

  await flushTargetOrActiveViews(options.target);
}

export async function advanceTime(
  ms: number,
  options: AdvanceFramesOptions = {}
): Promise<void> {
  const clock = getActiveFakeClock();
  if (!clock) {
    throw new Error(
      "advanceTime() requires a deterministic fake clock. Call installFakeClock() first (or use vi.useFakeTimers())."
    );
  }
  await clock.advanceTime(ms, {
    frameIntervalMs: options.frameIntervalMs,
    afterAdvance: () => flushTargetOrActiveViews(options.target),
  });
}

// ─── Scenario & Isolation Helpers ───────────────────────────────────────────

export function clearRegistry(prefix?: string): void {
  clearRuntimeRegistry(prefix);
}

export function seedRegistry(
  sections: RegistrySeedData,
  options: SeedRegistryOptions = {}
): Registry {
  ensureRuntimeShims();
  if (options.clear === true) {
    clearRuntimeRegistry();
  }
  const registry = getRuntimeRegistry();
  if (!registry) {
    throw new Error("Runtime Registry singleton is unavailable.");
  }
  for (const [sectionName, entries] of Object.entries(sections)) {
    const section = registry.create(sectionName);
    for (const [key, value] of Object.entries(entries)) {
      if (value === null || value === undefined) {
        section.delete(key);
      } else {
        section.write(key, value);
      }
    }
  }
  return registry;
}

export function mockChannelStore(fixtures: Partial<ChannelStoreFixtures>): ChannelStoreFixtures;
export function mockChannelStore(
  target: ChannelStoreMockTarget,
  fixtures: Partial<ChannelStoreFixtures>
): ChannelStoreController;
export function mockChannelStore(
  targetOrFixtures: ChannelStoreMockTarget | Partial<ChannelStoreFixtures>,
  maybeFixtures?: Partial<ChannelStoreFixtures>
): ChannelStoreController | ChannelStoreFixtures {
  if (maybeFixtures !== undefined) {
    const controller = isRenderRsgResult(targetOrFixtures)
      ? targetOrFixtures.channelStore
      : isMountedRsgApp(targetOrFixtures)
        ? targetOrFixtures.host.channelStore
        : isDomTreeHost(targetOrFixtures)
          ? targetOrFixtures.channelStore
          : isChannelStoreController(targetOrFixtures)
            ? targetOrFixtures
            : null;
    if (!controller) {
      throw new Error(
        "mockChannelStore(target, fixtures) requires a RenderRsgResult, MountedRsgApp, DomTreeHost, or ChannelStoreController target."
      );
    }
    controller.setFixtures(maybeFixtures);
    return controller;
  }

  const fixtures = targetOrFixtures as Partial<ChannelStoreFixtures>;
  pendingChannelStoreFixtures = {
    ...(pendingChannelStoreFixtures ?? {}),
    ...fixtures,
  };
  for (const view of activeViews) {
    view.channelStore.setFixtures(fixtures);
  }
  return { ...pendingChannelStoreFixtures };
}

export async function triggerLifecycleSuspend(
  reasonOrOptions?: SuspendOrResumeReason | TriggerLifecycleSuspendOptions
): Promise<TriggerLifecycleResult> {
  const options: TriggerLifecycleSuspendOptions =
    typeof reasonOrOptions === "string"
      ? { reason: reasonOrOptions }
      : (reasonOrOptions ?? {});
  const handled = dispatchRuntimeSuspend(options.reason ?? "home");
  await flushTargetOrActiveViews(options.target);
  return {
    handled,
    state: getRuntimeLifecycleState(),
  };
}

export async function triggerLifecycleResume(
  reasonOrOptions?: SuspendOrResumeReason | TriggerLifecycleResumeOptions,
  extraLaunchParams?: Record<string, string>
): Promise<TriggerLifecycleResult> {
  const options: TriggerLifecycleResumeOptions =
    typeof reasonOrOptions === "string"
      ? { reason: reasonOrOptions, launchParams: extraLaunchParams }
      : (reasonOrOptions ?? {});
  const handled = dispatchRuntimeResume(options.reason, options.launchParams);
  await flushTargetOrActiveViews(options.target);
  return {
    handled,
    state: getRuntimeLifecycleState(),
  };
}

function normalizeMemoryLevel(level: MemoryLevelInput): number {
  if (typeof level === "number") {
    return level;
  }
  switch (level) {
    case "low":
      return MEMORY_LEVEL.LOW;
    case "critical":
      return MEMORY_LEVEL.CRITICAL;
    case "normal":
    default:
      return MEMORY_LEVEL.NORMAL;
  }
}

export async function dispatchDeviceEvent(
  event: DeviceTestEvent,
  options: DispatchDeviceEventOptions = {}
): Promise<boolean> {
  ensureRuntimeShims();
  let handled = false;

  switch (event.type) {
    case "linkStatus":
      handled = dispatchRuntimeLinkStatus(event.connected);
      break;
    case "internetStatus":
      handled = dispatchRuntimeInternetStatus(event.connected);
      break;
    case "network": {
      const linkVal = event.linkStatus ?? event.online;
      const inetVal = event.internetStatus ?? event.online;
      if (typeof linkVal === "boolean") {
        handled = dispatchRuntimeLinkStatus(linkVal) || handled;
      }
      if (typeof inetVal === "boolean") {
        handled = dispatchRuntimeInternetStatus(inetVal) || handled;
      }
      break;
    }
    case "lowGeneralMemory":
      handled = dispatchRuntimeLowGeneralMemory(normalizeMemoryLevel(event.level));
      break;
    case "memoryWarning":
      handled = dispatchRuntimeMemoryWarning({
        memoryUsagePercent: event.memoryUsagePercent,
      });
      break;
    case "screensaverExited":
      handled = dispatchRuntimeScreensaverExited(event.exited ?? true);
      break;
    case "resolution":
      updateRuntimeResolution(event.width, event.height);
      handled = true;
      break;
  }

  await flushTargetOrActiveViews(options.target);
  return handled;
}

export function expectBeacon(
  name: AppBeaconName | string,
  options: ExpectBeaconOptions & { times: 0 }
): undefined;
export function expectBeacon(
  name: AppBeaconName | string,
  options?: ExpectBeaconOptions
): SignalBeaconRecord;
export function expectBeacon(
  name: AppBeaconName | string,
  options: ExpectBeaconOptions = {}
): SignalBeaconRecord | undefined {
  const all = getRecordedBeacons();
  const matches = all.filter((entry) => entry.name === name);
  const recordedNames = all.map((entry) => entry.name);

  if (options.times !== undefined) {
    if (matches.length !== options.times) {
      throw new Error(
        `Expected beacon ${JSON.stringify(name)} to be signaled ${options.times} time(s), but received ${matches.length}. Recorded beacons: ${formatDiagnosticList(recordedNames)}`
      );
    }
    return matches.length > 0 ? matches[matches.length - 1] : undefined;
  }

  if (matches.length === 0) {
    throw new Error(
      `Expected beacon ${JSON.stringify(name)} to have been signaled, but it was not recorded. Recorded beacons: ${formatDiagnosticList(recordedNames)}`
    );
  }

  return matches[matches.length - 1];
}

export function getAudioGuideUtterances(
  options: GetAudioGuideUtterancesOptions = {}
): SpeechLogEntry[] {
  const includeTextToSpeech = options.includeTextToSpeech === true;
  const includeControlEvents = options.includeControlEvents === true;
  return getSpeechLog().filter((entry) => {
    if (!includeTextToSpeech && entry.source !== "audioGuide") {
      return false;
    }
    if (!includeControlEvents && entry.type !== "say") {
      return false;
    }
    return true;
  });
}

// ─── Remote Input & Rendering ───────────────────────────────────────────────

export async function pressRemoteKey(
  target: RenderRsgResult | KeyboardFocusBridge,
  key: RemoteKeyName,
  options: PressRemoteKeyOptions = {}
): Promise<PressRemoteKeyResult> {
  const isView = isRenderRsgResult(target);
  const bridge = isView ? target.focusBridge : target;
  const mode = options.press ?? "tap";

  let handledDown = false;
  let handledUp = false;

  if (mode === "tap" || mode === "down") {
    handledDown = bridge.dispatchKey(key, true);
  }
  if (mode === "tap" || mode === "up") {
    handledUp = bridge.dispatchKey(key, false);
  }

  if (typeof options.awaitTransaction === "function") {
    await options.awaitTransaction();
  } else if (options.awaitTransaction !== false && isView) {
    await target.waitForTransaction();
  }

  return {
    handledDown,
    handledUp,
    handled: handledDown || handledUp,
  };
}

export async function renderRsg(
  ui: RenderRsgUi,
  options: RenderRsgOptions = {}
): Promise<RenderRsgResult> {
  const {
    container: providedContainer,
    initialFocusActive = true,
    keyMap,
    ignoreEditableTargets,
    attachKeyboard = true,
    onModalOpenChange: userOnModalOpenChange,
    errorOverlay = false,
    hud: rawHud,
    channelStore: explicitChannelStore,
    ...restMountOptions
  } = options;

  let container = providedContainer;
  let ownsContainer = false;
  if (!container) {
    if (typeof document === "undefined" || !document.body) {
      throw new Error(
        "renderRsg requires a DOM environment (e.g. Vitest happy-dom or Browser Mode) or an explicit options.container."
      );
    }
    container = document.createElement("div");
    // Size the auto-created host container to the logical TV stage so real browsers render at 1:1 scale.
    const stageWidth = restMountOptions.stage?.width ?? DEFAULT_STAGE_WIDTH;
    const stageHeight = restMountOptions.stage?.height ?? DEFAULT_STAGE_HEIGHT;
    container.style.width = `${stageWidth}px`;
    container.style.height = `${stageHeight}px`;
    document.body.appendChild(container);
    ownsContainer = true;
  }

  const [keyEvent, setKeyEvent] = createSignal<RemoteKeyEvent | null>(null);
  const [focusActive, setFocusActive] = createSignal<boolean>(initialFocusActive);
  let handledKeys: Record<string, boolean> | undefined;

  const setHandledKeys = (keys: Record<string, boolean>) => {
    handledKeys = keys;
  };

  let mounted: MountedRsgApp | undefined;

  const focusBridge = createKeyboardFocusBridge({
    onKeyEvent: (event) => setKeyEvent(event),
    getHost: () => mounted?.host,
    isFocusActive: () => focusActive(),
    getHandledKeys: () => handledKeys,
    keyMap,
    ignoreEditableTargets,
  });

  const attachTarget = container.ownerDocument?.defaultView;
  if (attachKeyboard && attachTarget) {
    focusBridge.attach(attachTarget);
  }

  let hudOption: boolean | MountHudOptions | undefined = rawHud;
  if (rawHud === true) {
    hudOption = { focusBridge };
  } else if (rawHud && typeof rawHud === "object") {
    hudOption = { focusBridge, ...rawHud };
  }

  const mergedChannelStore: ChannelStoreFixtures | undefined =
    pendingChannelStoreFixtures || explicitChannelStore
      ? {
          ...(pendingChannelStoreFixtures ?? {}),
          ...(explicitChannelStore ?? {}),
        }
      : undefined;

  const ctx: RenderRsgContext = {
    keyEvent,
    focusActive,
    setFocusActive,
    setHandledKeys,
  };

  try {
    mounted = mountRsgApp(() => ui(ctx), {
      ...restMountOptions,
      container,
      errorOverlay,
      hud: hudOption,
      channelStore: mergedChannelStore,
      onModalOpenChange: (isOpen) => {
        setFocusActive(!isOpen);
        userOnModalOpenChange?.(isOpen);
      },
    });
  } catch (err) {
    focusBridge.detach();
    if (ownsContainer) {
      container.remove();
    }
    throw err;
  }

  let resultRef: RenderRsgResult | undefined;
  let unmounted = false;
  const unmount = () => {
    if (unmounted) {
      return;
    }
    unmounted = true;
    activeUnmounts.delete(unmount);
    if (resultRef) {
      activeViews.delete(resultRef);
    }
    focusBridge.detach();
    mounted.dispose();
    if (ownsContainer) {
      container.remove();
    }
  };

  activeUnmounts.add(unmount);

  try {
    await mounted.awaitTransaction();
  } catch (err) {
    unmount();
    throw err;
  }

  const result: RenderRsgResult = {
    mounted,
    container,
    stage: mounted.stage,
    host: mounted.host,
    channelStore: mounted.host.channelStore,
    getVideo: (id?: string) => mounted.host.videoController.getTestHandle(id),
    getAudio: (id?: string) => mounted.host.audioController.getTestHandle(id),
    focusBridge,
    hud: mounted.hud,
    keyEvent,
    focusActive,
    setFocusActive,
    setHandledKeys,
    pressKey: (key, pressOptions) => pressRemoteKey(result, key, pressOptions),
    findById: (id) => findByRsgId(result, id),
    queryById: (id) => queryByRsgId(result, id),
    findByText: (matcher, textOptions) => findByRsgText(result, matcher, textOptions),
    queryByText: (matcher, textOptions) => queryByRsgText(result, matcher, textOptions),
    findAllByText: (matcher, textOptions) => findAllByRsgText(result, matcher, textOptions),
    queryAllByText: (matcher, textOptions) => queryAllByRsgText(result, matcher, textOptions),
    waitForTransaction: (waitOptions) => waitForTransaction(result, waitOptions),
    getFocusedNode: () =>
      mounted.host.getFocusedNode() ?? findDeepestFocusedNode(mounted.host.rootNode),
    unmount,
  };

  resultRef = result;
  activeViews.add(result);

  return result;
}

export function getVideoTestHandle(
  target: RenderRsgResult | MountedRsgApp | DomTreeHost,
  id?: string
): VideoTestHandle | null {
  const host = isRenderRsgResult(target)
    ? target.host
    : isMountedRsgApp(target)
      ? target.host
      : target;
  return host.videoController.getTestHandle(id);
}

export function getAudioTestHandle(
  target: RenderRsgResult | MountedRsgApp | DomTreeHost,
  id?: string
): AudioTestHandle | null {
  const host = isRenderRsgResult(target)
    ? target.host
    : isMountedRsgApp(target)
      ? target.host
      : target;
  return host.audioController.getTestHandle(id);
}

export function cleanupRsg(options: CleanupRsgOptions = {}): void {
  const toUnmount = Array.from(activeUnmounts);
  activeUnmounts.clear();
  activeViews.clear();
  for (const unmount of toUnmount) {
    unmount();
  }

  pendingChannelStoreFixtures = null;

  if (options.restoreClock !== false) {
    restoreFakeClock();
  }
  if (options.restoreFirmwareFetch !== false) {
    restoreFirmwareFetch();
  }
  if (options.resetRegistry !== false) {
    clearRuntimeRegistry();
  }
  if (options.resetSingletons !== false) {
    clearDevConsoleLogs();
    installRuntimeShims();
  }
}
