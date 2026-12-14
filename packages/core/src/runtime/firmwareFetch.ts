import type {
  AbortController as FirmwareAbortControllerConstructor,
  AbortControllerHostFunc,
  AbortControllerInstance,
  AbortSignal as FirmwareAbortSignalConstructor,
  AbortSignalHostFunc,
  AbortSignalInstance,
  FetchFunction,
  Headers as FirmwareHeadersConstructor,
  HeadersHostFunc,
  HeadersInit as FirmwareHeadersInit,
  HeadersInstance,
  HttpsAgent as FirmwareHttpsAgentConstructor,
  HttpsAgentHostFunc,
  HttpsAgentInstance,
  HttpsAgentOptions,
  Request as FirmwareRequestConstructor,
  RequestHostFunc,
  RequestInit as FirmwareRequestInit,
  RequestInstance,
  RequestMethod,
  Response as FirmwareResponseConstructor,
  ResponseHostFunc,
  ResponseInstance,
} from "@roku-sdk/interfaces";

export interface FirmwareFetchError {
  readonly name: string;
  readonly message: string;
  toString(): string;
}

export interface FirmwareFetchOptions {
  /** Underlying fetch transport (defaults to the host `globalThis.fetch` captured before install). */
  fetch?: typeof globalThis.fetch;
  /**
   * Store response header keys lower-cased (default: `true`, matching `@roku-sdk/interfaces`
   * and browser Fetch / HTTP/2 semantics consistently across Chromium, Node, and `happy-dom`).
   * Set to `false` to preserve verbatim response header casing from the underlying transport
   * (e.g. HTTP/1.1 servers on Roku OS 16.0.4).
   */
  lowercaseResponseHeaders?: boolean;
}

export interface FirmwareFetchEnvironment {
  fetch: FetchFunction;
  Headers: FirmwareHeadersConstructor;
  Request: FirmwareRequestConstructor;
  Response: FirmwareResponseConstructor;
  HttpsAgent: FirmwareHttpsAgentConstructor;
  AbortController: FirmwareAbortControllerConstructor;
  AbortSignal: FirmwareAbortSignalConstructor;
  HeadersHostFunc: HeadersHostFunc;
  RequestHostFunc: RequestHostFunc;
  ResponseHostFunc: ResponseHostFunc;
  HttpsAgentHostFunc: HttpsAgentHostFunc;
  AbortControllerHostFunc: AbortControllerHostFunc;
  AbortSignalHostFunc: AbortSignalHostFunc;
}

interface AbortSignalInternalState {
  aborted: boolean;
  reason: string;
  listeners: Set<() => void>;
}

interface RequestInternalState {
  url: string;
  method: RequestMethod;
  headers: HeadersInstance;
  body?: string;
  signal?: AbortSignalInstance;
  agent?: HttpsAgentInstance;
}

const abortSignalInternals = new WeakMap<object, AbortSignalInternalState>();
const requestInternals = new WeakMap<object, RequestInternalState>();

