import {
  GraphicsPlatform,
  installRokuCompat,
  RuntimeInterfaces,
  type AppInfo,
  type CecInfo,
  type DeviceInfo,
  type HdmiAllmStatusEventRaw,
  type HdmiStatusEventRaw,
  type Input,
  type InputParams,
  type LaunchConfig,
  type LaunchParams,
  type LoggerAPI,
  type LoggerRef,
  type MemoryStatus,
  type Registry,
  type RegistrySection,
  type StorageEvent,
  type SuspendOrResumeReason,
  type UIResolutionRaw,
  type VoiceHandledStatus,
  type VoiceInputParams,
} from "@roku-sdk/interfaces";

import {
  createFileSystemShim,
  type VirtualFileSystemHandle,
} from "./fileSystem.js";
import {
  installFirmwareFetch,
  restoreFirmwareFetch,
  type FirmwareFetchOptions,
} from "./firmwareFetch.js";
import { createFontMeasureApiShim } from "./fontMeasure.js";
import { installNativeBridgeOnRokuGlobal } from "./nativeBridge.js";
import { installPkgFetchInterceptor } from "./pkgFetch.js";
import {
  createSpeechShims,
  type SpeechLogEntry,
  type SpeechLogListener,
  type SpeechRuntimeHandle,
  type SpeechShimOptions,
} from "./speech.js";
import {
  createAppMemoryMonitorShim,
  createCecShim,
  createComponentLibraryFactoryShim,
  createHdmiStatusShim,
  createLifecycleShim,
  createSignalBeaconRuntime,
  type RuntimeAppMemoryMonitorHandle,
  type RuntimeCecHandle,
  type RuntimeComponentLibraryConfig,
  type RuntimeHdmiStatusConfig,
  type RuntimeHdmiStatusHandle,
  type RuntimeLifecycleHandle,
  type RuntimeLifecycleState,
  type RuntimeMemoryProfile,
  type SignalBeaconListener,
  type SignalBeaconRecord,
  type SignalBeaconRuntimeHandle,
} from "./systemShims.js";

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
  /** Initial `AppMemoryMonitor` device profile overrides. */
  memoryProfile?: RuntimeMemoryProfile;
  /** Initial `TextToSpeech` / `AudioGuide` shim options. */
  speech?: SpeechShimOptions;
  /** Initial files seeded into the virtual `FileSystem` (e.g. `{ "pkg:/data.json": "{}" }`). */
  files?: Record<string, string | Uint8Array>;
  /** Configurable component libraries available via `ComponentLibraryFactory.createLibrary()`. */
  componentLibraries?: Record<string, RuntimeComponentLibraryConfig>;
  /** Initial CEC active source status. */
  cec?: CecInfo;
  /** Initial HDMI / HDCP / TV power status configuration. */
  hdmiStatus?: RuntimeHdmiStatusConfig;
  /**
   * Enable opt-in strict Roku OS firmware `fetch` compatibility mode (`Headers.get()` returning
   * `undefined`, `Response.blob()` resolving `ArrayBuffer`, `HttpsAgent`, `AbortSignal` without
   * `addEventListener`, string-only request bodies). Pass `false` to explicitly restore host `fetch`.
   */
  firmwareFetch?: boolean | FirmwareFetchOptions;
  /** Base URL used when resolving `pkg:/...` fetch URLs (defaults to `""`, i.e. `/...`). */
  pkgBaseUrl?: string;
  singletons?: Record<string, unknown>;
}

const DEFAULT_REGISTRY_PREFIX = "rsg-web:registry:";
const memoryStorageByPrefix = new Map<string, Map<string, string>>();
let activeRegistryPrefix = DEFAULT_REGISTRY_PREFIX;
let activePkgBaseUrl = "";

export const LOG_LEVEL = {
  TRACE: 0,
  DEBUG: 1,
  INFO: 2,
  WARN: 3,
  ERROR: 4,
  FATAL: 5,
} as const;

