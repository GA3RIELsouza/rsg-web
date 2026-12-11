import "./runtime/autoInstall";

import type { DomNode, RemoteKeyEvent, RemoteKeyName } from "@roku-sdk/interfaces";
import type { JSX } from "@roku-sdk/solid";
import { createSignal, type Accessor, type Setter } from "solid-js";

import {
  mountRsgApp,
  type MountedRsgApp,
  type MountHudOptions,
  type MountRsgAppOptions,
} from "./bootstrap";
import type { ChannelStoreController } from "./channelStore";
import type { DevHudHandle } from "./hud";
import {
  createKeyboardFocusBridge,
  type KeyboardFocusBridge,
} from "./input/focusBridge";
import type { HostNode } from "./nodes";
import type { StageHandle } from "./stage";
import type { DomTreeHost } from "./treeApi";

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

export type RsgQueryRoot = RenderRsgResult | MountedRsgApp | ParentNode;

export interface RenderRsgResult {
  mounted: MountedRsgApp;
  container: HTMLElement;
  stage: StageHandle;
  host: DomTreeHost;
  channelStore: ChannelStoreController;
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
  const extra = items.length > MAX_DIAGNOSTIC_ITEMS ? ` ... (+${items.length - MAX_DIAGNOSTIC_ITEMS} more)` : "";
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
    ...restMountOptions
  } = options;

  let container = providedContainer;
  let ownsContainer = false;
  if (!container) {
    if (typeof document === "undefined" || !document.body) {
      throw new Error(
        "renderRsg requires a DOM environment (e.g. Vitest happy-dom) or an explicit options.container."
      );
    }
    container = document.createElement("div");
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

  let unmounted = false;
  const unmount = () => {
    if (unmounted) {
      return;
    }
    unmounted = true;
    activeUnmounts.delete(unmount);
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
    getFocusedNode: () => mounted.host.getFocusedNode() ?? findDeepestFocusedNode(mounted.host.rootNode),
    unmount,
  };

  return result;
}

export function cleanupRsg(): void {
  const toUnmount = Array.from(activeUnmounts);
  activeUnmounts.clear();
  for (const unmount of toUnmount) {
    unmount();
  }
}
