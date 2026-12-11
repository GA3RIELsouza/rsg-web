import {
  CecActiveSourceState,
  LoadStatus,
  type AppBeaconName,
  type AppMemoryMonitorRaw,
  type Cec,
  type CecInfo,
  type ChannelMemoryLimit,
  type ComponentLibrary,
  type ComponentLibraryFactory,
  type HdmiAllmStatusEventRaw,
  type HdmiStatusEventRaw,
  type HdmiStatusRaw,
  type LifecycleAPI,
  type MemoryStatus,
  type ResumeParams,
  type SignalBeacon,
  type SuspendOrResumeReason,
  type SuspendParams,
  type TvPowerStatus,
} from "@roku-sdk/interfaces";

// ─── LifecycleAPI ───────────────────────────────────────────────────────────

export type RuntimeLifecycleState = "active" | "suspending" | "suspended" | "resuming";

export interface RuntimeLifecycleHandle {
  api: LifecycleAPI & { apiVersion: number };
  getState: () => RuntimeLifecycleState;
  dispatchSuspend: (reason?: SuspendOrResumeReason) => boolean;
  dispatchResume: (
    reason?: SuspendOrResumeReason,
    extraLaunchParams?: Record<string, string>
  ) => boolean;
  subscribe: (listener: (state: RuntimeLifecycleState) => void) => () => void;
}