export const UI_RESOLUTION_NAME = {
  SD: 0,
  HD: 1,
  FHD: 2,
} as const;

// Verified on Roku OS 16.0.4: LOW=0, NORMAL=1, CRITICAL=2.
export const MEMORY_LEVEL = {
  LOW: 0,
  NORMAL: 1,
  CRITICAL: 2,
} as const;

export type DevConsoleLogLevel =
  | "trace"
  | "debug"
  | "info"
  | "warn"
  | "error"
  | "fatal"
  | "beacon"
  | "console";

export interface DevConsoleLogEntry {
  seq: number;
  timestamp: number;
  isoTime: string;
  level: DevConsoleLogLevel;
  source: string;
  message: string;
  /** Formatted line matching Roku OS 16.0.4 debug console (:8085) conventions. */
  formatted: string;
}

export type DevConsoleLogListener = (entry: DevConsoleLogEntry) => void;

const MAX_DEV_CONSOLE_LOGS = 500;
const devConsoleLogs: DevConsoleLogEntry[] = [];
const devConsoleListeners = new Set<DevConsoleLogListener>();
let nextDevConsoleSeq = 1;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function pad3(n: number): string {
  return String(n).padStart(3, "0");
}

export function formatDevConsoleLine(input: {
  timestamp: number;
  level: DevConsoleLogLevel;
  source: string;
  message: string;
}): string {
  const d = new Date(input.timestamp);
  const mm = pad2(d.getMonth() + 1);
  const dd = pad2(d.getDate());
  const hh = pad2(d.getHours());
  const min = pad2(d.getMinutes());
  const ss = pad2(d.getSeconds());
  const ms = pad3(d.getMilliseconds());

  if (input.level === "beacon") {
    const paddedName = input.message.padEnd(28, "-");
    return `${mm}-${dd} ${hh}:${min}:${ss}.${ms} sdkl [beacon.signal] |${paddedName}> TimeBase(0 ms)`;
  }
  if (input.level === "console") {
    return `[TS]: ${input.message}`;
  }
  const upperLevel = input.level.toUpperCase();
  const sourceTag = input.source || "rsg";
  return `${mm}-${dd} ${hh}-${min}-${ss}.${ms} [${upperLevel}] [${sourceTag}] [1] ${input.message}`;
}

export function recordDevConsoleLog(input: {
  level: DevConsoleLogLevel;
  source: string;
  message: string;
  timestamp?: number;
}): DevConsoleLogEntry {
  const timestamp = typeof input.timestamp === "number" ? input.timestamp : Date.now();
  const entry: DevConsoleLogEntry = {
    seq: nextDevConsoleSeq++,
    timestamp,
    isoTime: new Date(timestamp).toISOString(),
    level: input.level,
    source: input.source,
    message: input.message,
    formatted: formatDevConsoleLine({
      timestamp,
      level: input.level,
      source: input.source,
      message: input.message,
    }),
  };
  devConsoleLogs.push(entry);
  if (devConsoleLogs.length > MAX_DEV_CONSOLE_LOGS) {
    devConsoleLogs.splice(0, devConsoleLogs.length - MAX_DEV_CONSOLE_LOGS);
  }
  for (const listener of devConsoleListeners) {
    try {
      listener(entry);
    } catch {
      // Keep console log observers isolated.
    }
  }
  return entry;
}

export function getDevConsoleLogs(sinceSeq?: number): DevConsoleLogEntry[] {
  if (typeof sinceSeq === "number" && Number.isFinite(sinceSeq)) {
    return devConsoleLogs.filter((entry) => entry.seq > sinceSeq).map((entry) => ({ ...entry }));
  }
  return devConsoleLogs.map((entry) => ({ ...entry }));
}

export function clearDevConsoleLogs(): void {
  devConsoleLogs.length = 0;
}

export function subscribeDevConsoleLogs(listener: DevConsoleLogListener): () => void {
  devConsoleListeners.add(listener);
  return () => {
    devConsoleListeners.delete(listener);
  };
}

