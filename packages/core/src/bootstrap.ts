import "./runtime/autoInstall.js";

import { registerInternStringApi, stringInterner } from "@roku-sdk/common/string-interner";
import { registerPreCommitHook, registerTransactionApi } from "@roku-sdk/common/transaction";
import type { AnchorNode, DomNode } from "@roku-sdk/interfaces";
import { ErrorBoundary, makeSolidRenderer, type JSX } from "@roku-sdk/solid";
import { provideRenderAnchor } from "@roku-sdk/solid/internal";
import { makeStructuredDataHandler } from "@roku-sdk/ts-core";
import { createComponent } from "solid-js";

import type { ChannelStoreFixtures } from "./channelStore.js";
import type { DiagnosticsOptions } from "./diagnostics.js";
import {
  createErrorOverlay,
  normalizeOverlayError,
  type ErrorOverlayHandle,
} from "./errorOverlay.js";
import {
  attachDevHud,
  type DevHudHandle,
  type DevHudOptions,
  type DevHudStateSnapshot,
} from "./hud.js";
import { registerFontMeasureHost } from "./runtime/fontMeasure.js";
import {
  attachNativeBridgeHost,
  getCapturedSetupApi,
  getDeclaredMainComponents,
  getPrimaryDeclaredMainComponent,
  getSharedStringInterner,
} from "./runtime/nativeBridge.js";
import {
  installRuntimeShims,
  subscribeUnsupportedSingletons,
  updateRuntimeResolution,
  type RuntimeShimOptions,
} from "./runtime/shims.js";
import { createStage, type StageHandle, type StageOptions } from "./stage.js";
import { createBrowserTransactionApi } from "./transaction.js";
import { createDomTreeHost, type DomTreeHost } from "./treeApi.js";
import type { VideoStreamingAdapter } from "./videoAdapters.js";

export type MountHudOptions = Omit<DevHudOptions, "stage" | "host">;

export interface MountErrorOverlayOptions {
  /** Capture unhandled `error` and `unhandledrejection` window events while mounted (default: true). */
  captureGlobalErrors?: boolean;
  /** Optional observer called whenever the overlay displays an error. */
  onError?: (error: Error) => void;
  /** Custom handler for the overlay's Reload button (defaults to `window.location.reload()`). */
  onReload?: () => void;
}

export interface MountRsgAppOptions {
  container: HTMLElement;
  stage?: StageOptions;
  runtime?: RuntimeShimOptions;
  pkgBaseUrl?: string;
  onModalOpenChange?: (isOpen: boolean) => void;
  hud?: boolean | MountHudOptions;
  /** Optional runtime diagnostics configuration (console warnings default to false). */
  diagnostics?: DiagnosticsOptions;
  /** Optional initial `<ChannelStore>` (`<channelStoreExt>`) mock fixtures. */
  channelStore?: ChannelStoreFixtures;
  /** Optional opt-in non-DRM streaming playback adapters (e.g. `createHlsJsAdapter()`, `createDashJsAdapter()`). */
  videoAdapters?: VideoStreamingAdapter[];
  /**
   * Wrap the mounted tree in a SolidJS `ErrorBoundary` and render an in-stage error overlay
   * with stack trace + Retry/Reload buttons on render or runtime errors (default: true).
   */
  errorOverlay?: boolean | MountErrorOverlayOptions;
}

export interface MountedRsgApp {
  anchorNode: AnchorNode;
  stage: StageHandle;
  host: DomTreeHost;
  hud?: DevHudHandle;
  errorOverlay?: ErrorOverlayHandle;
  awaitTransaction: () => Promise<void>;
  isModalOpen: () => boolean;
  dispose: () => void;
}

export interface HmrHotContext {
  data: Record<string, unknown>;
  dispose: (cb: (data: Record<string, unknown>) => void) => void;
}