export function createLifecycleShim(getDisplayMode: () => string): RuntimeLifecycleHandle {
  let state: RuntimeLifecycleState = "active";
  let lastReason: SuspendOrResumeReason = "home";
  let awaitingSuspendAck = false;
  let awaitingResumeAck = false;
  let suspendHandler: ((params: SuspendParams) => void) | null = null;
  let resumeHandler: ((params: ResumeParams) => void) | null = null;
  const listeners = new Set<(next: RuntimeLifecycleState) => void>();

  const setState = (next: RuntimeLifecycleState) => {
    if (state === next) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      try {
        listener(next);
      } catch {
        // Keep lifecycle observers isolated.
      }
    }
  };

  const api: LifecycleAPI & { apiVersion: number } = {
    apiVersion: 0,
    setSuspendHandler: (handler) => {
      suspendHandler = handler;
    },
    setResumeHandler: (handler) => {
      resumeHandler = handler;
    },
    completeSuspend: () => {
      // Verified on Roku OS 16.0.4: throws when not awaiting suspend acknowledgment.
      if (!awaitingSuspendAck) {
        throw new Error("completeSuspend called when not waiting for suspend acknowledgment");
      }
      awaitingSuspendAck = false;
      setState("suspended");
    },
    completeResume: () => {
      // Verified on Roku OS 16.0.4: throws when not awaiting resume acknowledgment.
      if (!awaitingResumeAck) {
        throw new Error("completeResume called when not waiting for resume acknowledgment");
      }
      awaitingResumeAck = false;
      setState("active");
    },
  };

  return {
    api,
    getState: () => state,
    dispatchSuspend: (reason: SuspendOrResumeReason = "home") => {
      lastReason = reason;
      if (!suspendHandler) {
        awaitingSuspendAck = false;
        setState("suspended");
        return false;
      }
      awaitingSuspendAck = true;
      awaitingResumeAck = false;
      setState("suspending");
      suspendHandler({ lastSuspendOrResumeReason: reason });
      return true;
    },
    dispatchResume: (
      reason?: SuspendOrResumeReason,
      extraLaunchParams?: Record<string, string>
    ) => {
      const effectiveReason = reason ?? lastReason;
      lastReason = effectiveReason;
      if (!resumeHandler) {
        awaitingResumeAck = false;
        setState("active");
        return false;
      }
      awaitingResumeAck = true;
      awaitingSuspendAck = false;
      setState("resuming");
      resumeHandler({
        lastSuspendOrResumeReason: effectiveReason,
        launchParams: {
          lastExitOrTerminationReason: "EXIT_UNKNOWN",
          source: "external-control",
          displayMode: getDisplayMode(),
          instant_on_run_mode: "foreground",
          profileType: "adult",
          ...extraLaunchParams,
        },
      });
      return true;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// ─── AppMemoryMonitor ───────────────────────────────────────────────────────

export interface RuntimeMemoryProfile {
  /** Memory limit usage percentage (integer 0..100, default 7). */
  memoryLimitPercent?: number;
  /** Channel available memory in KiB (default derived from maxForegroundMemory and memoryLimitPercent). */
  channelAvailableMemory?: number;
  /** Foreground/background/heap limits in KiB (defaults match Roku OS 16.0.4 43S5045 profile). */
  channelMemoryLimit?: Partial<ChannelMemoryLimit>;
  /** Optional overrides merged into the Hermes-shaped `getTSHeapInfo()` record. */
  tsHeapInfo?: Record<string, string>;
}

export interface RuntimeAppMemoryMonitor extends AppMemoryMonitorRaw {
  enableMemoryWarningEvent(enabled: boolean): void;
}

export interface RuntimeAppMemoryMonitorHandle {
  api: RuntimeAppMemoryMonitor;
  updateProfile: (profile: RuntimeMemoryProfile) => void;
  dispatchWarning: (status: MemoryStatus) => boolean;
}

const DEFAULT_CHANNEL_MEMORY_LIMIT: ChannelMemoryLimit = {
  maxForegroundMemory: 277504,
  maxBackgroundMemory: 220160,
  maxRokuManagedHeapMemory: 212992,
};

function createDefaultTsHeapInfo(): Record<string, string> {
  return {
    hermes_allocatedBytes: "2097152",
    hermes_externalBytes: "0",
    hermes_full_gcCPUTime: "0.000",
    hermes_full_gcCPUTimeSquares: "0.000",
    hermes_full_gcMaxCPUPause: "0.000",
    hermes_full_gcTime: "0.000",
    hermes_full_gcTimeSquares: "0.000",
    hermes_full_maxPause: "0.000",
    hermes_full_numCollections: "0",
    hermes_heapSize: "4194304",
    hermes_numCollections: "1",
    hermes_numMarkStackOverflows: "0",
    hermes_peakAllocatedBytes: "2621440",
    hermes_peakLiveAfterGC: "1572864",
    hermes_totalAllocatedBytes: "3145728",
    hermes_va: "67108864",
    hermes_yg_gcCPUTime: "0.001",
    hermes_yg_gcCPUTimeSquares: "0.000",
    hermes_yg_gcMaxCPUPause: "0.001",
    hermes_yg_gcTime: "0.001",
    hermes_yg_gcTimeSquares: "0.000",
    hermes_yg_maxPause: "0.001",
    hermes_yg_numCollections: "1",
  };
}

export function createAppMemoryMonitorShim(
  initialProfile: RuntimeMemoryProfile = {}
): RuntimeAppMemoryMonitorHandle {
  let limit: ChannelMemoryLimit = {
    ...DEFAULT_CHANNEL_MEMORY_LIMIT,
    ...initialProfile.channelMemoryLimit,
  };
  let memoryLimitPercent = initialProfile.memoryLimitPercent ?? 7;
  let explicitAvailableMemory = initialProfile.channelAvailableMemory;
  let tsHeapInfo: Record<string, string> = {
    ...createDefaultTsHeapInfo(),
    ...initialProfile.tsHeapInfo,
  };
  let warningEnabled = true;
  let warningHandler: ((params: MemoryStatus) => void) | null = null;

  const getAvailableMemory = (): number => {
    if (typeof explicitAvailableMemory === "number" && Number.isFinite(explicitAvailableMemory)) {
      return Math.max(0, Math.round(explicitAvailableMemory));
    }
    return Math.max(0, Math.round(limit.maxForegroundMemory * (1 - memoryLimitPercent / 100)));
  };

  const api: RuntimeAppMemoryMonitor = {
    apiVersion: 0,
    getMemoryLimitPercent: () => Math.max(0, Math.min(100, Math.round(memoryLimitPercent))),
    getChannelAvailableMemory: getAvailableMemory,
    getChannelMemoryLimit: () => ({ ...limit }),
    getTSHeapInfo: () => ({ ...tsHeapInfo }),
    setMemoryWarningHandler: (handler) => {
      warningHandler = handler;
    },
    enableMemoryWarningEvent: (enabled: boolean) => {
      warningEnabled = Boolean(enabled);
    },
  };

  return {
    api,
    updateProfile: (profile) => {
      if (profile.channelMemoryLimit) {
        limit = { ...limit, ...profile.channelMemoryLimit };
      }
      if (typeof profile.memoryLimitPercent === "number" && Number.isFinite(profile.memoryLimitPercent)) {
        memoryLimitPercent = profile.memoryLimitPercent;
      }
      if (profile.channelAvailableMemory !== undefined) {
        explicitAvailableMemory = profile.channelAvailableMemory;
      }
      if (profile.tsHeapInfo) {
        tsHeapInfo = { ...tsHeapInfo, ...profile.tsHeapInfo };
      }
    },
    dispatchWarning: (status) => {
      if (typeof status.memoryUsagePercent === "number" && Number.isFinite(status.memoryUsagePercent)) {
        memoryLimitPercent = status.memoryUsagePercent;
      }
      if (!warningEnabled || !warningHandler) {
        return false;
      }
      warningHandler({ memoryUsagePercent: status.memoryUsagePercent });
      return true;
    },
  };
}

// ─── ComponentLibraryFactory ────────────────────────────────────────────────

export interface RuntimeComponentLibraryConfig {
  components?: string[];
  failLoad?: boolean;
  loadDelayMs?: number;
}

export function createComponentLibraryFactoryShim(
  libraries: Record<string, RuntimeComponentLibraryConfig> = {}
): ComponentLibraryFactory {
  const configured = new Map<string, RuntimeComponentLibraryConfig>(Object.entries(libraries));

  return {
    apiVersion: 0,
    createLibrary: (name: string): ComponentLibrary => {
      // Verified on Roku OS 16.0.4: exact error strings for empty / missing DCL library names.
      if (!name || name.trim().length === 0) {
        throw new Error("Library name cannot be empty");
      }
      const config = configured.get(name);
      if (!config) {
        throw new Error(`Library '${name}' not found in DCL channels`);
      }

      let loadCalled = false;
      let loadedComponents: string[] = [];
      let statusHandler: ((loaded: LoadStatus) => void) | null = null;

      const emitStatus = (status: LoadStatus) => {
        try {
          statusHandler?.(status);
        } catch {
          // Keep library load callbacks isolated.
        }
      };

      return {
        get name() {
          return name;
        },
        get components() {
          return [...loadedComponents];
        },
        setLoadStatusHandler: (handler) => {
          statusHandler = handler;
        },
        load: () => {
          if (loadCalled) {
            throw new Error(`ComponentLibrary '${name}' load() has already been called`);
          }
          loadCalled = true;
          emitStatus(LoadStatus.LOADING);

          const finish = () => {
            if (config.failLoad) {
              emitStatus(LoadStatus.FAILED);
            } else {
              loadedComponents = config.components ? [...config.components] : [];
              emitStatus(LoadStatus.READY);
            }
          };

          if (typeof config.loadDelayMs === "number" && config.loadDelayMs > 0) {
            setTimeout(finish, config.loadDelayMs);
          } else {
            queueMicrotask(finish);
          }
        },
      };
    },
  };
}

// ─── CEC ────────────────────────────────────────────────────────────────────

export interface RuntimeCecHandle {
  api: Cec;
  dispatchStatus: (info: CecInfo) => boolean;
  getStatus: () => CecInfo;
}

export function createCecShim(
  initialStatus: CecInfo = { active: true, state: CecActiveSourceState.Active }
): RuntimeCecHandle {
  let currentStatus: CecInfo = { ...initialStatus };
  let statusHandler: ((cecInfo: CecInfo) => void) | null = null;

  const api: Cec = {
    apiVersion: 0,
    setCECStatusHandler: (handler) => {
      statusHandler = handler;
      if (handler) {
        // Verified on Roku OS 16.0.4: initial CEC status delivers asynchronously, never synchronously.
        queueMicrotask(() => {
          if (statusHandler === handler) {
            handler({ ...currentStatus });
          }
        });
      }
    },
  };

  return {
    api,
    getStatus: () => ({ ...currentStatus }),
    dispatchStatus: (info) => {
      currentStatus = { ...info };
      if (!statusHandler) {
        return false;
      }
      statusHandler({ ...currentStatus });
      return true;
    },
  };
}

// ─── HdmiStatus ─────────────────────────────────────────────────────────────

export interface RuntimeHdmiStatusConfig {
  connected?: boolean;
  hdcpVersion?: string;
  tvPowerStatus?: TvPowerStatus;
}

export interface RuntimeHdmiStatusHandle {
  api: HdmiStatusRaw;
  dispatchStatus: (event: HdmiStatusEventRaw) => boolean;
  dispatchAllmStatus: (event: HdmiAllmStatusEventRaw) => boolean;
  updateConfig: (config: RuntimeHdmiStatusConfig) => void;
}

export function createHdmiStatusShim(
  initialConfig: RuntimeHdmiStatusConfig = {}
): RuntimeHdmiStatusHandle {
  let connected = initialConfig.connected ?? true;
  let hdcpVersion = initialConfig.hdcpVersion ?? "2.2";
  let tvPowerStatus: TvPowerStatus = initialConfig.tvPowerStatus ?? "on";
  let statusHandler: ((info: HdmiStatusEventRaw) => void) | null = null;
  let allmStatusHandler: ((info: HdmiAllmStatusEventRaw) => void) | null = null;

  const api: HdmiStatusRaw = {
    apiVersion: 0,
    isConnected: () => connected,
    getHdcpVersion: () => hdcpVersion,
    isHdcpActive: (version: string) => {
      if (!connected || !hdcpVersion) {
        return false;
      }
      const currentNum = Number.parseFloat(hdcpVersion);
      const requestedNum = Number.parseFloat(version);
      if (Number.isFinite(currentNum) && Number.isFinite(requestedNum)) {
        return currentNum >= requestedNum;
      }
      return hdcpVersion === version;
    },
    getTVPowerStatus: () => tvPowerStatus,
    setStatusHandler: (handler) => {
      statusHandler = handler;
    },
    setAllmStatusHandler: (handler) => {
      allmStatusHandler = handler;
    },
  };

  return {
    api,
    updateConfig: (config) => {
      if (typeof config.connected === "boolean") {
        connected = config.connected;
      }
      if (typeof config.hdcpVersion === "string") {
        hdcpVersion = config.hdcpVersion;
      }
      if (config.tvPowerStatus) {
        tvPowerStatus = config.tvPowerStatus;
      }
    },
    dispatchStatus: (event) => {
      if (typeof event.Plugged === "boolean") {
        connected = event.Plugged;
      }
      if (!statusHandler) {
        return false;
      }
      statusHandler({ ...event });
      return true;
    },
    dispatchAllmStatus: (event) => {
      if (!allmStatusHandler) {
        return false;
      }
      allmStatusHandler({ ...event });
      return true;
    },
  };
}

// ─── SignalBeacon Log ───────────────────────────────────────────────────────

export interface SignalBeaconRecord {
  name: AppBeaconName;
  timestamp: number;
  isoTime: string;
}

export type SignalBeaconListener = (record: SignalBeaconRecord) => void;

export interface SignalBeaconRuntimeHandle {
  api: SignalBeacon;
  getRecords: () => SignalBeaconRecord[];
  clearRecords: () => void;
  subscribe: (listener: SignalBeaconListener) => () => void;
}

export function createSignalBeaconRuntime(): SignalBeaconRuntimeHandle {
  const records: SignalBeaconRecord[] = [];
  const listeners = new Set<SignalBeaconListener>();

  const api: SignalBeacon = {
    signal: (beaconName: AppBeaconName) => {
      const timestamp = Date.now();
      const record: SignalBeaconRecord = {
        name: beaconName,
        timestamp,
        isoTime: new Date(timestamp).toISOString(),
      };
      records.push(record);
      if (records.length > 200) {
        records.splice(0, records.length - 200);
      }
      console.debug(`[rsg-web:SignalBeacon] ${beaconName}`);
      for (const listener of listeners) {
        try {
          listener(record);
        } catch {
          // Keep beacon observers isolated from app code.
        }
      }
    },
  };

  return {
    api,
    getRecords: () => records.map((entry) => ({ ...entry })),
    clearRecords: () => {
      records.length = 0;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