function logLevelNumberToName(level: number): DevConsoleLogLevel {
  if (level >= LOG_LEVEL.FATAL) return "fatal";
  if (level >= LOG_LEVEL.ERROR) return "error";
  if (level >= LOG_LEVEL.WARN) return "warn";
  if (level >= LOG_LEVEL.INFO) return "info";
  if (level >= LOG_LEVEL.DEBUG) return "debug";
  return "trace";
}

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
      recordDevConsoleLog({
        level: logLevelNumberToName(level),
        source: tag,
        message: String(message),
      });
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

  let memory = memoryStorageByPrefix.get(prefix);
  if (!memory) {
    memory = new Map<string, string>();
    memoryStorageByPrefix.set(prefix, memory);
  }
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
let screensaverExitedHandler: ((exitedScreensaver: boolean) => void) | null = null;
let linkStatusHandler: ((linkStatus: boolean) => void) | null = null;
let lowGeneralMemoryHandler: ((generalMemoryLevel: number) => void) | null = null;
let internetStatusHandler: ((internetStatus: boolean) => void) | null = null;

let currentLinkStatus = true;
let currentInternetStatus = true;
let currentGeneralMemoryLevel: number = MEMORY_LEVEL.NORMAL;

const systemEventListeners = new Set<() => void>();

function notifySystemEventListeners(): void {
  for (const listener of systemEventListeners) {
    try {
      listener();
    } catch {
      // Keep system event observers isolated.
    }
  }
}

export interface RuntimeSystemEventState {
  linkStatus: boolean;
  internetStatus: boolean;
  generalMemoryLevel: number;
  lifecycleState: RuntimeLifecycleState;
}

function createDeviceInfoShim(overrides: Partial<DeviceInfo> = {}): RuntimeDeviceInfo {
  const dims = resolutionForVideoMode(overrides.videoMode);
  const resMeta = resolveResolutionMeta(dims.width, dims.height);

  const info: RuntimeDeviceInfo = {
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
      // Verified on Roku OS 16.0.4: fires synchronously with current resolution upon registration.
      if (handler) {
        handler({ ...info.uiResolution });
      }
    },
    setScreensaverExitedHandler: (handler) => {
      screensaverExitedHandler = handler;
    },
    setLinkStatusHandler: (handler) => {
      linkStatusHandler = handler;
    },
    setLowGeneralMemoryHandler: (handler) => {
      lowGeneralMemoryHandler = handler;
      // Verified on Roku OS 16.0.4: fires synchronously with current memory level upon registration.
      if (handler) {
        handler(currentGeneralMemoryLevel);
      }
    },
    setInternetStatusHandler: (handler) => {
      internetStatusHandler = handler;
    },
    ...overrides,
  };

  return info;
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
const voiceInputSubscribers = new Set<(params: VoiceInputParams) => boolean | void>();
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
let activeLifecycle: RuntimeLifecycleHandle | null = null;
let activeMemoryMonitor: RuntimeAppMemoryMonitorHandle | null = null;
let activeSpeech: SpeechRuntimeHandle | null = null;
let activeFileSystem: VirtualFileSystemHandle | null = null;
let activeCec: RuntimeCecHandle | null = null;
let activeHdmiStatus: RuntimeHdmiStatusHandle | null = null;
let activeSignalBeacon: SignalBeaconRuntimeHandle | null = null;

const globalBeaconSubscribers = new Set<SignalBeaconListener>();
const globalSpeechSubscribers = new Set<SpeechLogListener>();
const globalLifecycleSubscribers = new Set<(state: RuntimeLifecycleState) => void>();

