export type RuntimeDiagnosticCategory =
  | "unknown-node"
  | "poster-load"
  | "font-load"
  | "unsupported-singleton";

export type RuntimeDiagnosticSeverity = "warning" | "error";

export interface RuntimeDiagnostic {
  id: string;
  category: RuntimeDiagnosticCategory;
  severity: RuntimeDiagnosticSeverity;
  message: string;
  count: number;
  firstSeenAt: number;
  lastSeenAt: number;
  tag?: string;
  nodeId?: string;
  nodeRef?: object;
  uri?: string;
  resolvedUrl?: string;
  singletonName?: string;
}

export interface RuntimeDiagnosticInput {
  id?: string;
  category: RuntimeDiagnosticCategory;
  severity?: RuntimeDiagnosticSeverity;
  message: string;
  tag?: string;
  nodeId?: string;
  nodeRef?: object;
  uri?: string;
  resolvedUrl?: string;
  singletonName?: string;
}

export interface DiagnosticsOptions {
  /** Log recorded diagnostics via `console.warn` / `console.error` (default: false). */
  consoleWarnings?: boolean;
}

export interface DiagnosticsCollector {
  record: (input: RuntimeDiagnosticInput) => RuntimeDiagnostic;
  updateNodeId: (nodeRef: object, nodeId: string | undefined) => void;
  getDiagnostics: () => RuntimeDiagnostic[];
  getTotalCount: () => number;
  getUniqueCount: () => number;
  isConsoleWarningsEnabled: () => boolean;
  setConsoleWarningsEnabled: (enabled: boolean) => void;
  clear: () => void;
  subscribe: (listener: () => void) => () => void;
  dispose: () => void;
}

function buildDiagnosticKey(input: RuntimeDiagnosticInput): string {
  if (input.id) {
    return input.id;
  }
  switch (input.category) {
    case "unknown-node":
      return `unknown-node:${input.tag ?? input.message}`;
    case "poster-load":
      return `poster-load:${input.uri || input.resolvedUrl || input.message}`;
    case "font-load":
      return `font-load:${input.uri || input.resolvedUrl || input.message}`;
    case "unsupported-singleton":
      return `unsupported-singleton:${input.singletonName ?? input.message}`;
  }
}

export function createDiagnosticsCollector(
  options: DiagnosticsOptions = {}
): DiagnosticsCollector {
  const entries = new Map<string, RuntimeDiagnostic>();
  const listeners = new Set<() => void>();
  let consoleWarnings = options.consoleWarnings === true;
  let disposed = false;

  const notify = () => {
    if (disposed) {
      return;
    }
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // Keep diagnostic recording resilient to observer errors.
      }
    }
  };

  const logToConsole = (entry: RuntimeDiagnostic) => {
    if (!consoleWarnings) {
      return;
    }
    const suffix = entry.count > 1 ? ` (×${entry.count})` : "";
    const line = `[rsg-web:diagnostics] [${entry.category}] ${entry.message}${suffix}`;
    if (entry.severity === "error") {
      console.error(line);
    } else {
      console.warn(line);
    }
  };

  const record = (input: RuntimeDiagnosticInput): RuntimeDiagnostic => {
    const id = buildDiagnosticKey(input);
    const now = Date.now();
    const severity: RuntimeDiagnosticSeverity = input.severity ?? "warning";
    const existing = entries.get(id);

    if (existing) {
      existing.count += 1;
      existing.lastSeenAt = now;
      existing.message = input.message;
      if (severity === "error") {
        existing.severity = "error";
      }
      if (input.tag !== undefined) {
        existing.tag = input.tag;
      }
      if (input.nodeRef !== undefined) {
        existing.nodeRef = input.nodeRef;
        existing.nodeId = input.nodeId;
      } else if (input.nodeId !== undefined) {
        existing.nodeId = input.nodeId;
      }
      if (input.uri !== undefined) {
        existing.uri = input.uri;
      }
      if (input.resolvedUrl !== undefined) {
        existing.resolvedUrl = input.resolvedUrl;
      }
      if (input.singletonName !== undefined) {
        existing.singletonName = input.singletonName;
      }
      logToConsole(existing);
      notify();
      return { ...existing };
    }

    const entry: RuntimeDiagnostic = {
      id,
      category: input.category,
      severity,
      message: input.message,
      count: 1,
      firstSeenAt: now,
      lastSeenAt: now,
      ...(input.tag !== undefined ? { tag: input.tag } : {}),
      ...(input.nodeId !== undefined ? { nodeId: input.nodeId } : {}),
      ...(input.nodeRef !== undefined ? { nodeRef: input.nodeRef } : {}),
      ...(input.uri !== undefined ? { uri: input.uri } : {}),
      ...(input.resolvedUrl !== undefined ? { resolvedUrl: input.resolvedUrl } : {}),
      ...(input.singletonName !== undefined ? { singletonName: input.singletonName } : {}),
    };
    entries.set(id, entry);
    logToConsole(entry);
    notify();
    return { ...entry };
  };

  const updateNodeId = (nodeRef: object, nodeId: string | undefined) => {
    let changed = false;
    const normalized = nodeId && nodeId.length > 0 ? nodeId : undefined;
    for (const entry of entries.values()) {
      if (entry.nodeRef === nodeRef && entry.nodeId !== normalized) {
        entry.nodeId = normalized;
        changed = true;
      }
    }
    if (changed) {
      notify();
    }
  };

  const getDiagnostics = (): RuntimeDiagnostic[] => {
    return Array.from(entries.values(), (entry) => ({ ...entry }));
  };

  const getTotalCount = (): number => {
    let total = 0;
    for (const entry of entries.values()) {
      total += entry.count;
    }
    return total;
  };

  const getUniqueCount = (): number => entries.size;

  const clear = () => {
    if (entries.size === 0) {
      return;
    }
    entries.clear();
    notify();
  };

  const subscribe = (listener: () => void): (() => void) => {
    if (disposed) {
      return () => {};
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const dispose = () => {
    disposed = true;
    listeners.clear();
  };

  return {
    record,
    updateNodeId,
    getDiagnostics,
    getTotalCount,
    getUniqueCount,
    isConsoleWarningsEnabled: () => consoleWarnings,
    setConsoleWarningsEnabled: (enabled: boolean) => {
      consoleWarnings = Boolean(enabled);
    },
    clear,
    subscribe,
    dispose,
  };
}
