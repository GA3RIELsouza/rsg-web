export interface FakeClockOptions {
  /** Initial virtual timestamp in ms for `Date.now()` (default: current `Date.now()`). */
  now?: number;
  /** Initial virtual timestamp in ms for `performance.now()` (default: `0`). */
  performanceNow?: number;
  /** Default frame step in ms used by `advanceFrames()` / `advanceTime()` (default: `1000 / 60`). */
  frameIntervalMs?: number;
  /**
   * Also intercept `setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`, and `Date.now`
   * (default: `true`). Pass `false` to mock only `requestAnimationFrame` / `cancelAnimationFrame`
   * / `performance.now`.
   */
  fakeTimers?: boolean;
}

export interface AdvanceClockOptions {
  /** Override frame interval in ms for this call (default: active clock's `frameIntervalMs` or `1000 / 60`). */
  frameIntervalMs?: number;
  /** Optional callback invoked after advancement (e.g. awaiting a SceneGraph transaction). */
  afterAdvance?: () => Promise<void>;
}

export interface RunAllTimersAndFramesOptions {
  /** Maximum chronological event steps before throwing on an infinite repeating loop (default: `1000`). */
  maxIterations?: number;
  /** Override frame interval in ms (default: active clock's `frameIntervalMs`). */
  frameIntervalMs?: number;
  /** Optional callback invoked after completion (e.g. awaiting a SceneGraph transaction). */
  afterAdvance?: () => Promise<void>;
}

export interface FakeClockHandle {
  /** Current virtual `performance.now()` timestamp in ms. */
  readonly performanceNow: number;
  /** Current virtual `Date.now()` timestamp in ms. */
  readonly now: number;
  /** Number of currently queued `requestAnimationFrame` callbacks. */
  readonly pendingAnimationFrameCount: number;
  /** Number of currently queued `setTimeout` / `setInterval` timers (when `fakeTimers: true`). */
  readonly pendingTimerCount: number;
  /** Advance virtual time by `ms` milliseconds, firing due timers and animation frames in chronological order. */
  advanceTime: (ms: number, options?: AdvanceClockOptions) => Promise<void>;
  /** Advance `frames` animation frames (default: `1`), stepping by `frameIntervalMs` per frame. */
  advanceFrames: (frames?: number, options?: AdvanceClockOptions) => Promise<void>;
  /** Run a single animation frame step immediately (stepping by `deltaMs ?? frameIntervalMs`). */
  tickFrame: (deltaMs?: number, afterAdvance?: () => Promise<void>) => Promise<void>;
  /** Flush all queued timers and animation frames chronologically until quiescent. */
  runAllTimersAndFrames: (options?: RunAllTimersAndFramesOptions) => Promise<void>;
  /** Restore all patched global timer / RAF / clock functions. */
  restore: () => void;
}

interface ScheduledTimer {
  id: number;
  fn: (...args: unknown[]) => void;
  args: unknown[];
  dueAtPerf: number;
  intervalMs: number | null;
}

interface PatchedProperty {
  target: Record<string, unknown>;
  key: string;
  hadOwn: boolean;
  descriptor: PropertyDescriptor | undefined;
}

const DEFAULT_FRAME_INTERVAL_MS = 1000 / 60;
const MAX_ADVANCE_STEPS = 10_000;

let activeClock: FakeClockHandle | null = null;

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function patchProperty(
  patches: PatchedProperty[],
  target: unknown,
  key: string,
  value: unknown
): void {
  if (!target || (typeof target !== "object" && typeof target !== "function")) {
    return;
  }
  const obj = target as Record<string, unknown>;
  const hadOwn = Object.prototype.hasOwnProperty.call(obj, key);
  const descriptor = Object.getOwnPropertyDescriptor(obj, key);
  patches.push({ target: obj, key, hadOwn, descriptor });
  try {
    Object.defineProperty(obj, key, {
      value,
      configurable: true,
      writable: true,
    });
  } catch {
    obj[key] = value;
  }
}

function restoreProperties(patches: PatchedProperty[]): void {
  for (let i = patches.length - 1; i >= 0; i--) {
    const { target, key, hadOwn, descriptor } = patches[i];
    try {
      if (hadOwn && descriptor) {
        Object.defineProperty(target, key, descriptor);
      } else {
        delete target[key];
      }
    } catch {
      if (descriptor && "value" in descriptor) {
        target[key] = descriptor.value;
      }
    }
  }
  patches.length = 0;
}

function getPatchTargets(): unknown[] {
  const targets: unknown[] = [globalThis];
  if (typeof window !== "undefined" && (window as unknown) !== globalThis) {
    targets.push(window);
  }
  return targets;
}

export function getActiveFakeClock(): FakeClockHandle | null {
  return activeClock;
}

export function restoreFakeClock(): void {
  if (activeClock) {
    activeClock.restore();
  }
}