export interface MountRsgAppHmrOptions extends MountRsgAppOptions {
  /** Vite `import.meta.hot` context used to persist Dev HUD state and dispose cleanly on HMR. */
  hot?: HmrHotContext;
  /** Key in `hot.data` where the Dev HUD state snapshot is stored (default: "__rsgWebHudState"). */
  stateKey?: string;
  /** Optional cleanup hook called right before `mounted.dispose()` during HMR disposal. */
  onBeforeDispose?: () => void;
}

export const DEFAULT_HMR_HUD_STATE_KEY = "__rsgWebHudState";

export function captureHudState(mounted: MountedRsgApp | null | undefined): DevHudStateSnapshot | null {
  return mounted?.hud?.getState() ?? null;
}

export function applyHudStateToMountOptions(
  options: MountRsgAppOptions,
  savedState: Partial<DevHudStateSnapshot> | null | undefined
): MountRsgAppOptions {
  if (!savedState) {
    return options;
  }

  const nextStage: StageOptions | undefined =
    savedState.resolution &&
    savedState.resolution.width > 0 &&
    savedState.resolution.height > 0
      ? {
          ...options.stage,
          width: savedState.resolution.width,
          height: savedState.resolution.height,
        }
      : options.stage;

  let nextHud = options.hud;
  if (options.hud) {
    const hudObj: MountHudOptions = typeof options.hud === "object" ? options.hud : {};
    nextHud = {
      ...hudObj,
      defaultOpen: savedState.isOpen ?? hudObj.defaultOpen,
      defaultFocusBounds: savedState.focusBoundsEnabled ?? hudObj.defaultFocusBounds,
      defaultSafeAreaGuides: savedState.safeAreaGuidesEnabled ?? hudObj.defaultSafeAreaGuides,
      initialState: savedState,
    };
  }

  return {
    ...options,
    stage: nextStage,
    hud: nextHud,
  };
}

export function mountRsgAppWithHmr(
  component: () => DomNode | JSX.Element,
  options: MountRsgAppHmrOptions
): MountedRsgApp {
  const { hot, stateKey = DEFAULT_HMR_HUD_STATE_KEY, onBeforeDispose, ...mountOptions } = options;
  const savedState = (hot?.data?.[stateKey] as DevHudStateSnapshot | null | undefined) ?? null;
  const mounted = mountRsgApp(component, applyHudStateToMountOptions(mountOptions, savedState));

  if (hot) {
    hot.dispose((data) => {
      data[stateKey] = captureHudState(mounted);
      onBeforeDispose?.();
      mounted.dispose();
    });
  }

  return mounted;
}