export function installRuntimeShims(options: RuntimeShimOptions = {}): void {
  installRokuCompat();

  uiResolutionChangeHandler = null;
  screensaverExitedHandler = null;
  linkStatusHandler = null;
  lowGeneralMemoryHandler = null;
  internetStatusHandler = null;
  currentLinkStatus = true;
  currentInternetStatus = true;
  currentGeneralMemoryLevel = MEMORY_LEVEL.NORMAL;

  inputEventHandler = null;
  voiceInputEventHandler = null;
  lastVoiceInputStatus = null;
  launchParamsHandler = null;
  currentLaunchParams = options.launchParams ? { ...options.launchParams } : {};

  const startedAtMs = Date.now();
  const features = options.features ?? {};
  const registryPrefix = options.registryPrefix ?? DEFAULT_REGISTRY_PREFIX;
  activeRegistryPrefix = registryPrefix;
  if (typeof options.pkgBaseUrl === "string") {
    activePkgBaseUrl = options.pkgBaseUrl;
  }
  const registry = createRegistryShim(registryPrefix);
  const deviceInfo = createDeviceInfoShim(options.deviceInfo);
  activeDeviceInfo = deviceInfo;
  const appInfo = createAppInfoShim(options.appInfo, options.manifest);
  activeAppInfo = appInfo;
  const loggerApi = createLoggerApiShim();
  const input = createInputShim();
  const launchConfig = createLaunchConfigShim();
  const signalBeaconHandle = createSignalBeaconRuntime();
  activeSignalBeacon = signalBeaconHandle;
  signalBeaconHandle.subscribe((record) => {
    recordDevConsoleLog({
      level: "beacon",
      source: "SignalBeacon",
      message: record.name,
      timestamp: record.timestamp,
    });
    for (const listener of globalBeaconSubscribers) {
      try {
        listener(record);
      } catch {
        // Keep observers isolated.
      }
    }
  });

  const fontMeasureApi = createFontMeasureApiShim();
  const lifecycleHandle = createLifecycleShim(() => activeDeviceInfo?.videoMode ?? "1080p");
  activeLifecycle = lifecycleHandle;
  lifecycleHandle.subscribe((state) => {
    notifySystemEventListeners();
    for (const listener of globalLifecycleSubscribers) {
      try {
        listener(state);
      } catch {
        // Keep observers isolated.
      }
    }
  });

  const memoryMonitorHandle = createAppMemoryMonitorShim(options.memoryProfile);
  activeMemoryMonitor = memoryMonitorHandle;

  const defaultTtsLanguage =
    options.speech?.language ??
    (deviceInfo.currentLocale ? deviceInfo.currentLocale.replace("_", "-") : "en-US");
  const speechHandle = createSpeechShims({
    ...options.speech,
    language: defaultTtsLanguage,
  });
  activeSpeech = speechHandle;
  speechHandle.subscribeSpeechLog((entry) => {
    for (const listener of globalSpeechSubscribers) {
      try {
        listener(entry);
      } catch {
        // Keep observers isolated.
      }
    }
  });

  const fileSystemHandle = createFileSystemShim({
    manifest: options.manifest,
    files: options.files,
  });
  activeFileSystem = fileSystemHandle;

  const componentLibraryFactory = createComponentLibraryFactoryShim(options.componentLibraries);

  const cecHandle = createCecShim(options.cec);
  activeCec = cecHandle;

  const hdmiStatusHandle = createHdmiStatusShim(options.hdmiStatus);
  activeHdmiStatus = hdmiStatusHandle;

  const appManager = createAppManagerShim(appInfo, startedAtMs);
  const channelStore = createChannelStoreShim();

  const singletons: Record<string, unknown> = {
    [RuntimeInterfaces.LoggerAPI]: loggerApi,
    [RuntimeInterfaces.Registry]: registry,
    [RuntimeInterfaces.DeviceInfo]: deviceInfo,
    [RuntimeInterfaces.AppInfo]: appInfo,
    [RuntimeInterfaces.Input]: input,
    [RuntimeInterfaces.LaunchConfig]: launchConfig,
    [RuntimeInterfaces.SignalBeacon]: signalBeaconHandle.api,
    [RuntimeInterfaces.FontMeasureApi]: fontMeasureApi,
    [RuntimeInterfaces.LifecycleAPI]: lifecycleHandle.api,
    [RuntimeInterfaces.AppMemoryMonitor]: memoryMonitorHandle.api,
    [RuntimeInterfaces.AudioGuide]: speechHandle.audioGuide,
    [RuntimeInterfaces.TextToSpeech]: speechHandle.textToSpeech,
    [RuntimeInterfaces.FileSystem]: fileSystemHandle.api,
    [RuntimeInterfaces.ComponentLibraryFactory]: componentLibraryFactory,
    [RuntimeInterfaces.CEC]: cecHandle.api,
    [RuntimeInterfaces.HdmiStatus]: hdmiStatusHandle.api,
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
  installNativeBridgeOnRokuGlobal(rokuGlobal);
  rokuGlobal.getRuntimeSingleton = getRuntimeSingleton;
  rokuGlobal.getRuntimeSingletonSync = getRuntimeSingletonSync;
  rokuGlobal.hasFeature = (key: string): boolean => Boolean(features[key]);
  rokuGlobal.LogLevel = LOG_LEVEL;
  rokuGlobal.UIResolutionName = UI_RESOLUTION_NAME;
  rokuGlobal.MemoryLevel = MEMORY_LEVEL;
  // @roku-sdk/runtime resolves AudioGuide and TextToSpeech via host functions on globalThis.roku.
  rokuGlobal.AudioGuideHostFunc = () => singletons[RuntimeInterfaces.AudioGuide];
  rokuGlobal.TextToSpeechHostFunc = () => singletons[RuntimeInterfaces.TextToSpeech];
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

  // Expose live runtime readers for decoupled bridge integrations (e.g. @rsg-web/vite-plugin ECP relay).
  const g = globalThis as unknown as Record<string, unknown>;
  g.__rsgWebRuntimeBridge = {
    getRecordedBeacons: () => activeSignalBeacon?.getRecords() ?? [],
    clearRecordedBeacons: () => activeSignalBeacon?.clearRecords(),
    getDevConsoleLogs: (sinceSeq?: number) => getDevConsoleLogs(sinceSeq),
    clearDevConsoleLogs: () => clearDevConsoleLogs(),
    subscribeDevConsoleLogs: (listener: DevConsoleLogListener) =>
      subscribeDevConsoleLogs(listener),
    recordDevConsoleLog: (input: {
      level: DevConsoleLogLevel;
      source: string;
      message: string;
      timestamp?: number;
    }) => recordDevConsoleLog(input),
    getRegistrySnapshot: () => {
      const reg = getRuntimeRegistry();
      const info = getRuntimeAppInfo();
      const sections: Array<{ name: string; items: Array<{ key: string; value: string }> }> = [];
      if (reg) {
        const regSections = reg.getSectionList();
        const sortedSections = [...regSections].sort((a, b) => a.name.localeCompare(b.name));
        for (const section of sortedSections) {
          const keys = [...section.getKeyList()].sort();
          const items: Array<{ key: string; value: string }> = [];
          for (const key of keys) {
            const val = section.read(key);
            if (val !== null && val !== undefined) {
              items.push({ key, value: val });
            }
          }
          sections.push({ name: section.name, items });
        }
      }
      return {
        devId: info?.devId ?? "rsg-web-dev",
        plugins: [info?.id ?? "dev"],
        spaceAvailable: 16 * 1024,
        sections,
      };
    },
    clearRegistry: () => clearRuntimeRegistry(),
  };

  installPkgFetchInterceptor({
    getFileSystem: () => activeFileSystem,
    getPkgBaseUrl: () => activePkgBaseUrl,
  });

  if (options.firmwareFetch === true) {
    installFirmwareFetch();
  } else if (options.firmwareFetch && typeof options.firmwareFetch === "object") {
    installFirmwareFetch(options.firmwareFetch);
  } else if (options.firmwareFetch === false) {
    restoreFirmwareFetch();
  }

  // @roku-sdk/solid's `development` entry reads HermesInternal for signal trace labels.
  if (typeof g.HermesInternal === "undefined") {
    g.HermesInternal = {
      getCallStack: () => new Error().stack ?? "",
      getFunctionLocation: () => ({ lineNumber: 0, columnNumber: 0 }),
    };
  }

  shimsInstalled = true;
  notifySystemEventListeners();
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

export function clearRuntimeRegistry(prefix?: string): void {
  const prefixesToClear = new Set<string>(
    prefix ? [prefix] : [activeRegistryPrefix, DEFAULT_REGISTRY_PREFIX]
  );

  if (activeRegistry && (!prefix || prefix === activeRegistryPrefix)) {
    try {
      for (const section of activeRegistry.getSectionList()) {
        activeRegistry.delete(section.name);
      }
    } catch {
      // Fall through to raw storage cleanup if a custom Registry mock throws.
    }
  }

  for (const targetPrefix of prefixesToClear) {
    memoryStorageByPrefix.get(targetPrefix)?.clear();
    try {
      if (typeof globalThis.localStorage !== "undefined") {
        const keysToRemove: string[] = [];
        for (let i = 0; i < globalThis.localStorage.length; i++) {
          const k = globalThis.localStorage.key(i);
          if (k && k.startsWith(targetPrefix)) {
            keysToRemove.push(k);
          }
        }
        for (const k of keysToRemove) {
          globalThis.localStorage.removeItem(k);
        }
      }
    } catch {
      // Ignore restricted or unavailable localStorage environments.
    }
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

export function subscribeRuntimeVoiceInput(
  listener: (params: VoiceInputParams) => boolean | void
): () => void {
  voiceInputSubscribers.add(listener);
  return () => {
    voiceInputSubscribers.delete(listener);
  };
}

export function dispatchRuntimeVoiceInput(params: VoiceInputParams): boolean {
  let handled = false;
  if (voiceInputEventHandler) {
    voiceInputEventHandler({ ...params });
    handled = true;
  }
  for (const subscriber of voiceInputSubscribers) {
    try {
      if (subscriber({ ...params }) === true) {
        handled = true;
      }
    } catch {
      // Keep voice input observers isolated.
    }
  }
  return handled;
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

// ─── DeviceInfo System Event Dispatchers ────────────────────────────────────

export function dispatchRuntimeScreensaverExited(exitedScreensaver = true): boolean {
  if (!screensaverExitedHandler) {
    return false;
  }
  screensaverExitedHandler(exitedScreensaver);
  return true;
}

export function dispatchRuntimeLinkStatus(linkStatus: boolean): boolean {
  currentLinkStatus = Boolean(linkStatus);
  notifySystemEventListeners();
  if (!linkStatusHandler) {
    return false;
  }
  linkStatusHandler(currentLinkStatus);
  return true;
}

export function dispatchRuntimeInternetStatus(internetStatus: boolean): boolean {
  currentInternetStatus = Boolean(internetStatus);
  notifySystemEventListeners();
  if (!internetStatusHandler) {
    return false;
  }
  internetStatusHandler(currentInternetStatus);
  return true;
}

export function dispatchRuntimeLowGeneralMemory(generalMemoryLevel: number): boolean {
  currentGeneralMemoryLevel = generalMemoryLevel;
  notifySystemEventListeners();
  if (!lowGeneralMemoryHandler) {
    return false;
  }
  lowGeneralMemoryHandler(currentGeneralMemoryLevel);
  return true;
}

export function getRuntimeSystemEventState(): RuntimeSystemEventState {
  return {
    linkStatus: currentLinkStatus,
    internetStatus: currentInternetStatus,
    generalMemoryLevel: currentGeneralMemoryLevel,
    lifecycleState: activeLifecycle?.getState() ?? "active",
  };
}

export function subscribeRuntimeSystemEvents(listener: () => void): () => void {
  systemEventListeners.add(listener);
  return () => {
    systemEventListeners.delete(listener);
  };
}

// ─── Lifecycle Helpers ──────────────────────────────────────────────────────

export function getRuntimeLifecycleState(): RuntimeLifecycleState {
  return activeLifecycle?.getState() ?? "active";
}

export function dispatchRuntimeSuspend(reason: SuspendOrResumeReason = "home"): boolean {
  ensureRuntimeShims();
  return activeLifecycle?.dispatchSuspend(reason) ?? false;
}

export function dispatchRuntimeResume(
  reason?: SuspendOrResumeReason,
  extraLaunchParams?: Record<string, string>
): boolean {
  ensureRuntimeShims();
  return activeLifecycle?.dispatchResume(reason, extraLaunchParams) ?? false;
}

export function subscribeRuntimeLifecycle(
  listener: (state: RuntimeLifecycleState) => void
): () => void {
  globalLifecycleSubscribers.add(listener);
  return () => {
    globalLifecycleSubscribers.delete(listener);
  };
}

// ─── AppMemoryMonitor Helpers ───────────────────────────────────────────────

export function updateRuntimeMemoryProfile(profile: RuntimeMemoryProfile): void {
  ensureRuntimeShims();
  activeMemoryMonitor?.updateProfile(profile);
}

export function dispatchRuntimeMemoryWarning(status: MemoryStatus): boolean {
  ensureRuntimeShims();
  return activeMemoryMonitor?.dispatchWarning(status) ?? false;
}

// ─── Speech (AudioGuide & TextToSpeech) Helpers ─────────────────────────────

export function getSpeechLog(): SpeechLogEntry[] {
  return activeSpeech?.getSpeechLog() ?? [];
}

export function clearSpeechLog(): void {
  activeSpeech?.clearSpeechLog();
}

export function subscribeSpeechLog(listener: SpeechLogListener): () => void {
  globalSpeechSubscribers.add(listener);
  return () => {
    globalSpeechSubscribers.delete(listener);
  };
}

export function setRuntimeTtsEnabled(enabled: boolean): void {
  ensureRuntimeShims();
  activeSpeech?.setTtsEnabled(enabled);
}

// ─── FileSystem Helpers ─────────────────────────────────────────────────────

export function getRuntimeFileSystem(): VirtualFileSystemHandle | null {
  return activeFileSystem;
}

export function dispatchRuntimeStorageDeviceChange(event: StorageEvent): boolean {
  ensureRuntimeShims();
  return activeFileSystem?.dispatchStorageDeviceChange(event) ?? false;
}

// ─── CEC & HdmiStatus Helpers ───────────────────────────────────────────────

export function dispatchRuntimeCecStatus(info: CecInfo): boolean {
  ensureRuntimeShims();
  return activeCec?.dispatchStatus(info) ?? false;
}

export function updateRuntimeHdmiStatus(config: RuntimeHdmiStatusConfig): void {
  ensureRuntimeShims();
  activeHdmiStatus?.updateConfig(config);
}

export function dispatchRuntimeHdmiStatus(event: HdmiStatusEventRaw): boolean {
  ensureRuntimeShims();
  return activeHdmiStatus?.dispatchStatus(event) ?? false;
}

export function dispatchRuntimeHdmiAllmStatus(event: HdmiAllmStatusEventRaw): boolean {
  ensureRuntimeShims();
  return activeHdmiStatus?.dispatchAllmStatus(event) ?? false;
}

// ─── SignalBeacon Log Helpers ───────────────────────────────────────────────

export function getRecordedBeacons(): SignalBeaconRecord[] {
  return activeSignalBeacon?.getRecords() ?? [];
}

export function clearRecordedBeacons(): void {
  activeSignalBeacon?.clearRecords();
}

export function subscribeSignalBeacons(listener: SignalBeaconListener): () => void {
  globalBeaconSubscribers.add(listener);
  return () => {
    globalBeaconSubscribers.delete(listener);
  };
}

export type {
  RuntimeComponentLibraryConfig,
  RuntimeHdmiStatusConfig,
  RuntimeLifecycleState,
  RuntimeMemoryProfile,
  SignalBeaconListener,
  SignalBeaconRecord,
  SpeechLogEntry,
  SpeechLogListener,
  SpeechShimOptions,
  VirtualFileSystemHandle,
};
