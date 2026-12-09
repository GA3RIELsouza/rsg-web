import {
  GraphicsPlatform,
  installRokuCompat,
  RuntimeInterfaces,
  type AppBeaconName,
  type AppInfo,
  type DeviceInfo,
  type Input,
  type InputParams,
  type LaunchConfig,
  type LaunchParams,
  type LoggerAPI,
  type LoggerRef,
  type Registry,
  type RegistrySection,
  type SignalBeacon,
  type UIResolutionRaw,
  type VoiceHandledStatus,
  type VoiceInputParams,
} from "@roku-sdk/interfaces";

export interface RuntimeDisplaySize {
  w: number;
  h: number;
  width: number;
  height: number;
}

export interface RuntimeDeviceInfo extends DeviceInfo {
  displaySize: RuntimeDisplaySize;
  uiResolution: UIResolutionRaw;
}

export interface RuntimeAppManager {
  apiVersion: number;
  getUptime: () => number;
  getLastExitInfo: () => { exitCode: string; timestamp: number };
  getScreensaverTimeout: () => number;
  isScreensaverActive: () => boolean;
  getAppInfo: () => AppInfo;
  startApp: (appId: string, params?: Record<string, string>) => Promise<boolean>;
  exitApp: () => void;
}

export interface RuntimeChannelStoreOrderResult {
  status: string;
  statusMessage: string;
  purchases: unknown[];
}

export interface RuntimeChannelStore {
  apiVersion: number;
  getCatalog: () => Promise<unknown[]>;
  getPurchases: () => Promise<unknown[]>;
  getAllPurchases: () => Promise<unknown[]>;
  getUserData: () => Promise<Record<string, string>>;
  getStoreStatus: () => Promise<{ status: string; isAvailable: boolean }>;
  doOrder: (order?: unknown) => Promise<RuntimeChannelStoreOrderResult>;
  requestPartnerOrder: (order?: unknown) => Promise<RuntimeChannelStoreOrderResult>;
}

export interface RuntimeShimOptions {
  deviceInfo?: Partial<DeviceInfo>;
  appInfo?: Partial<AppInfo>;
  /** Raw RSG `manifest` key-value entries used to populate `AppInfo` and `AppInfo.getManifestValue()`. */
  manifest?: Record<string, string>;
  /** Optional initial launch parameters delivered to `LaunchConfig` observers. */
  launchParams?: LaunchParams;
  features?: Record<string, boolean>;
  registryPrefix?: string;
  singletons?: Record<string, unknown>;
}

const DEFAULT_REGISTRY_PREFIX = "rsg-web:registry:";

export const LOG_LEVEL = {
  TRACE: 0,
  DEBUG: 1,
  INFO: 2,
  WARN: 3,
  ERROR: 4,
} as const;

export const UI_RESOLUTION_NAME = {
  SD: 0,
  HD: 1,
  FHD: 2,
} as const;

export const MEMORY_LEVEL = {
  NORMAL: 0,
  LOW: 1,
  CRITICAL: 2,
} as const;

function createLoggerApiShim(): LoggerAPI {
  const sources = new WeakMap<LoggerRef, string>();

  return {
    apiVersion: 1,
    getLoggerRef: (logSource: string): LoggerRef => {
      const ref: LoggerRef = {};
      sources.set(ref, logSource);
      return ref;
    },
    logDevConsole: (loggerRef, level, message, logSourceSuffix) => {
      const base = sources.get(loggerRef) ?? "rsg";
      const tag = logSourceSuffix ? `${base}.${logSourceSuffix}` : base;
      const line = `[${tag}] ${message}`;
      if (level >= LOG_LEVEL.ERROR) {
        console.error(line);
      } else if (level >= LOG_LEVEL.WARN) {
        console.warn(line);
      } else if (level >= LOG_LEVEL.INFO) {
        console.info(line);
      } else {
        console.debug(line);
      }
    },
    setCurrentLogLevelUpdateHandler: () => {},
    setLogSourceFilterUpdateHandler: () => {},
  };
}