function createFirmwareErrorObject(name: string, message: string): FirmwareFetchError {
  return {
    name,
    message,
    toString() {
      return `${name}: ${message}`;
    },
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function createFirmwareHeadersInstance(
  init?: FirmwareHeadersInit,
  hasArg = false
): HeadersInstance {
  if (hasArg && !isPlainRecord(init)) {
    throw new Error("Headers constructor argument must be an object");
  }

  // Verified on Roku OS 16.0.4: header storage is case-sensitive, get() returns undefined when
  // absent, append() does not overwrite an existing exact key, keys()/values() return plain Arrays,
  // and entries/forEach/Symbol.iterator are absent.
  const entries = new Map<string, string>();
  if (init) {
    if (
      typeof (init as unknown as HeadersInstance).keys === "function" &&
      typeof (init as unknown as HeadersInstance).get === "function"
    ) {
      const src = init as unknown as HeadersInstance;
      const keys = src.keys();
      if (Array.isArray(keys)) {
        for (const k of keys) {
          const val = src.get(k);
          if (val !== undefined) {
            entries.set(String(k), String(val));
          }
        }
      }
    } else {
      for (const [k, v] of Object.entries(init)) {
        if (v !== undefined) {
          entries.set(String(k), String(v));
        }
      }
    }
  }

  const getSortedKeys = (): string[] => Array.from(entries.keys()).sort();

  const headers: HeadersInstance = {
    append(name: string, value: string): void {
      const key = String(name);
      if (!entries.has(key)) {
        entries.set(key, String(value));
      }
    },
    set(name: string, value: string): void {
      entries.set(String(name), String(value));
    },
    delete(name: string): void {
      entries.delete(String(name));
    },
    get(name: string): string | undefined {
      return entries.get(String(name));
    },
    has(name: string): boolean {
      return entries.has(String(name));
    },
    keys(): string[] {
      return getSortedKeys();
    },
    values(): string[] {
      const sorted = getSortedKeys();
      return sorted.map((k) => entries.get(k) as string);
    },
  };

  return headers;
}

function createFirmwareAbortSignalInstance(): {
  signal: AbortSignalInstance;
  state: AbortSignalInternalState;
} {
  const state: AbortSignalInternalState = {
    aborted: false,
    reason: "",
    listeners: new Set(),
  };

  // Verified on Roku OS 16.0.4: only `aborted` and `reason` ("") exist; no addEventListener,
  // removeEventListener, throwIfAborted, or onabort.
  const signal: AbortSignalInstance = {
    get aborted(): boolean {
      return state.aborted;
    },
    get reason(): string {
      return state.reason;
    },
  };

  abortSignalInternals.set(signal, state);
  return { signal, state };
}

function createFirmwareAbortControllerInstance(strictHostAbort: boolean): AbortControllerInstance {
  const { signal, state } = createFirmwareAbortSignalInstance();

  return {
    get signal(): AbortSignalInstance {
      return signal;
    },
    abort(...args: unknown[]): void {
      let nextReason = "AbortError";
      if (args.length > 0) {
        const rawReason = args[0];
        if (!strictHostAbort && rawReason === undefined) {
          nextReason = "AbortError";
        } else if (typeof rawReason !== "string") {
          throw new Error(`Value is ${typeof rawReason}, expected a String`);
        } else {
          nextReason = rawReason;
        }
      }
      if (state.aborted) {
        return;
      }
      state.aborted = true;
      state.reason = nextReason;
      const listeners = Array.from(state.listeners);
      state.listeners.clear();
      for (const listener of listeners) {
        try {
          listener();
        } catch {
          // Keep abort listeners isolated.
        }
      }
    },
  };
}

function createFirmwareHttpsAgentInstance(
  options?: HttpsAgentOptions,
  hasArg = false
): HttpsAgentInstance {
  if (!hasArg) {
    throw new Error("HttpsAgent constructor requires one argument");
  }
  const certFile =
    options && typeof options === "object" && typeof options.certificatesFile === "string"
      ? options.certificatesFile
      : "";
  return {
    certificates_file: certFile,
  };
}

function createFirmwareRequestInstance(
  url: string,
  init?: FirmwareRequestInit
): RequestInstance {
  if (init && init.body !== undefined && typeof init.body !== "string") {
    throw new Error("Request body must be a string");
  }

  const normalizedUrl = String(url);
  const method: RequestMethod = (init?.method ?? "GET") as RequestMethod;
  const headers = createFirmwareHeadersInstance(init?.headers, init?.headers !== undefined);

  // Verified on Roku OS 16.0.4: Request reads back url, method, headers, and `{ used: false }`
  // for body; signal and agent are not readable on the returned instance.
  const request: RequestInstance & { readonly body: { readonly used: boolean } } = {
    get url() {
      return normalizedUrl;
    },
    get method() {
      return method;
    },
    get headers() {
      return headers;
    },
    get body() {
      return { used: false };
    },
  };

  requestInternals.set(request, {
    url: normalizedUrl,
    method,
    headers,
    body: init?.body,
    signal: init?.signal,
    agent: init?.agent,
  });

  return request;
}

function createEmptyFirmwareResponseInstance(): ResponseInstance {
  const headers = createFirmwareHeadersInstance(undefined, false);
  const rejectEmpty = (): Promise<never> =>
    Promise.reject(new Error("Response body format callback is not set"));

  return {
    get url() {
      return "";
    },
    get status() {
      return -1;
    },
    get ok() {
      return false;
    },
    get error() {
      return "";
    },
    get headers() {
      return headers;
    },
    text: rejectEmpty,
    json: rejectEmpty,
    arrayBuffer: rejectEmpty,
    blob: rejectEmpty,
  };
}

function extractResponseHeaders(
  rawHeaders: unknown,
  lowercaseKeys: boolean
): HeadersInstance {
  const map: Record<string, string> = {};
  if (rawHeaders && typeof rawHeaders === "object") {
    const candidate = rawHeaders as {
      forEach?: (cb: (value: string, key: string) => void) => void;
      entries?: () => Iterable<[string, string]>;
      keys?: () => string[];
      get?: (key: string) => string | null | undefined;
    };
    if (typeof candidate.forEach === "function") {
      candidate.forEach((value, key) => {
        const k = lowercaseKeys ? key.toLowerCase() : key;
        map[k] = String(value);
      });
    } else if (typeof candidate.entries === "function") {
      for (const [key, value] of candidate.entries()) {
        const k = lowercaseKeys ? key.toLowerCase() : key;
        map[k] = String(value);
      }
    } else if (typeof candidate.keys === "function" && typeof candidate.get === "function") {
      const keys = candidate.keys();
      if (Array.isArray(keys)) {
        for (const key of keys) {
          const val = candidate.get(key);
          if (val !== null && val !== undefined) {
            const k = lowercaseKeys ? key.toLowerCase() : key;
            map[k] = String(val);
          }
        }
      }
    } else {
      for (const [key, value] of Object.entries(rawHeaders as Record<string, unknown>)) {
        if (value !== undefined && value !== null) {
          const k = lowercaseKeys ? key.toLowerCase() : key;
          map[k] = String(value);
        }
      }
    }
  }
  return createFirmwareHeadersInstance(map, true);
}

function wrapUnderlyingResponse(
  rawResponse: globalThis.Response,
  fallbackUrl: string,
  lowercaseResponseHeaders: boolean
): ResponseInstance {
  const url = typeof rawResponse.url === "string" && rawResponse.url.length > 0
    ? rawResponse.url
    : fallbackUrl;
  const status = typeof rawResponse.status === "number" ? rawResponse.status : 200;
  const ok = status >= 200 && status < 300;
  const headers = extractResponseHeaders(rawResponse.headers, lowercaseResponseHeaders);
  let bodyRead = false;

  const claimBody = (): Error | null => {
    if (bodyRead) {
      return new Error("Response body format already set");
    }
    bodyRead = true;
    return null;
  };

  const readArrayBuffer = async (): Promise<ArrayBuffer> => {
    if (typeof rawResponse.arrayBuffer === "function") {
      const buf = await rawResponse.arrayBuffer();
      if (buf instanceof ArrayBuffer) {
        return buf;
      }
      if (ArrayBuffer.isView(buf)) {
        const view = buf as ArrayBufferView;
        return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
      }
    }
    if (typeof rawResponse.text === "function") {
      const txt = await rawResponse.text();
      const encoded = new TextEncoder().encode(txt);
      return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
    }
    return new ArrayBuffer(0);
  };

  const readText = async (): Promise<string> => {
    if (typeof rawResponse.text === "function") {
      return await rawResponse.text();
    }
    const buf = await readArrayBuffer();
    return new TextDecoder().decode(new Uint8Array(buf));
  };

  return {
    get url() {
      return url;
    },
    get status() {
      return status;
    },
    get ok() {
      return ok;
    },
    get error() {
      return "";
    },
    get headers() {
      return headers;
    },
    async text(): Promise<string> {
      const err = claimBody();
      if (err) {
        throw err;
      }
      return readText();
    },
    async json<T>(): Promise<T> {
      const err = claimBody();
      if (err) {
        throw err;
      }
      const txt = await readText();
      return JSON.parse(txt) as T;
    },
    async arrayBuffer(): Promise<ArrayBuffer> {
      const err = claimBody();
      if (err) {
        throw err;
      }
      return readArrayBuffer();
    },
    async blob(): Promise<ArrayBuffer> {
      // Verified on Roku OS 16.0.4: Response.blob() resolves an ArrayBuffer (device has no Blob).
      const err = claimBody();
      if (err) {
        throw err;
      }
      return readArrayBuffer();
    },
  };
}

function collectOutgoingHeaders(headersInput?: FirmwareHeadersInit | HeadersInstance): Record<string, string> | undefined {
  if (!headersInput) {
    return undefined;
  }
  const out: Record<string, string> = {};
  const maybeHeaders = headersInput as Partial<HeadersInstance>;
  if (typeof maybeHeaders.keys === "function" && typeof maybeHeaders.get === "function") {
    const keys = maybeHeaders.keys();
    if (Array.isArray(keys)) {
      for (const k of keys) {
        const v = maybeHeaders.get(k);
        if (v !== undefined) {
          out[k] = v;
        }
      }
      return out;
    }
  }
  for (const [k, v] of Object.entries(headersInput)) {
    if (v !== undefined) {
      out[k] = String(v);
    }
  }
  return out;
}

export function createFirmwareFetchEnvironment(
  options: FirmwareFetchOptions = {}
): FirmwareFetchEnvironment {
  const baseFetch = options.fetch ?? (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : undefined);
  const NativeAbortController =
    typeof globalThis.AbortController === "function" ? globalThis.AbortController : undefined;
  const lowercaseResponseHeaders = options.lowercaseResponseHeaders !== false;

  const HeadersHostFunc: HeadersHostFunc = function (init?: FirmwareHeadersInit): HeadersInstance {
    return createFirmwareHeadersInstance(init, arguments.length > 0);
  };

  const RequestHostFunc: RequestHostFunc = function (
    url: string,
    init?: FirmwareRequestInit
  ): RequestInstance {
    return createFirmwareRequestInstance(url, init);
  };

  const ResponseHostFunc: ResponseHostFunc = function (...args: unknown[]): ResponseInstance {
    if (args.length > 0) {
      throw new Error("Response constructor does not take any arguments");
    }
    return createEmptyFirmwareResponseInstance();
  };

  const HttpsAgentHostFunc: HttpsAgentHostFunc = function (
    agentOptions?: HttpsAgentOptions
  ): HttpsAgentInstance {
    return createFirmwareHttpsAgentInstance(agentOptions, arguments.length > 0);
  };

  const AbortControllerHostFunc: AbortControllerHostFunc = function (): AbortControllerInstance {
    return createFirmwareAbortControllerInstance(true);
  };

  const AbortSignalHostFunc: AbortSignalHostFunc = function (): AbortSignalInstance {
    return createFirmwareAbortSignalInstance().signal;
  };

  // Match @roku-sdk/native/src/fetch-polyfill.ts constructor wrappers.
  function Headers(init?: FirmwareHeadersInit): HeadersInstance {
    return init === undefined ? HeadersHostFunc() : HeadersHostFunc(init);
  }

  function Request(url: string, init?: FirmwareRequestInit): RequestInstance {
    return RequestHostFunc(url, init);
  }

  function Response(...args: unknown[]): ResponseInstance {
    return args.every((arg) => arg === undefined)
      ? ResponseHostFunc()
      : ResponseHostFunc(...args);
  }

  function HttpsAgent(agentOptions?: HttpsAgentOptions): HttpsAgentInstance {
    return arguments.length === 0 ? HttpsAgentHostFunc() : HttpsAgentHostFunc(agentOptions);
  }

  function AbortController(): AbortControllerInstance {
    return createFirmwareAbortControllerInstance(false);
  }

  function AbortSignal(): AbortSignalInstance {
    return AbortSignalHostFunc();
  }

  const firmwareFetch: FetchFunction = async (
    input: string | RequestInstance,
    init?: FirmwareRequestInit
  ): Promise<ResponseInstance> => {
    let url: string;
    let method: RequestMethod | undefined;
    let headers: Record<string, string> | undefined;
    let body: unknown;
    let signal: AbortSignalInstance | undefined;

    if (typeof input === "string") {
      url = input;
    } else if (input && typeof input === "object") {
      const internal = requestInternals.get(input);
      if (internal) {
        url = internal.url;
        method = internal.method;
        headers = collectOutgoingHeaders(internal.headers);
        body = internal.body;
        signal = internal.signal;
      } else {
        url = String(input.url);
        method = input.method;
        headers = collectOutgoingHeaders(input.headers);
      }
    } else {
      throw createFirmwareErrorObject("TypeError", "Invalid fetch input");
    }

    if (init) {
      if (init.method !== undefined) {
        method = init.method;
      }
      if (init.headers !== undefined) {
        headers = collectOutgoingHeaders(init.headers);
      }
      if ("body" in init) {
        body = init.body;
      }
      if (init.signal !== undefined) {
        signal = init.signal;
      }
      // `init.agent` is intentionally tolerated and stripped for browser/Node transport.
    }

    if (body !== undefined && typeof body !== "string") {
      throw createFirmwareErrorObject("TypeError", "Request body must be a string");
    }

    const getAbortReason = (): string =>
      signal && typeof signal.reason === "string" && signal.reason.length > 0
        ? signal.reason
        : "AbortError";

    if (signal?.aborted) {
      throw createFirmwareErrorObject("AbortError", getAbortReason());
    }

    if (!baseFetch) {
      throw createFirmwareErrorObject("DataError", "Underlying fetch implementation is unavailable");
    }

    const webAbortController = NativeAbortController ? new NativeAbortController() : undefined;
    let unsubscribeSignal: (() => void) | undefined;
    let rejectOnAbort: ((err: FirmwareFetchError) => void) | undefined;

    const abortPromise = new Promise<never>((_resolve, reject) => {
      rejectOnAbort = reject;
    });
    // Prevent unhandled rejection warnings if fetch finishes before an abort occurs.
    abortPromise.catch(() => {});

    const triggerAbort = () => {
      try {
        webAbortController?.abort();
      } catch {
        // Ignore underlying abort errors.
      }
      rejectOnAbort?.(createFirmwareErrorObject("AbortError", getAbortReason()));
    };

    if (signal) {
      const internalSignal = abortSignalInternals.get(signal);
      if (internalSignal) {
        internalSignal.listeners.add(triggerAbort);
        unsubscribeSignal = () => {
          internalSignal.listeners.delete(triggerAbort);
        };
      } else if (
        typeof (signal as unknown as { addEventListener?: unknown }).addEventListener === "function"
      ) {
        const webSig = signal as unknown as globalThis.AbortSignal;
        webSig.addEventListener("abort", triggerAbort, { once: true });
        unsubscribeSignal = () => {
          webSig.removeEventListener("abort", triggerAbort);
        };
      }
    }

    const transportInit: globalThis.RequestInit = {
      method: method ?? "GET",
      ...(headers ? { headers } : {}),
      ...(body !== undefined ? { body } : {}),
      ...(webAbortController ? { signal: webAbortController.signal } : {}),
    };

    try {
      const rawResponse = await Promise.race([
        baseFetch(url, transportInit).catch((err: unknown) => {
          if (signal?.aborted) {
            throw createFirmwareErrorObject("AbortError", getAbortReason());
          }
          const msg = err instanceof Error ? err.message : String(err);
          throw createFirmwareErrorObject("DataError", msg || "Could not connect to server");
        }),
        abortPromise,
      ]);

      if (signal?.aborted) {
        throw createFirmwareErrorObject("AbortError", getAbortReason());
      }

      return wrapUnderlyingResponse(rawResponse, url, lowercaseResponseHeaders);
    } finally {
      unsubscribeSignal?.();
    }
  };

  return {
    fetch: firmwareFetch,
    Headers: Headers as unknown as FirmwareHeadersConstructor,
    Request: Request as unknown as FirmwareRequestConstructor,
    Response: Response as unknown as FirmwareResponseConstructor,
    HttpsAgent: HttpsAgent as unknown as FirmwareHttpsAgentConstructor,
    AbortController: AbortController as unknown as FirmwareAbortControllerConstructor,
    AbortSignal: AbortSignal as unknown as FirmwareAbortSignalConstructor,
    HeadersHostFunc,
    RequestHostFunc,
    ResponseHostFunc,
    HttpsAgentHostFunc,
    AbortControllerHostFunc,
    AbortSignalHostFunc,
  };
}

const FIRMWARE_FETCH_GLOBAL_KEYS = [
  "fetch",
  "Headers",
  "Request",
  "Response",
  "HttpsAgent",
  "AbortController",
  "AbortSignal",
  "HeadersHostFunc",
  "RequestHostFunc",
  "ResponseHostFunc",
  "HttpsAgentHostFunc",
  "AbortControllerHostFunc",
  "AbortSignalHostFunc",
] as const;

type FirmwareFetchGlobalKey = (typeof FIRMWARE_FETCH_GLOBAL_KEYS)[number];

interface SavedGlobalSnapshot {
  descriptors: Map<FirmwareFetchGlobalKey, PropertyDescriptor | undefined>;
}

let activeSnapshot: SavedGlobalSnapshot | null = null;
let activeInstalledEnv: FirmwareFetchEnvironment | null = null;

function restoreGlobalDescriptor(
  target: Record<string, unknown>,
  key: FirmwareFetchGlobalKey,
  descriptor: PropertyDescriptor | undefined
): void {
  if (descriptor === undefined) {
    delete target[key];
    return;
  }
  try {
    Object.defineProperty(target, key, descriptor);
  } catch {
    target[key] = descriptor.value;
  }
}

export function isFirmwareFetchInstalled(): boolean {
  return activeSnapshot !== null;
}

export function restoreFirmwareFetch(): void {
  if (!activeSnapshot) {
    return;
  }
  const snapshot = activeSnapshot;
  activeSnapshot = null;
  activeInstalledEnv = null;
  const g = globalThis as unknown as Record<string, unknown>;
  for (const key of FIRMWARE_FETCH_GLOBAL_KEYS) {
    restoreGlobalDescriptor(g, key, snapshot.descriptors.get(key));
  }
}

/**
 * Installs opt-in strict Roku OS firmware `fetch` semantics onto `globalThis` (`fetch`, `Headers`,
 * `Request`, `Response`, `HttpsAgent`, `AbortController`, `AbortSignal`, plus `*HostFunc` globals).
 * Returns an idempotent restore function that reverts all modified globals.
 */
export function installFirmwareFetch(options: FirmwareFetchOptions = {}): () => void {
  const g = globalThis as unknown as Record<string, unknown>;

  // Capture the original pre-install globals only once so nested calls restore cleanly.
  if (!activeSnapshot) {
    const descriptors = new Map<FirmwareFetchGlobalKey, PropertyDescriptor | undefined>();
    for (const key of FIRMWARE_FETCH_GLOBAL_KEYS) {
      descriptors.set(key, Object.getOwnPropertyDescriptor(g, key));
    }
    activeSnapshot = { descriptors };
  }

  const originalFetchDescriptor = activeSnapshot.descriptors.get("fetch");
  const originalFetch =
    typeof originalFetchDescriptor?.value === "function"
      ? (originalFetchDescriptor.value as typeof globalThis.fetch).bind(globalThis)
      : undefined;

  const env = createFirmwareFetchEnvironment({
    ...options,
    fetch: options.fetch ?? originalFetch,
  });
  activeInstalledEnv = env;

  for (const key of FIRMWARE_FETCH_GLOBAL_KEYS) {
    const value = env[key];
    try {
      Object.defineProperty(g, key, {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    } catch {
      g[key] = value;
    }
  }

  let restored = false;
  return () => {
    if (restored) {
      return;
    }
    restored = true;
    if (activeInstalledEnv === env) {
      restoreFirmwareFetch();
    }
  };
}