export function installFakeClock(options: FakeClockOptions = {}): FakeClockHandle {
  if (activeClock) {
    activeClock.restore();
  }

  const defaultFrameIntervalMs =
    typeof options.frameIntervalMs === "number" && options.frameIntervalMs > 0
      ? options.frameIntervalMs
      : DEFAULT_FRAME_INTERVAL_MS;
  const fakeTimers = options.fakeTimers !== false;

  let currentPerfNow =
    typeof options.performanceNow === "number" && Number.isFinite(options.performanceNow)
      ? options.performanceNow
      : 0;
  let currentDateNow =
    typeof options.now === "number" && Number.isFinite(options.now) ? options.now : Date.now();
  let lastFrameAt = currentPerfNow;
  let restored = false;

  let nextRafId = 1;
  let nextTimerId = 1;
  const rafQueue = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, ScheduledTimer>();
  const patches: PatchedProperty[] = [];

  const scheduleRaf = (callback: FrameRequestCallback): number => {
    const id = nextRafId++;
    rafQueue.set(id, callback);
    return id;
  };

  const cancelRaf = (id: number): void => {
    rafQueue.delete(id);
  };

  const scheduleTimeout = (
    handler: TimerHandler,
    timeout?: number,
    ...args: unknown[]
  ): number => {
    const id = nextTimerId++;
    if (typeof handler !== "function") {
      return id;
    }
    const rawDelay = typeof timeout === "number" && Number.isFinite(timeout) ? timeout : 0;
    const delay = Math.max(0, rawDelay);
    timers.set(id, {
      id,
      fn: handler as (...fnArgs: unknown[]) => void,
      args,
      dueAtPerf: currentPerfNow + delay,
      intervalMs: null,
    });
    return id;
  };

  const scheduleInterval = (
    handler: TimerHandler,
    timeout?: number,
    ...args: unknown[]
  ): number => {
    const id = nextTimerId++;
    if (typeof handler !== "function") {
      return id;
    }
    const rawDelay = typeof timeout === "number" && Number.isFinite(timeout) ? timeout : 0;
    const intervalMs = Math.max(1, rawDelay);
    timers.set(id, {
      id,
      fn: handler as (...fnArgs: unknown[]) => void,
      args,
      dueAtPerf: currentPerfNow + intervalMs,
      intervalMs,
    });
    return id;
  };

  const clearScheduledTimer = (id?: number): void => {
    if (typeof id === "number") {
      timers.delete(id);
    }
  };

  // Patch performance.now, RAF/CAF, and optionally timers + Date.now.
  const targets = getPatchTargets();
  for (const target of targets) {
    patchProperty(patches, target, "requestAnimationFrame", scheduleRaf);
    patchProperty(patches, target, "cancelAnimationFrame", cancelRaf);
    if (fakeTimers) {
      patchProperty(patches, target, "setTimeout", scheduleTimeout);
      patchProperty(patches, target, "clearTimeout", clearScheduledTimer);
      patchProperty(patches, target, "setInterval", scheduleInterval);
      patchProperty(patches, target, "clearInterval", clearScheduledTimer);
    }
  }

  if (typeof globalThis.performance !== "undefined") {
    patchProperty(patches, globalThis.performance, "now", () => currentPerfNow);
  }
  if (
    typeof window !== "undefined" &&
    window.performance &&
    window.performance !== globalThis.performance
  ) {
    patchProperty(patches, window.performance, "now", () => currentPerfNow);
  }
  if (fakeTimers) {
    patchProperty(patches, Date, "now", () => Math.floor(currentDateNow));
  }

  const assertActive = () => {
    if (restored) {
      throw new Error("FakeClock has already been restored. Call installFakeClock() again to use it.");
    }
  };

  const findEarliestTimer = (): ScheduledTimer | null => {
    let earliest: ScheduledTimer | null = null;
    for (const timer of timers.values()) {
      if (
        !earliest ||
        timer.dueAtPerf < earliest.dueAtPerf ||
        (timer.dueAtPerf === earliest.dueAtPerf && timer.id < earliest.id)
      ) {
        earliest = timer;
      }
    }
    return earliest;
  };

  const advanceClockTo = (nextPerf: number) => {
    if (nextPerf > currentPerfNow) {
      const delta = nextPerf - currentPerfNow;
      currentPerfNow = nextPerf;
      currentDateNow += delta;
    }
  };

  const runRafBatch = () => {
    lastFrameAt = currentPerfNow;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) {
      cb(currentPerfNow);
    }
  };

  const runTimer = (timer: ScheduledTimer) => {
    if (!timers.has(timer.id)) {
      return;
    }
    if (timer.intervalMs !== null) {
      timer.dueAtPerf = currentPerfNow + timer.intervalMs;
    } else {
      timers.delete(timer.id);
    }
    timer.fn(...timer.args);
  };

  const advanceTime = async (ms: number, advanceOptions: AdvanceClockOptions = {}): Promise<void> => {
    assertActive();
    if (!Number.isFinite(ms) || ms < 0) {
      throw new RangeError(`advanceTime requires a non-negative finite number of ms (got ${ms}).`);
    }

    const frameInterval =
      typeof advanceOptions.frameIntervalMs === "number" && advanceOptions.frameIntervalMs > 0
        ? advanceOptions.frameIntervalMs
        : defaultFrameIntervalMs;

    const targetPerf = currentPerfNow + ms;
    let steps = 0;

    while (steps < MAX_ADVANCE_STEPS) {
      const earliestTimer = findEarliestTimer();
      const timerDue =
        earliestTimer && earliestTimer.dueAtPerf <= targetPerf ? earliestTimer : null;
      const nextFrameDue =
        rafQueue.size > 0 ? Math.max(currentPerfNow, lastFrameAt + frameInterval) : null;
      const frameDue = nextFrameDue !== null && nextFrameDue <= targetPerf ? nextFrameDue : null;

      if (!timerDue && frameDue === null) {
        break;
      }

      steps++;
      if (timerDue && (frameDue === null || timerDue.dueAtPerf <= frameDue)) {
        advanceClockTo(timerDue.dueAtPerf);
        runTimer(timerDue);
      } else if (frameDue !== null) {
        advanceClockTo(frameDue);
        runRafBatch();
      }
      await flushMicrotasks();
    }

    if (steps >= MAX_ADVANCE_STEPS) {
      throw new Error(
        `FakeClock.advanceTime(${ms}) exceeded ${MAX_ADVANCE_STEPS} scheduled steps; check for a 0ms timer loop.`
      );
    }

    advanceClockTo(targetPerf);
    await flushMicrotasks();
    if (advanceOptions.afterAdvance) {
      await advanceOptions.afterAdvance();
    }
  };

  const advanceFrames = async (
    frames = 1,
    advanceOptions: AdvanceClockOptions = {}
  ): Promise<void> => {
    assertActive();
    const count = Math.trunc(frames);
    if (!Number.isFinite(count) || count < 0) {
      throw new RangeError(`advanceFrames requires a non-negative integer frame count (got ${frames}).`);
    }

    const frameInterval =
      typeof advanceOptions.frameIntervalMs === "number" && advanceOptions.frameIntervalMs > 0
        ? advanceOptions.frameIntervalMs
        : defaultFrameIntervalMs;

    for (let i = 0; i < count; i++) {
      const frameTarget = currentPerfNow + frameInterval;
      let timerSteps = 0;
      while (timerSteps < MAX_ADVANCE_STEPS) {
        const earliestTimer = findEarliestTimer();
        if (!earliestTimer || earliestTimer.dueAtPerf > frameTarget) {
          break;
        }
        timerSteps++;
        advanceClockTo(earliestTimer.dueAtPerf);
        runTimer(earliestTimer);
        await flushMicrotasks();
      }
      advanceClockTo(frameTarget);
      if (rafQueue.size > 0) {
        runRafBatch();
      } else {
        lastFrameAt = currentPerfNow;
      }
      await flushMicrotasks();
    }

    if (advanceOptions.afterAdvance) {
      await advanceOptions.afterAdvance();
    }
  };

  const tickFrame = async (
    deltaMs?: number,
    afterAdvance?: () => Promise<void>
  ): Promise<void> => {
    await advanceFrames(1, {
      frameIntervalMs: deltaMs ?? defaultFrameIntervalMs,
      afterAdvance,
    });
  };

  const runAllTimersAndFrames = async (
    runOptions: RunAllTimersAndFramesOptions = {}
  ): Promise<void> => {
    assertActive();
    const maxIterations = Math.max(1, Math.trunc(runOptions.maxIterations ?? 1000));
    const frameInterval =
      typeof runOptions.frameIntervalMs === "number" && runOptions.frameIntervalMs > 0
        ? runOptions.frameIntervalMs
        : defaultFrameIntervalMs;

    let iterations = 0;
    while (timers.size > 0 || rafQueue.size > 0) {
      if (iterations >= maxIterations) {
        throw new Error(
          `FakeClock.runAllTimersAndFrames() exceeded maxIterations (${maxIterations}); a timer or repeating animation may be scheduling work indefinitely.`
        );
      }
      iterations++;

      const earliestTimer = findEarliestTimer();
      const frameDue =
        rafQueue.size > 0 ? Math.max(currentPerfNow, lastFrameAt + frameInterval) : null;

      if (earliestTimer && (frameDue === null || earliestTimer.dueAtPerf <= frameDue)) {
        advanceClockTo(earliestTimer.dueAtPerf);
        runTimer(earliestTimer);
      } else if (frameDue !== null) {
        advanceClockTo(frameDue);
        runRafBatch();
      }
      await flushMicrotasks();
    }

    if (runOptions.afterAdvance) {
      await runOptions.afterAdvance();
    }
  };

  const restore = () => {
    if (restored) {
      return;
    }
    restored = true;
    rafQueue.clear();
    timers.clear();
    restoreProperties(patches);
    if (activeClock === handle) {
      activeClock = null;
    }
  };

  const handle: FakeClockHandle = {
    get performanceNow() {
      return currentPerfNow;
    },
    get now() {
      return Math.floor(currentDateNow);
    },
    get pendingAnimationFrameCount() {
      return rafQueue.size;
    },
    get pendingTimerCount() {
      return timers.size;
    },
    advanceTime,
    advanceFrames,
    tickFrame,
    runAllTimersAndFrames,
    restore,
  };

  activeClock = handle;
  return handle;
}