function createStorageAdapter(prefix: string): {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  keys: () => string[];
} {
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      const probe = `${prefix}__probe__`;
      globalThis.localStorage.setItem(probe, "1");
      globalThis.localStorage.removeItem(probe);
      return {
        getItem: (key) => globalThis.localStorage.getItem(`${prefix}${key}`),
        setItem: (key, value) => globalThis.localStorage.setItem(`${prefix}${key}`, value),
        removeItem: (key) => globalThis.localStorage.removeItem(`${prefix}${key}`),
        keys: () => {
          const out: string[] = [];
          for (let i = 0; i < globalThis.localStorage.length; i++) {
            const k = globalThis.localStorage.key(i);
            if (k && k.startsWith(prefix)) {
              out.push(k.slice(prefix.length));
            }
          }
          return out;
        },
      };
    }
  } catch {
    // Fall back to in-memory storage when localStorage is unavailable or restricted.
  }

  const memory = new Map<string, string>();
  return {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => {
      memory.set(key, value);
    },
    removeItem: (key) => {
      memory.delete(key);
    },
    keys: () => Array.from(memory.keys()),
  };
}

function createRegistryShim(prefix: string): Registry {
  const storage = createStorageAdapter(prefix);
  const sectionCache = new Map<string, RegistrySection>();

  const makeKey = (section: string, key: string) => `${section}::${key}`;

  const getOrCreateSection = (name: string): RegistrySection => {
    const existing = sectionCache.get(name);
    if (existing) {
      return existing;
    }

    const sectionPrefix = `${name}::`;
    const section: RegistrySection = {
      name,
      read: (key) => storage.getItem(makeKey(name, key)),
      readMulti: (keys) => {
        const result: Record<string, string | null> = {};
        for (const key of keys) {
          result[key] = storage.getItem(makeKey(name, key));
        }
        return result;
      },
      write: (key, value) => {
        storage.setItem(makeKey(name, key), value);
        return true;
      },
      writeMulti: (data) => {
        for (const [key, value] of Object.entries(data)) {
          storage.setItem(makeKey(name, key), value);
        }
        return true;
      },
      delete: (key) => {
        const fullKey = makeKey(name, key);
        const existed = storage.getItem(fullKey) !== null;
        storage.removeItem(fullKey);
        return existed;
      },
      exists: (key) => storage.getItem(makeKey(name, key)) !== null,
      getKeyList: () =>
        storage
          .keys()
          .filter((k) => k.startsWith(sectionPrefix))
          .map((k) => k.slice(sectionPrefix.length)),
    };

    sectionCache.set(name, section);
    return section;
  };

  return {
    apiVersion: 1,
    create: getOrCreateSection,
    get: getOrCreateSection,
    getSectionList: () => {
      const names = new Set<string>(sectionCache.keys());
      for (const k of storage.keys()) {
        const sep = k.indexOf("::");
        if (sep !== -1) {
          names.add(k.slice(0, sep));
        }
      }
      return Array.from(names).map(getOrCreateSection);
    },
    delete: (sectionName) => {
      const sectionPrefix = `${sectionName}::`;
      const keys = storage.keys().filter((k) => k.startsWith(sectionPrefix));
      for (const k of keys) {
        storage.removeItem(k);
      }
      sectionCache.delete(sectionName);
      return keys.length > 0;
    },
    flush: async () => true,
    getSpaceAvailable: async () => 16 * 1024,
  };
}

function resolveResolutionMeta(width: number, height: number): {
  videoMode: string;
  displaySize: RuntimeDisplaySize;
  uiResolution: UIResolutionRaw;
} {
  const w = Math.round(width);
  const h = Math.round(height);
  const name =
    h <= 480 ? UI_RESOLUTION_NAME.SD : h <= 720 ? UI_RESOLUTION_NAME.HD : UI_RESOLUTION_NAME.FHD;
  const videoMode = h <= 480 ? "480p" : h <= 720 ? "720p" : "1080p";
  return {
    videoMode,
    displaySize: { w, h, width: w, height: h },
    uiResolution: { name, width: w, height: h },
  };
}

function resolutionForVideoMode(videoMode: string | undefined): { width: number; height: number } {
  if (typeof videoMode === "string") {
    const lower = videoMode.toLowerCase();
    if (lower.startsWith("720")) {
      return { width: 1280, height: 720 };
    }
    if (lower.startsWith("480")) {
      return { width: 720, height: 480 };
    }
  }
  return { width: 1920, height: 1080 };
}

let uiResolutionChangeHandler: ((resolution: UIResolutionRaw) => void) | null = null;