export function mountRsgApp(
  component: () => DomNode | JSX.Element,
  options: MountRsgAppOptions
): MountedRsgApp {
  installRuntimeShims({
    ...options.runtime,
    ...(options.pkgBaseUrl !== undefined ? { pkgBaseUrl: options.pkgBaseUrl } : {}),
  });

  const transactionApi = createBrowserTransactionApi();
  const interner = getSharedStringInterner();
  registerTransactionApi(transactionApi);
  registerInternStringApi(interner);

  const incomingSDApi = makeStructuredDataHandler();
  const outgoingSDApi = makeStructuredDataHandler();

  const stage = createStage(options.container, options.stage);
  if (
    (options.stage?.width !== undefined || options.stage?.height !== undefined) &&
    options.runtime?.deviceInfo?.videoMode === undefined
  ) {
    updateRuntimeResolution(stage.width, stage.height);
  }
  const host = createDomTreeHost(stage.root, incomingSDApi, outgoingSDApi, {
    stage: stage.stage,
    stageWidth: stage.width,
    stageHeight: stage.height,
    pkgBaseUrl: options.pkgBaseUrl,
    defaultFontFamily: stage.fontFamily,
    onModalOpenChange: options.onModalOpenChange,
    diagnostics: options.diagnostics,
    channelStore: options.channelStore,
    videoAdapters: options.videoAdapters,
  });

  const detachNativeBridge = attachNativeBridgeHost({
    transactionApi,
    treeManipulationApi: host.treeManipulationApi,
    outgoingSDApi,
  });

  const unsubscribeResolution = stage.onResolutionChange((w, h) => {
    host.setStageSize(w, h);
  });

  const unregisterFontMeasureHost = registerFontMeasureHost({
    resolveFontNode: (ref) => host.getNode(ref),
    getDocument: () => options.container.ownerDocument ?? null,
    getPkgBaseUrl: () => options.pkgBaseUrl ?? "",
    getDefaultFontFamily: () => stage.fontFamily,
  });

  const errorOverlayEnabled = options.errorOverlay !== false;
  const errorOverlayConfig: MountErrorOverlayOptions =
    typeof options.errorOverlay === "object" ? options.errorOverlay : {};
  const errorOverlay = errorOverlayEnabled
    ? createErrorOverlay({
        stage,
        onReload: errorOverlayConfig.onReload,
      })
    : undefined;

  const hud = options.hud
    ? attachDevHud({
        stage,
        host,
        ...(typeof options.hud === "object" ? options.hud : {}),
      })
    : undefined;

  let active = true;
  const unsubscribeUnsupportedSingletons = subscribeUnsupportedSingletons(
    ({ singletonName, message }) => {
      if (!active) {
        return;
      }
      host.recordDiagnostic({
        category: "unsupported-singleton",
        severity: "error",
        singletonName,
        message,
      });
    }
  );
  registerPreCommitHook(() => {
    // @roku-sdk/common preCommit hooks cannot be unregistered, so guard after dispose.
    if (active) {
      host.commitTransaction();
    }
  });

  const win = options.container.ownerDocument?.defaultView;
  const captureGlobalErrors =
    Boolean(errorOverlay) && errorOverlayConfig.captureGlobalErrors !== false;

  const onWindowError = (event: ErrorEvent) => {
    if (!active || !errorOverlay) {
      return;
    }
    const err = normalizeOverlayError(event.error ?? event.message ?? "Unhandled runtime error");
    errorOverlay.show(err);
    errorOverlayConfig.onError?.(err);
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    if (!active || !errorOverlay) {
      return;
    }
    const err = normalizeOverlayError(event.reason ?? "Unhandled promise rejection");
    errorOverlay.show(err);
    errorOverlayConfig.onError?.(err);
  };

  if (captureGlobalErrors && win) {
    win.addEventListener("error", onWindowError);
    win.addEventListener("unhandledrejection", onUnhandledRejection);
  }

  const docFonts = options.container.ownerDocument?.fonts;
  const onFontsLoaded = () => {
    if (active) {
      host.resyncAll();
    }
  };
  if (docFonts) {
    if (docFonts.ready) {
      void docFonts.ready.then(onFontsLoaded);
    }
    if (typeof docFonts.addEventListener === "function") {
      docFonts.addEventListener("loadingdone", onFontsLoaded);
    }
  }

  const solidRenderer = makeSolidRenderer(host.treeManipulationApi, incomingSDApi, outgoingSDApi);
  host.setFieldChangeHandler(solidRenderer.tmFieldChangeHandlerApi);

  const renderRoot = (): JSX.Element => {
    if (!errorOverlay) {
      return (component as () => JSX.Element)();
    }
    return createComponent(ErrorBoundary, {
      fallback: (rawErr: unknown, reset: () => void) => {
        const err = normalizeOverlayError(rawErr);
        errorOverlay.show(err, reset);
        errorOverlayConfig.onError?.(err);
        return null;
      },
      get children() {
        return (component as () => JSX.Element)();
      },
    });
  };

  const disposeSolid = solidRenderer.renderer.render(
    () => provideRenderAnchor(host.anchorNode, renderRoot) as unknown as DomNode,
    host.anchorNode
  );

  return {
    anchorNode: host.anchorNode,
    stage,
    host,
    hud,
    errorOverlay,
    awaitTransaction: transactionApi.awaitTransaction,
    isModalOpen: () => host.isModalOpen(),
    dispose: () => {
      if (!active) {
        return;
      }
      active = false;
      if (captureGlobalErrors && win) {
        win.removeEventListener("error", onWindowError);
        win.removeEventListener("unhandledrejection", onUnhandledRejection);
      }
      if (docFonts && typeof docFonts.removeEventListener === "function") {
        docFonts.removeEventListener("loadingdone", onFontsLoaded);
      }
      errorOverlay?.destroy();
      hud?.destroy();
      unregisterFontMeasureHost();
      unsubscribeUnsupportedSingletons();
      unsubscribeResolution();
      disposeSolid();
      detachNativeBridge();
      host.dispose();
      stage.destroy();
    },
  };
}