function createDeviceInfoShim(overrides: Partial<DeviceInfo> = {}): RuntimeDeviceInfo {
  const noop = () => {};
  const dims = resolutionForVideoMode(overrides.videoMode);
  const resMeta = resolveResolutionMeta(dims.width, dims.height);

  return {
    apiVersion: 0,
    model: "RSG-WEB-FHD",
    modelDisplayName: "RSG Web Preview (1080p)",
    modelType: "STB",
    modelDetails: { vendorName: "rsg-web" },
    channelClientId: "00000000-0000-4000-8000-000000000001",
    userCountryCode: "US",
    currentLocale: "en_US",
    rida: "00000000-0000-4000-8000-000000000000",
    isRidaDisabled: true,
    osVersion: {
      major: "16",
      minor: "0",
      revision: "0",
      build: "0000",
    },
    timezone: "UTC",
    isAutoSignOutMode: false,
    videoMode: resMeta.videoMode,
    displaySize: resMeta.displaySize,
    uiResolution: resMeta.uiResolution,
    graphicsPlatform: GraphicsPlatform.OpenGL,
    getRandomUUID: () =>
      typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : "00000000-0000-4000-8000-000000000000",
    setUIResolutionChangeHandler: (handler) => {
      uiResolutionChangeHandler = handler;
    },
    setScreensaverExitedHandler: noop,
    setLinkStatusHandler: noop,
    setLowGeneralMemoryHandler: noop,
    setInternetStatusHandler: noop,
    ...overrides,
  };
}

function createAppInfoShim(
  overrides: Partial<AppInfo> = {},
  manifest: Record<string, string> = {}
): AppInfo {
  const manifestEntries: Record<string, string> = { ...manifest };
  const hasVersionPart =
    Boolean(manifestEntries.major_version) ||
    Boolean(manifestEntries.minor_version) ||
    Boolean(manifestEntries.build_version);
  const manifestVersion = hasVersionPart
    ? `${manifestEntries.major_version || "0"}.${manifestEntries.minor_version || "0"}.${manifestEntries.build_version || "0"}`
    : undefined;
  const manifestTitle = manifestEntries.title?.trim() ? manifestEntries.title.trim() : undefined;
  const manifestSubtitle = Object.prototype.hasOwnProperty.call(manifestEntries, "subtitle")
    ? manifestEntries.subtitle
    : undefined;

  return {
    apiVersion: 0,
    id: "dev",
    devId: "rsg-web-dev",
    version: manifestVersion ?? "0.1.0",
    title: manifestTitle ?? "RSG Web Preview",
    subtitle: manifestSubtitle ?? "",
    isDev: true,
    getManifestValue: (key: string) =>
      Object.prototype.hasOwnProperty.call(manifestEntries, key) ? manifestEntries[key] : null,
    ...overrides,
  };
}

let inputEventHandler: ((params: InputParams) => void) | null = null;
let voiceInputEventHandler: ((params: VoiceInputParams) => void) | null = null;
let lastVoiceInputStatus: { id: number; status: VoiceHandledStatus } | null = null;
let launchParamsHandler: ((params: LaunchParams) => void) | null = null;
let currentLaunchParams: LaunchParams = {};

function createInputShim(): Input {
  return {
    apiVersion: 1,
    setInputHandler: (handler) => {
      inputEventHandler = handler;
    },
    setVoiceInputHandler: (handler) => {
      voiceInputEventHandler = handler;
    },
    setVoiceInputStatus: (params) => {
      lastVoiceInputStatus = { id: params.id, status: params.status };
      return true;
    },
  };
}

function createLaunchConfigShim(): LaunchConfig {
  return {
    apiVersion: 1,
    setLaunchParamsUpdateHandler: (handler) => {
      launchParamsHandler = handler;
      if (handler && Object.keys(currentLaunchParams).length > 0) {
        handler({ ...currentLaunchParams });
      }
    },
  };
}

function createSignalBeaconShim(): SignalBeacon {
  return {
    signal: (beaconName: AppBeaconName) => {
      console.debug(`[rsg-web:SignalBeacon] ${beaconName}`);
    },
  };
}

function createAppManagerShim(appInfo: AppInfo, startedAtMs: number): RuntimeAppManager {
  return {
    apiVersion: 1,
    getUptime: () => Math.max(0, Date.now() - startedAtMs),
    getLastExitInfo: () => ({ exitCode: "EXIT_USER_NAV", timestamp: 0 }),
    getScreensaverTimeout: () => 0,
    isScreensaverActive: () => false,
    getAppInfo: () => appInfo,
    startApp: async () => false,
    exitApp: () => {},
  };
}