/**
 * Mounts an RSG 2.0 application that registered its root component via `main(() => registerAnchorNode(...))`
 * or `main(() => declareTsComponent(...))` (the canonical `src/index.ts` entry pattern used by `rk create`
 * and official Roku RSG 2.0 apps).
 */
export function mountRegisteredMainApp(
  options: MountRsgAppOptions,
  componentName?: string
): MountedRsgApp {
  const setupApi = getCapturedSetupApi();
  const target = componentName
    ? getDeclaredMainComponents().find((entry) => entry.name === componentName) ?? null
    : getPrimaryDeclaredMainComponent();

  if (!setupApi?.anchorNode || !target) {
    throw new Error(
      `[rsg-web] No RSG 2.0 component was registered via main(() => registerAnchorNode(...) / declareTsComponent(...))` +
        (componentName ? ` matching "${componentName}".` : ".")
    );
  }

  installRuntimeShims({
    ...options.runtime,
    ...(options.pkgBaseUrl !== undefined ? { pkgBaseUrl: options.pkgBaseUrl } : {}),
  });

  const transactionApi = createBrowserTransactionApi();
  registerTransactionApi(transactionApi);
  // Do NOT re-call registerInternStringApi() here: `main()` already registered the shared
  // InternStringApi via `@roku-sdk/ts-core`'s `setUp()`, and re-registering wipes
  // `@roku-sdk/common/string-interner`'s internal ref->string cache.

  const incomingSDApi = setupApi.structuredData ?? makeStructuredDataHandler();
  const outgoingSDApi = makeStructuredDataHandler();

  const stage = createStage(options.container, options.stage);
  if (
    (options.stage?.width !== undefined || options.stage?.height !== undefined) &&
    options.runtime?.deviceInfo?.videoMode === undefined
  ) {
    updateRuntimeResolution(stage.width, stage.height);
  }

  const host = createDomTreeHost(stage.root, incomingSDApi, outgoingSDApi, {
    stage: stage.stage,
    stageWidth: stage.width,
    stageHeight: stage.height,
    pkgBaseUrl: options.pkgBaseUrl,
    defaultFontFamily: stage.fontFamily,
    onModalOpenChange: options.onModalOpenChange,
    diagnostics: options.diagnostics,
    channelStore: options.channelStore,
    videoAdapters: options.videoAdapters,
  });

  const detachNativeBridge = attachNativeBridgeHost({
    transactionApi,
    treeManipulationApi: host.treeManipulationApi,
    outgoingSDApi,
  });

  if (setupApi.treeManipulation) {
    host.setFieldChangeHandler(setupApi.treeManipulation);
  }

  const unsubscribeResolution = stage.onResolutionChange((w, h) => {
    host.setStageSize(w, h);
  });

  const unregisterFontMeasureHost = registerFontMeasureHost({
    resolveFontNode: (ref) => host.getNode(ref),
    getDocument: () => options.container.ownerDocument ?? null,
    getPkgBaseUrl: () => options.pkgBaseUrl ?? "",
    getDefaultFontFamily: () => stage.fontFamily,
  });

  const errorOverlayEnabled = options.errorOverlay !== false;
  const errorOverlayConfig: MountErrorOverlayOptions =
    typeof options.errorOverlay === "object" ? options.errorOverlay : {};
  const errorOverlay = errorOverlayEnabled
    ? createErrorOverlay({
        stage,
        onReload: errorOverlayConfig.onReload,
      })
    : undefined;

  const hud = options.hud
    ? attachDevHud({
        stage,
        host,
        ...(typeof options.hud === "object" ? options.hud : {}),
      })
    : undefined;

  let active = true;
  const unsubscribeUnsupportedSingletons = subscribeUnsupportedSingletons(
    ({ singletonName, message }) => {
      if (!active) {
        return;
      }
      host.recordDiagnostic({
        category: "unsupported-singleton",
        severity: "error",
        singletonName,
        message,
      });
    }
  );
  registerPreCommitHook(() => {
    if (active) {
      host.commitTransaction();
    }
  });

  const win = options.container.ownerDocument?.defaultView;
  const captureGlobalErrors =
    Boolean(errorOverlay) && errorOverlayConfig.captureGlobalErrors !== false;

  const onWindowError = (event: ErrorEvent) => {
    if (!active || !errorOverlay) {
      return;
    }
    const err = normalizeOverlayError(event.error ?? event.message ?? "Unhandled runtime error");
    errorOverlay.show(err);
    errorOverlayConfig.onError?.(err);
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    if (!active || !errorOverlay) {
      return;
    }
    const err = normalizeOverlayError(event.reason ?? "Unhandled promise rejection");
    errorOverlay.show(err);
    errorOverlayConfig.onError?.(err);
  };

  if (captureGlobalErrors && win) {
    win.addEventListener("error", onWindowError);
    win.addEventListener("unhandledrejection", onUnhandledRejection);
  }

  const docFonts = options.container.ownerDocument?.fonts;
  const onFontsLoaded = () => {
    if (active) {
      host.resyncAll();
    }
  };
  if (docFonts) {
    if (docFonts.ready) {
      void docFonts.ready.then(onFontsLoaded);
    }
    if (typeof docFonts.addEventListener === "function") {
      docFonts.addEventListener("loadingdone", onFontsLoaded);
    }
  }

  try {
    const componentNameRef = stringInterner.internString(target.name);
    setupApi.anchorNode.createAnchorNode(componentNameRef, host.anchorNode.r);
    const launchParams = options.runtime?.launchParams;
    if (launchParams && target.inputFields.length > 0) {
      for (const fieldName of target.inputFields) {
        if (Object.prototype.hasOwnProperty.call(launchParams, fieldName)) {
          setupApi.anchorNode.updateAnchorNodePropString(
            host.anchorNode.r,
            stringInterner.internString(fieldName),
            launchParams[fieldName]!
          );
        }
      }
    }
    host.commitTransaction();
  } catch (rawErr) {
    const err = normalizeOverlayError(rawErr);
    if (errorOverlay) {
      errorOverlay.show(err);
      errorOverlayConfig.onError?.(err);
    } else {
      throw err;
    }
  }

  return {
    anchorNode: host.anchorNode,
    stage,
    host,
    hud,
    errorOverlay,
    awaitTransaction: transactionApi.awaitTransaction,
    isModalOpen: () => host.isModalOpen(),
    dispose: () => {
      if (!active) {
        return;
      }
      active = false;
      if (captureGlobalErrors && win) {
        win.removeEventListener("error", onWindowError);
        win.removeEventListener("unhandledrejection", onUnhandledRejection);
      }
      if (docFonts && typeof docFonts.removeEventListener === "function") {
        docFonts.removeEventListener("loadingdone", onFontsLoaded);
      }
      errorOverlay?.destroy();
      hud?.destroy();
      unregisterFontMeasureHost();
      unsubscribeUnsupportedSingletons();
      unsubscribeResolution();
      try {
        setupApi.anchorNode?.removeAnchorNode(host.anchorNode.r);
      } catch {
        // Ignore cleanup errors if the anchor was already removed.
      }
      detachNativeBridge();
      host.dispose();
      stage.destroy();
    },
  };
}