function createChannelStoreShim(): RuntimeChannelStore {
  return {
    apiVersion: 1,
    getCatalog: async () => [],
    getPurchases: async () => [],
    getAllPurchases: async () => [],
    getUserData: async () => ({}),
    getStoreStatus: async () => ({ status: "ok", isAvailable: false }),
    doOrder: async () => ({
      status: "unavailable",
      statusMessage: "ChannelStore purchases are disabled in rsg-web preview.",
      purchases: [],
    }),
    requestPartnerOrder: async () => ({
      status: "unavailable",
      statusMessage: "ChannelStore purchases are disabled in rsg-web preview.",
      purchases: [],
    }),
  };
}

export interface UnsupportedSingletonEvent {
  singletonName: string;
  message: string;
}

export type UnsupportedSingletonListener = (event: UnsupportedSingletonEvent) => void;

const unsupportedSingletonListeners = new Set<UnsupportedSingletonListener>();

export function subscribeUnsupportedSingletons(
  listener: UnsupportedSingletonListener
): () => void {
  unsupportedSingletonListeners.add(listener);
  return () => {
    unsupportedSingletonListeners.delete(listener);
  };
}

let shimsInstalled = false;
let activeDeviceInfo: RuntimeDeviceInfo | null = null;
let activeAppInfo: AppInfo | null = null;
let activeRegistry: Registry | null = null;

export function installRuntimeShims(options: RuntimeShimOptions = {}): void {
  installRokuCompat();

  uiResolutionChangeHandler = null;
  inputEventHandler = null;
  voiceInputEventHandler = null;
  lastVoiceInputStatus = null;
  launchParamsHandler = null;
  currentLaunchParams = options.launchParams ? { ...options.launchParams } : {};

  const startedAtMs = Date.now();
  const features = options.features ?? {};
  const registry = createRegistryShim(options.registryPrefix ?? DEFAULT_REGISTRY_PREFIX);
  const deviceInfo = createDeviceInfoShim(options.deviceInfo);
  activeDeviceInfo = deviceInfo;
  const appInfo = createAppInfoShim(options.appInfo, options.manifest);
  activeAppInfo = appInfo;
  const loggerApi = createLoggerApiShim();
  const input = createInputShim();
  const launchConfig = createLaunchConfigShim();
  const signalBeacon = createSignalBeaconShim();
  const appManager = createAppManagerShim(appInfo, startedAtMs);
  const channelStore = createChannelStoreShim();

  const singletons: Record<string, unknown> = {
    [RuntimeInterfaces.LoggerAPI]: loggerApi,
    [RuntimeInterfaces.Registry]: registry,
    [RuntimeInterfaces.DeviceInfo]: deviceInfo,
    [RuntimeInterfaces.AppInfo]: appInfo,
    [RuntimeInterfaces.Input]: input,
    [RuntimeInterfaces.LaunchConfig]: launchConfig,
    [RuntimeInterfaces.SignalBeacon]: signalBeacon,
    AppManager: appManager,
    ChannelStore: channelStore,
    ...options.singletons,
  };
  activeRegistry = (singletons[RuntimeInterfaces.Registry] as Registry | undefined) ?? registry;

  const getRuntimeSingletonSync = (key: string): unknown => {
    if (key in singletons) {
      return singletons[key];
    }
    const message =
      `[rsg-web] Runtime singleton "${key}" is not implemented. ` +
      `Register a custom mock via mountRsgApp(App, { container, runtime: { singletons: { ${JSON.stringify(key)}: mockImpl } } }).`;
    for (const listener of unsupportedSingletonListeners) {
      try {
        listener({ singletonName: key, message });
      } catch {
        // Keep runtime shim errors isolated from diagnostic observers.
      }
    }
    throw new Error(message);
  };

  const getRuntimeSingleton = async (key: string): Promise<unknown> => {
    return getRuntimeSingletonSync(key);
  };

  const rokuGlobal = (globalThis as unknown as { roku: Record<string, unknown> }).roku;
  rokuGlobal.getRuntimeSingleton = getRuntimeSingleton;
  rokuGlobal.getRuntimeSingletonSync = getRuntimeSingletonSync;
  rokuGlobal.hasFeature = (key: string): boolean => Boolean(features[key]);
  rokuGlobal.LogLevel = LOG_LEVEL;
  rokuGlobal.UIResolutionName = UI_RESOLUTION_NAME;
  rokuGlobal.MemoryLevel = MEMORY_LEVEL;
  rokuGlobal.perfetto = rokuGlobal.perfetto ?? {
    flowEvent: () => {},
    beginEvent: () => {},
    endEvent: () => {},
    instantEvent: () => {},
    terminateFlow: () => {},
    captureHeapGraph: () => {},
  };
  rokuGlobal.crypto = rokuGlobal.crypto ?? {
    getRandomBytes: (length: number): ArrayBuffer => {
      const bytes = new Uint8Array(length);
      globalThis.crypto?.getRandomValues?.(bytes);
      return bytes.buffer;
    },
  };

  // @roku-sdk/solid's `development` entry reads HermesInternal for signal trace labels.
  const g = globalThis as unknown as Record<string, unknown>;
  if (typeof g.HermesInternal === "undefined") {
    g.HermesInternal = {
      getCallStack: () => new Error().stack ?? "",
      getFunctionLocation: () => ({ lineNumber: 0, columnNumber: 0 }),
    };
  }

  shimsInstalled = true;
}

export function ensureRuntimeShims(): void {
  if (!shimsInstalled) {
    installRuntimeShims();
  }
}

export function getRuntimeDeviceInfo(): RuntimeDeviceInfo | null {
  return activeDeviceInfo;
}

export function getRuntimeAppInfo(): AppInfo | null {
  return activeAppInfo;
}

export function getRuntimeRegistry(): Registry | null {
  if (activeRegistry) {
    return activeRegistry;
  }
  const rokuGlobal = (
    globalThis as unknown as {
      roku?: { getRuntimeSingletonSync?: (key: string) => unknown };
    }
  ).roku;
  try {
    const resolved = rokuGlobal?.getRuntimeSingletonSync?.(RuntimeInterfaces.Registry);
    return (resolved as Registry | undefined) ?? null;
  } catch {
    return null;
  }
}

export function updateRuntimeDeviceInfo(overrides: Partial<DeviceInfo>): RuntimeDeviceInfo {
  ensureRuntimeShims();
  if (!activeDeviceInfo) {
    activeDeviceInfo = createDeviceInfoShim(overrides);
    return activeDeviceInfo;
  }
  const { osVersion, modelDetails, ...rest } = overrides;
  Object.assign(activeDeviceInfo, rest);
  if (osVersion) {
    activeDeviceInfo.osVersion = { ...activeDeviceInfo.osVersion, ...osVersion };
  }
  if (modelDetails) {
    activeDeviceInfo.modelDetails = { ...activeDeviceInfo.modelDetails, ...modelDetails };
  }
  if (typeof overrides.videoMode === "string") {
    const dims = resolutionForVideoMode(overrides.videoMode);
    const meta = resolveResolutionMeta(dims.width, dims.height);
    activeDeviceInfo.displaySize = meta.displaySize;
    activeDeviceInfo.uiResolution = meta.uiResolution;
  }
  return activeDeviceInfo;
}

export function updateRuntimeResolution(width: number, height: number): RuntimeDeviceInfo {
  ensureRuntimeShims();
  const meta = resolveResolutionMeta(width, height);
  if (!activeDeviceInfo) {
    activeDeviceInfo = createDeviceInfoShim({ videoMode: meta.videoMode });
  }
  activeDeviceInfo.videoMode = meta.videoMode;
  activeDeviceInfo.displaySize = meta.displaySize;
  activeDeviceInfo.uiResolution = meta.uiResolution;
  try {
    uiResolutionChangeHandler?.({ ...meta.uiResolution });
  } catch {
    // Keep resolution changes resilient to observer errors.
  }
  return activeDeviceInfo;
}

export function dispatchRuntimeInput(params: InputParams): boolean {
  if (!inputEventHandler) {
    return false;
  }
  inputEventHandler({ ...params });
  return true;
}

export function dispatchRuntimeVoiceInput(params: VoiceInputParams): boolean {
  if (!voiceInputEventHandler) {
    return false;
  }
  voiceInputEventHandler({ ...params });
  return true;
}

export function getLastVoiceInputStatus(): { id: number; status: VoiceHandledStatus } | null {
  return lastVoiceInputStatus ? { ...lastVoiceInputStatus } : null;
}

export function dispatchRuntimeLaunchParams(params: LaunchParams): boolean {
  currentLaunchParams = { ...params };
  if (!launchParamsHandler) {
    return false;
  }
  launchParamsHandler({ ...currentLaunchParams });
  return true;
}
