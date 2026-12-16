import {
  ROKU_OS_16_FORBIDDEN_GLOBALS,
  ROKU_OS_16_GLOBAL_KEYS,
  ROKU_OS_16_NAMESPACE_KEYS,
} from "./profile.js";

export const HERMES_REPORT_PREFIX = "__RSG_HERMES_REPORT__:";

export interface HeadlessHermesHostOptions {
  /**
   * Enforce Roku OS 16.0.4 global boundaries by deleting/masking browser, Node, and ES2023+
   * V8-only globals (`window`, `document`, `URL`, `Intl`, `crypto`, `TextDecoder`, `structuredClone`,
   * `FinalizationRegistry`, `Array.prototype.toSorted`, `Object.groupBy`, `Promise.withResolvers`, etc.).
   * Defaults to `true`.
   */
  strictGlobals?: boolean;
  /** Optional `manifest` key-value entries exposed through `AppInfo.getManifestValue()`. */
  manifest?: Record<string, string>;
  /** Optional `DeviceInfo` overrides (e.g. `{ videoMode: "720p", model: "43S5045" }`). */
  deviceInfo?: Record<string, unknown>;
  /** Optional `AppInfo` overrides. */
  appInfo?: Record<string, unknown>;
  /** Optional initial `LaunchConfig` params. */
  launchParams?: Record<string, string>;
  /** Optional `hasFeature(key)` flags. */
  features?: Record<string, boolean>;
  /** Optional initial Registry sections/keys `{ [section]: { [key]: value } }`. */
  registry?: Record<string, Record<string, string>>;
  /** Optional deterministic mocked fetch responses keyed by exact URL or URL substring. */
  mockFetchResponses?: Record<
    string,
    { status?: number; headers?: Record<string, string>; body?: string }
  >;
  /** Maximum virtual timer ticks drained during `finalizeAndPrintReport()` (default: 500). */
  maxTimerTicks?: number;
}

export interface HeadlessHermesSerializedNode {
  id: number;
  tag: string;
  props: Record<string, unknown>;
  focused: boolean;
  children: HeadlessHermesSerializedNode[];
}

export interface HeadlessHermesBoundaryAudit {
  passed: boolean;
  strictGlobals: boolean;
  maskedGlobals: string[];
  maskedBuiltins: string[];
  unexpectedGlobals: string[];
  missingRokuKeys: string[];
}

export interface HeadlessHermesTestCaseResult {
  name: string;
  passed: boolean;
  error?: string;
  durationMs: number;
}

export interface HeadlessHermesReport {
  ok: boolean;
  hermesInternalPresent: boolean;
  hermesInternalKeys: string[];
  hermesRuntimeProperties: Record<string, unknown> | null;
  boundaryAudit: HeadlessHermesBoundaryAudit;
  renderStats: {
    nodeCount: number;
    commitCount: number;
    declaredComponents: string[];
    beacons: string[];
    tree: HeadlessHermesSerializedNode | null;
  };
  tests: HeadlessHermesTestCaseResult[];
  logs: string[];
  errors: string[];
}

/**
 * Generates a self-contained pure JavaScript prelude that boots a clean-room headless RSG 2.0
 * `TreeManipulationApi` + `globalThis.roku` host inside the native desktop `hermes` CLI binary
 * (Windows/macOS/Linux) while enforcing Roku OS 16.0.4 global boundaries.
 */
export function generateHeadlessHermesHostPrelude(
  options: HeadlessHermesHostOptions = {}
): string {
  const config = {
    strictGlobals: options.strictGlobals !== false,
    manifest: options.manifest ?? {},
    deviceInfo: options.deviceInfo ?? {},
    appInfo: options.appInfo ?? {},
    launchParams: options.launchParams ?? {},
    features: options.features ?? {},
    registry: options.registry ?? {},
    mockFetchResponses: options.mockFetchResponses ?? {},
    maxTimerTicks:
      typeof options.maxTimerTicks === "number" && options.maxTimerTicks > 0
        ? Math.trunc(options.maxTimerTicks)
        : 500,
    forbiddenGlobals: Array.from(ROKU_OS_16_FORBIDDEN_GLOBALS),
    allowedGlobals: Array.from(ROKU_OS_16_GLOBAL_KEYS),
    expectedRokuKeys: Array.from(ROKU_OS_16_NAMESPACE_KEYS),
    reportPrefix: HERMES_REPORT_PREFIX,
  };

  return `
(function (__rsgConfig) {
  "use strict";
  var g = typeof globalThis !== "undefined" ? globalThis : this;
  var rawPrint = typeof g.print === "function" ? g.print : function () {};

  // 1. Strict Roku OS 16.0.4 global boundary enforcement
  var maskedGlobals = [];
  var maskedBuiltins = [];

  function maskGlobal(name) {
    if (typeof g[name] === "undefined" && !(name in g)) {
      return;
    }
    var masked = false;
    try {
      if (delete g[name]) {
        masked = typeof g[name] === "undefined";
      }
    } catch (_) {}
    if (!masked) {
      try {
        Object.defineProperty(g, name, {
          value: undefined,
          writable: true,
          enumerable: false,
          configurable: true
        });
        masked = typeof g[name] === "undefined";
      } catch (_) {}
    }
    if (!masked) {
      try {
        g[name] = undefined;
        masked = typeof g[name] === "undefined";
      } catch (_) {}
    }
    if (masked) {
      maskedGlobals.push(name);
    }
  }

  function maskMember(target, prop, label) {
    if (!target || typeof target[prop] === "undefined") {
      return;
    }
    try {
      delete target[prop];
    } catch (_) {}
    if (typeof target[prop] !== "undefined") {
      try {
        Object.defineProperty(target, prop, {
          value: undefined,
          writable: true,
          enumerable: false,
          configurable: true
        });
      } catch (_) {}
    }
    if (typeof target[prop] === "undefined") {
      maskedBuiltins.push(label);
    }
  }

  // Desktop Hermes 0.12.0 (without -Xmicrotask-queue) relies on its built-in global
  // setImmediate inside InternalBytecode.js to schedule Promise reactions. Preserving
  // setImmediate/clearImmediate only when Hermes itself does not use the engine microtask
  // queue prevents the first Promise from throwing ReferenceError on setImmediate.
  var preserveHermesSetImmediate = false;
  if (
    typeof g.HermesInternal === "object" &&
    g.HermesInternal !== null &&
    typeof g.setImmediate === "function"
  ) {
    var hermesUsesEngineQueue = false;
    try {
      if (typeof g.HermesInternal.useEngineQueue === "function") {
        hermesUsesEngineQueue = !!g.HermesInternal.useEngineQueue();
      }
    } catch (_) {}
    if (!hermesUsesEngineQueue) {
      preserveHermesSetImmediate = true;
    }
  }
  if (
    typeof g.HermesInternal === "object" &&
    g.HermesInternal !== null &&
    typeof g.HermesInternal.getCallStack !== "function"
  ) {
    try {
      g.HermesInternal.getCallStack = function () {
        return String((new Error()).stack || "");
      };
    } catch (_) {}
  }

  if (__rsgConfig.strictGlobals) {
    for (var fi = 0; fi < __rsgConfig.forbiddenGlobals.length; fi++) {
      var fgName = __rsgConfig.forbiddenGlobals[fi];
      if (
        preserveHermesSetImmediate &&
        (fgName === "setImmediate" || fgName === "clearImmediate")
      ) {
        continue;
      }
      maskGlobal(fgName);
    }
    maskMember(Array.prototype, "toSorted", "Array.prototype.toSorted");
    maskMember(Object, "groupBy", "Object.groupBy");
    maskMember(g.Promise, "withResolvers", "Promise.withResolvers");
    maskMember(Error, "prepareStackTrace", "Error.prepareStackTrace");
  }

  // 2. Deterministic timer queue + microtask helper for headless CLI execution
  var virtualNow = Date.now();
  var perfOrigin = virtualNow;
  var nextTimerId = 1;
  var timers = [];
  var logs = [];
  var errors = [];
  var tests = [];
  var pendingPromises = [];
  var beacons = [];
  var declaredComponents = [];
  var declaredComponentRecords = [];
  var registeredSetupApi = null;

  function scheduleTimer(fn, delay, repeat, args) {
    var id = nextTimerId++;
    var ms = typeof delay === "number" && isFinite(delay) && delay > 0 ? Math.floor(delay) : 0;
    timers.push({
      id: id,
      fn: fn,
      due: virtualNow + ms,
      interval: repeat ? Math.max(1, ms) : 0,
      repeat: !!repeat,
      args: args || [],
      cancelled: false
    });
    return id;
  }

  function cancelTimer(id) {
    for (var i = 0; i < timers.length; i++) {
      if (timers[i].id === id) {
        timers[i].cancelled = true;
        break;
      }
    }
  }

  g.setTimeout = function (fn, delay) {
    var args = Array.prototype.slice.call(arguments, 2);
    return scheduleTimer(fn, delay, false, args);
  };
  g.clearTimeout = cancelTimer;
  g.setInterval = function (fn, delay) {
    var args = Array.prototype.slice.call(arguments, 2);
    return scheduleTimer(fn, delay, true, args);
  };
  g.clearInterval = cancelTimer;

  if (typeof g.queueMicrotask !== "function") {
    g.queueMicrotask = function (cb) {
      g.Promise.resolve().then(cb);
    };
  }

  function flushTimers(maxTicks) {
    var limit = typeof maxTicks === "number" && maxTicks > 0 ? maxTicks : __rsgConfig.maxTimerTicks;
    var ran = 0;
    while (ran < limit) {
      var nextIdx = -1;
      for (var i = 0; i < timers.length; i++) {
        var t = timers[i];
        if (t.cancelled) continue;
        if (nextIdx === -1 || t.due < timers[nextIdx].due) {
          nextIdx = i;
        }
      }
      if (nextIdx === -1) break;
      var entry = timers[nextIdx];
      if (entry.repeat) {
        // Do not loop infinite intervals forever during headless smoke finalization.
        entry.cancelled = true;
      } else {
        timers.splice(nextIdx, 1);
      }
      if (entry.due > virtualNow) {
        virtualNow = entry.due;
      }
      ran++;
      try {
        if (typeof entry.fn === "function") {
          entry.fn.apply(undefined, entry.args);
        }
      } catch (err) {
        errors.push(err && err.stack ? String(err.stack) : String(err));
      }
    }
    return ran;
  }

  // 3. Firmware-shaped console, performance, atob/btoa, TextEncoder, Process
  function formatArgs(args) {
    var parts = [];
    for (var i = 0; i < args.length; i++) {
      var v = args[i];
      if (typeof v === "string") {
        parts.push(v);
      } else if (v === null || v === undefined || typeof v === "number" || typeof v === "boolean") {
        parts.push(String(v));
      } else {
        try {
          parts.push(JSON.stringify(v));
        } catch (_) {
          parts.push(String(v));
        }
      }
    }
    return parts.join(" ");
  }

  function emitConsole(level, args) {
    var line = "[" + level + "] " + formatArgs(args);
    logs.push(line);
  }

  g.console = {
    log: function () { emitConsole("LOG", arguments); },
    info: function () { emitConsole("INFO", arguments); },
    warn: function () { emitConsole("WARN", arguments); },
    error: function () { emitConsole("ERROR", arguments); },
    debug: function () { emitConsole("DEBUG", arguments); },
    trace: function () { emitConsole("TRACE", arguments); },
    assert: function (cond) {
      if (!cond) {
        var rest = Array.prototype.slice.call(arguments, 1);
        emitConsole("ASSERT", rest.length ? rest : ["Assertion failed"]);
      }
    }
  };

  if (typeof g.performance === "undefined") {
    g.performance = {
      now: function () {
        return Math.max(0, Date.now() - perfOrigin);
      }
    };
  }

  // Base64 helpers (present on Roku OS 16.0.4)
  var B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  if (typeof g.btoa !== "function") {
    g.btoa = function (input) {
      var str = String(input);
      var out = "";
      for (var i = 0; i < str.length; i += 3) {
        var a = str.charCodeAt(i);
        var b = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
        var c = i + 2 < str.length ? str.charCodeAt(i + 2) : 0;
        var trip = (a << 16) | (b << 8) | c;
        out += B64_CHARS[(trip >> 18) & 63];
        out += B64_CHARS[(trip >> 12) & 63];
        out += i + 1 < str.length ? B64_CHARS[(trip >> 6) & 63] : "=";
        out += i + 2 < str.length ? B64_CHARS[trip & 63] : "=";
      }
      return out;
    };
  }
  if (typeof g.atob !== "function") {
    g.atob = function (input) {
      var str = String(input).replace(/=+$/, "");
      var out = "";
      var buf = 0;
      var bits = 0;
      for (var i = 0; i < str.length; i++) {
        var idx = B64_CHARS.indexOf(str.charAt(i));
        if (idx === -1) continue;
        buf = (buf << 6) | idx;
        bits += 6;
        if (bits >= 8) {
          bits -= 8;
          out += String.fromCharCode((buf >> bits) & 0xff);
        }
      }
      return out;
    };
  }

  // TextEncoder IS present on Roku OS 16.0.4 (TextDecoder is intentionally absent).
  if (typeof g.TextEncoder !== "function") {
    g.TextEncoder = function TextEncoder() {};
    g.TextEncoder.prototype.encode = function (str) {
      var s = String(str === undefined ? "" : str);
      var bytes = [];
      for (var i = 0; i < s.length; i++) {
        var code = s.charCodeAt(i);
        if (code < 0x80) {
          bytes.push(code);
        } else if (code < 0x800) {
          bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        } else {
          bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
      }
      return new Uint8Array(bytes);
    };
  }

  var uncaughtCb = null;
  var unhandledRejCb = null;
  g.Process = {
    setUncaughtExceptionCaptureCallback: function (cb) { uncaughtCb = cb; },
    setUnhandledRejectionCallback: function (cb) { unhandledRejCb = cb; }
  };

  // 4. Firmware Fetch Host Functions (Roku OS 16.0.4 semantics)
  function makeHeaders(init, hasArg) {
    if (hasArg && (typeof init !== "object" || init === null)) {
      throw new Error("Headers constructor argument must be an object");
    }
    var map = Object.create(null);
    if (init) {
      var ks = Object.keys(init);
      for (var i = 0; i < ks.length; i++) {
        map[ks[i]] = String(init[ks[i]]);
      }
    }
    return {
      append: function (name, value) {
        var k = String(name);
        if (!(k in map)) map[k] = String(value);
      },
      set: function (name, value) { map[String(name)] = String(value); },
      delete: function (name) { delete map[String(name)]; },
      get: function (name) {
        var k = String(name);
        return k in map ? map[k] : undefined;
      },
      has: function (name) { return String(name) in map; },
      keys: function () { return Object.keys(map).sort(); },
      values: function () {
        var sorted = Object.keys(map).sort();
        var out = [];
        for (var j = 0; j < sorted.length; j++) out.push(map[sorted[j]]);
        return out;
      }
    };
  }

  g.HeadersHostFunc = function (init) {
    return makeHeaders(init, arguments.length > 0);
  };
  g.HttpsAgentHostFunc = function (opts) {
    if (arguments.length === 0) {
      throw new Error("HttpsAgent constructor requires one argument");
    }
    return { certificates_file: opts && opts.certificatesFile ? String(opts.certificatesFile) : "" };
  };
  g.AbortSignalHostFunc = function () {
    return { aborted: false, reason: "" };
  };
  g.AbortControllerHostFunc = function () {
    var aborted = false;
    var reason = "";
    var signal = {
      get aborted() { return aborted; },
      get reason() { return reason; }
    };
    return {
      get signal() { return signal; },
      abort: function (r) {
        if (arguments.length > 0 && typeof r !== "string") {
          throw new Error("Value is " + typeof r + ", expected a String");
        }
        if (!aborted) {
          aborted = true;
          reason = arguments.length > 0 ? r : "AbortError";
        }
      }
    };
  };
  g.BodyHostFunc = function () { return { used: false }; };
  g.RequestHostFunc = function (url, init) {
    if (init && init.body !== undefined && typeof init.body !== "string") {
      throw new Error("Request body must be a string");
    }
    var hdrs = makeHeaders(init && init.headers, !!(init && init.headers !== undefined));
    return {
      url: String(url),
      method: (init && init.method) || "GET",
      headers: hdrs,
      body: { used: false }
    };
  };
  g.ResponseHostFunc = function () {
    if (arguments.length > 0) {
      throw new Error("Response constructor does not take any arguments");
    }
    var rejectEmpty = function () {
      return Promise.reject(new Error("Response body format callback is not set"));
    };
    return {
      url: "",
      status: -1,
      ok: false,
      error: "",
      headers: makeHeaders(undefined, false),
      text: rejectEmpty,
      json: rejectEmpty,
      arrayBuffer: rejectEmpty,
      blob: rejectEmpty
    };
  };

  g.fetch = function (input, init) {
    var url = typeof input === "string" ? input : (input && input.url ? String(input.url) : "");
    if (init && init.body !== undefined && typeof init.body !== "string") {
      return Promise.reject({
        name: "TypeError",
        message: "Request body must be a string",
        toString: function () { return "TypeError: Request body must be a string"; }
      });
    }
    if (init && init.signal && init.signal.aborted) {
      var reason = init.signal.reason || "AbortError";
      return Promise.reject({
        name: "AbortError",
        message: reason,
        toString: function () { return "AbortError: " + reason; }
      });
    }
    var mocks = __rsgConfig.mockFetchResponses || {};
    var matched = mocks[url];
    if (!matched && String(url).toLowerCase() === "pkg:/manifest") {
      var mEntries = __rsgConfig.manifest || {};
      var mLines = Object.keys(mEntries).map(function (k) { return k + "=" + String(mEntries[k]); });
      matched = {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8" },
        body: mLines.join("\\n")
      };
    }
    if (!matched) {
      var mKeys = Object.keys(mocks);
      for (var i = 0; i < mKeys.length; i++) {
        if (url.indexOf(mKeys[i]) !== -1) {
          matched = mocks[mKeys[i]];
          break;
        }
      }
    }
    if (!matched && String(url).toLowerCase() === "pkg:/manifest") {
      var mEntries = __rsgConfig.manifest || {};
      var mLines = Object.keys(mEntries).map(function (k) { return k + "=" + String(mEntries[k]); });
      matched = {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8" },
        body: mLines.join("\\n")
      };
    }
    if (!matched) {
      return Promise.reject({
        name: "DataError",
        message: "No mock fetch response configured in headless Hermes host for " + url,
        toString: function () { return "DataError: No mock fetch response configured for " + url; }
      });
    }
    var bodyStr = typeof matched.body === "string" ? matched.body : "";
    var status = typeof matched.status === "number" ? matched.status : 200;
    var hdrs = makeHeaders(matched.headers || {}, true);
    var used = false;
    function claim() {
      if (used) return Promise.reject(new Error("Response body format already set"));
      used = true;
      return null;
    }
    return Promise.resolve({
      url: url,
      status: status,
      ok: status >= 200 && status < 300,
      error: "",
      headers: hdrs,
      text: function () {
        var e = claim();
        return e || Promise.resolve(bodyStr);
      },
      json: function () {
        var e = claim();
        if (e) return e;
        try {
          return Promise.resolve(JSON.parse(bodyStr));
        } catch (parseErr) {
          return Promise.reject(parseErr);
        }
      },
      arrayBuffer: function () {
        var e = claim();
        if (e) return e;
        var u8 = new g.TextEncoder().encode(bodyStr);
        return Promise.resolve(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
      },
      blob: function () {
        var e = claim();
        if (e) return e;
        var u8 = new g.TextEncoder().encode(bodyStr);
        return Promise.resolve(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
      }
    });
  };

  // 5. Minimal Headless TreeManipulationApi + Transaction + StructuredData + InternStringApi
  // Exact @roku-sdk/interfaces contracts so real @roku-sdk/solid + @roku-sdk/ts-core apps mount directly.
  var internStrToRef = Object.create(null);
  var internRefToStr = new WeakMap();

  function resolveInternedString(strOrRef) {
    if (typeof strOrRef === "string") return strOrRef;
    if (strOrRef && typeof strOrRef === "object") {
      var found = internRefToStr.get(strOrRef);
      if (typeof found === "string") return found;
    }
    return String(strOrRef);
  }

  var InternStringApi = {
    internString: function (str) {
      var key = String(str);
      if (key in internStrToRef) return internStrToRef[key];
      var ref = { __intern: key };
      internStrToRef[key] = ref;
      internRefToStr.set(ref, key);
      return ref;
    },
    getStringByInternedRef: function (ref) {
      return ref && typeof ref === "object" ? internRefToStr.get(ref) : undefined;
    }
  };

  var sdObjects = new WeakMap();
  var sdArrays = new WeakMap();

  function getSdObject(ref) {
    return ref && typeof ref === "object" ? sdObjects.get(ref) : undefined;
  }
  function getSdArray(ref) {
    return ref && typeof ref === "object" ? sdArrays.get(ref) : undefined;
  }

  var StructuredDataApi = {
    createObject: function () {
      var ref = {};
      sdObjects.set(ref, Object.create(null));
      return ref;
    },
    insertBool: function (objRef, propName, value) {
      var obj = getSdObject(objRef);
      if (obj) obj[resolveInternedString(propName)] = Boolean(value);
    },
    insertNull: function (objRef, propName) {
      var obj = getSdObject(objRef);
      if (obj) obj[resolveInternedString(propName)] = null;
    },
    insertInt: function (objRef, propName, value) {
      var obj = getSdObject(objRef);
      if (obj) obj[resolveInternedString(propName)] = value;
    },
    insertFloat: function (objRef, propName, value) {
      var obj = getSdObject(objRef);
      if (obj) obj[resolveInternedString(propName)] = value;
    },
    insertString: function (objRef, propName, value) {
      var obj = getSdObject(objRef);
      if (obj) obj[resolveInternedString(propName)] = String(value);
    },
    insertObject: function (objRef, propName, valueRef) {
      var obj = getSdObject(objRef);
      if (obj) obj[resolveInternedString(propName)] = getSdObject(valueRef) || valueRef;
    },
    insertArray: function (objRef, propName, valueRef) {
      var obj = getSdObject(objRef);
      if (obj) obj[resolveInternedString(propName)] = getSdArray(valueRef) || valueRef;
    },
    insertNodeRef: function (objRef, propName, nodeRef) {
      var obj = getSdObject(objRef);
      if (obj) obj[resolveInternedString(propName)] = nodeRef;
    },
    createArray: function () {
      var ref = {};
      sdArrays.set(ref, []);
      return ref;
    },
    appendBool: function (arrRef, value) {
      var arr = getSdArray(arrRef);
      if (arr) arr.push(Boolean(value));
    },
    appendNull: function (arrRef) {
      var arr = getSdArray(arrRef);
      if (arr) arr.push(null);
    },
    appendInt: function (arrRef, value) {
      var arr = getSdArray(arrRef);
      if (arr) arr.push(value);
    },
    appendFloat: function (arrRef, value) {
      var arr = getSdArray(arrRef);
      if (arr) arr.push(value);
    },
    appendString: function (arrRef, value) {
      var arr = getSdArray(arrRef);
      if (arr) arr.push(resolveInternedString(value));
    },
    appendObject: function (arrRef, valueRef) {
      var arr = getSdArray(arrRef);
      if (arr) arr.push(getSdObject(valueRef) || valueRef);
    },
    appendArray: function (arrRef, valueRef) {
      var arr = getSdArray(arrRef);
      if (arr) arr.push(getSdArray(valueRef) || valueRef);
    },
    appendNodeRef: function (arrRef, nodeRef) {
      var arr = getSdArray(arrRef);
      if (arr) arr.push(nodeRef);
    },
    getArray: getSdArray,
    getObject: getSdObject
  };

  var nextNodeId = 1;
  var nodeByRef = new WeakMap();
  var focusedNode = null;

  function makeNode(tag) {
    var id = nextNodeId++;
    var ref = { __rsgNodeId: id, __rsgTag: String(tag || "group") };
    var node = {
      __id: id,
      ref: ref,
      tag: String(tag || "group"),
      props: Object.create(null),
      children: [],
      parent: null,
      focused: false,
      observedFields: Object.create(null)
    };
    nodeByRef.set(ref, node);
    return node;
  }

  var rootAnchorNode = makeNode("anchor");
  // Attach domNodeSymbol-compatible anchor wrapper for @roku-sdk/solid makeSolidRenderer
  var rootAnchorRef = rootAnchorNode.ref;

  function resolveNode(ref) {
    if (!ref) return null;
    if (ref === rootAnchorNode) return rootAnchorNode;
    var found = nodeByRef.get(ref);
    if (found) return found;
    if (ref && typeof ref === "object" && ref.__rsgNodeRef) {
      return nodeByRef.get(ref.__rsgNodeRef) || null;
    }
    return null;
  }

  var txCommitCount = 0;
  var txActive = false;
  var txErrorCallback = null;
  var txPendingPromise = Promise.resolve();
  var txResolvePending = null;

  var Transaction = {
    start: function () {
      txActive = true;
      txPendingPromise = new Promise(function (resolve) {
        txResolvePending = resolve;
      });
    },
    end: function () {
      txActive = false;
      txCommitCount++;
      if (txResolvePending) {
        var r = txResolvePending;
        txResolvePending = null;
        r();
      }
    },
    awaitTransaction: function () {
      return txPendingPromise;
    },
    setErrorCallback: function (cb) { txErrorCallback = cb; }
  };

  function runTransactionCommit() {
    if (txActive) {
      Transaction.end();
    } else {
      txCommitCount++;
    }
  }

  function setPropOnNode(nodeRef, propName, value) {
    var node = resolveNode(nodeRef);
    if (!node) return;
    node.props[resolveInternedString(propName)] = value;
  }

  var TreeManipulationApi = {
    createNode: function (_anchorRef, nodeName) {
      var node = makeNode(resolveInternedString(nodeName));
      return node.ref;
    },
    appendNode: function (_anchorRef, parentRef, childRef) {
      var parent = resolveNode(parentRef);
      var child = resolveNode(childRef);
      if (!parent || !child) return;
      if (child.parent) {
        var prevIdx = child.parent.children.indexOf(child);
        if (prevIdx !== -1) child.parent.children.splice(prevIdx, 1);
      }
      child.parent = parent;
      parent.children.push(child);
    },
    insertNodeBefore: function (_anchorRef, parentRef, newChildRef, existingChildRef) {
      var parent = resolveNode(parentRef);
      var child = resolveNode(newChildRef);
      if (!parent || !child) return;
      if (child.parent) {
        var prevIdx = child.parent.children.indexOf(child);
        if (prevIdx !== -1) child.parent.children.splice(prevIdx, 1);
      }
      child.parent = parent;
      var anchor = resolveNode(existingChildRef);
      var idx = anchor ? parent.children.indexOf(anchor) : -1;
      if (idx === -1) parent.children.push(child);
      else parent.children.splice(idx, 0, child);
    },
    removeNode: function (_anchorRef, parentRef, childRef) {
      var parent = resolveNode(parentRef);
      var child = resolveNode(childRef);
      if (!parent || !child) return;
      var idx = parent.children.indexOf(child);
      if (idx !== -1) parent.children.splice(idx, 1);
      if (child.parent === parent) child.parent = null;
    },
    setNodePropNull: function (_anchorRef, nodeRef, propName) {
      setPropOnNode(nodeRef, propName, null);
    },
    setNodePropBool: function (_anchorRef, nodeRef, propName, propValue) {
      setPropOnNode(nodeRef, propName, Boolean(propValue));
    },
    setNodePropInt: function (_anchorRef, nodeRef, propName, propValue) {
      setPropOnNode(nodeRef, propName, propValue);
    },
    setNodePropFloat: function (_anchorRef, nodeRef, propName, propValue) {
      setPropOnNode(nodeRef, propName, propValue);
    },
    setNodePropString: function (_anchorRef, nodeRef, propName, propValue) {
      setPropOnNode(nodeRef, propName, String(propValue));
    },
    setNodePropObject: function (_anchorRef, nodeRef, propName, propValue) {
      setPropOnNode(nodeRef, propName, getSdObject(propValue) || propValue);
    },
    setNodePropArray: function (_anchorRef, nodeRef, propName, propValue) {
      setPropOnNode(nodeRef, propName, getSdArray(propValue) || propValue);
    },
    setNodePropNodeRef: function (_anchorRef, nodeRef, propName, propValue) {
      var targetNode = resolveNode(propValue);
      setPropOnNode(nodeRef, propName, targetNode ? { __nodeId: targetNode.__id, __tag: targetNode.tag } : propValue);
    },
    removeNodeProp: function (_anchorRef, nodeRef, propName) {
      var node = resolveNode(nodeRef);
      if (!node) return;
      delete node.props[resolveInternedString(propName)];
    },
    updateNodeProps: function (_anchorRef, nodeRef, propsRef) {
      var node = resolveNode(nodeRef);
      if (!node) return;
      var propsObj = getSdObject(propsRef) || propsRef;
      if (!propsObj || typeof propsObj !== "object") return;
      var ks = Object.keys(propsObj);
      for (var i = 0; i < ks.length; i++) {
        node.props[ks[i]] = propsObj[ks[i]];
      }
    },
    removeNodeProps: function (_anchorRef, nodeRef, propsRef) {
      var node = resolveNode(nodeRef);
      if (!node) return;
      var propsObj = getSdObject(propsRef) || propsRef;
      if (!propsObj || typeof propsObj !== "object") return;
      var ks = Object.keys(propsObj);
      for (var i = 0; i < ks.length; i++) {
        delete node.props[ks[i]];
      }
    },
    setFocus: function (_anchorRef, nodeRef, focus) {
      var node = resolveNode(nodeRef);
      if (!node) return;
      if (focus) {
        if (focusedNode) focusedNode.focused = false;
        node.focused = true;
        focusedNode = node;
      } else {
        node.focused = false;
        if (focusedNode === node) focusedNode = null;
      }
    },
    registerFieldChangeHandler: function (_anchorRef, nodeRef, propName) {
      var node = resolveNode(nodeRef);
      if (node) node.observedFields[resolveInternedString(propName)] = true;
    },
    unregisterFieldHandler: function (_anchorRef, nodeRef, propName) {
      var node = resolveNode(nodeRef);
      if (node) delete node.observedFields[resolveInternedString(propName)];
    }
  };

  // 6. Clean-room Runtime Singletons (in-memory, zero DOM)
  var regData = Object.create(null);
  var initialSections = Object.keys(__rsgConfig.registry || {});
  for (var rs = 0; rs < initialSections.length; rs++) {
    var secName = initialSections[rs];
    regData[secName] = Object.assign(Object.create(null), __rsgConfig.registry[secName]);
  }
  function getRegSection(name) {
    if (!regData[name]) regData[name] = Object.create(null);
    return {
      name: name,
      read: function (k) { return k in regData[name] ? regData[name][k] : null; },
      readMulti: function (keys) {
        var o = {};
        for (var i = 0; i < keys.length; i++) o[keys[i]] = keys[i] in regData[name] ? regData[name][keys[i]] : null;
        return o;
      },
      write: function (k, v) { regData[name][k] = String(v); return true; },
      writeMulti: function (d) {
        var ks = Object.keys(d);
        for (var i = 0; i < ks.length; i++) regData[name][ks[i]] = String(d[ks[i]]);
        return true;
      },
      delete: function (k) {
        var existed = k in regData[name];
        delete regData[name][k];
        return existed;
      },
      exists: function (k) { return k in regData[name]; },
      getKeyList: function () { return Object.keys(regData[name]); }
    };
  }

  var manifestEntries = __rsgConfig.manifest || {};
  var appInfo = Object.assign({
    apiVersion: 0,
    id: "dev",
    devId: "rsg-web-hermes",
    version: "0.1.0",
    title: manifestEntries.title || "RSG Web Hermes Runner",
    subtitle: "",
    isDev: true,
    getManifestValue: function (k) {
      return Object.prototype.hasOwnProperty.call(manifestEntries, k) ? manifestEntries[k] : null;
    }
  }, __rsgConfig.appInfo || {});

  var deviceInfo = Object.assign({
    apiVersion: 0,
    model: "RSG-WEB-HERMES",
    modelDisplayName: "RSG Web Headless Hermes (1080p)",
    modelType: "TV",
    modelDetails: { vendorName: "rsg-web" },
    channelClientId: "00000000-0000-4000-8000-000000000001",
    userCountryCode: "US",
    currentLocale: "en_US",
    rida: "00000000-0000-4000-8000-000000000000",
    isRidaDisabled: true,
    osVersion: { major: "16", minor: "0", revision: "4", build: "853" },
    timezone: "UTC",
    isAutoSignOutMode: false,
    videoMode: "1080p",
    displaySize: { w: 1920, h: 1080, width: 1920, height: 1080 },
    uiResolution: { name: 2, width: 1920, height: 1080 },
    graphicsPlatform: "opengl",
    getRandomUUID: function () { return "00000000-0000-4000-8000-000000000000"; },
    setUIResolutionChangeHandler: function (h) { if (h) h({ name: 2, width: 1920, height: 1080 }); },
    setScreensaverExitedHandler: function () {},
    setLinkStatusHandler: function () {},
    setLowGeneralMemoryHandler: function (h) { if (h) h(1); },
    setInternetStatusHandler: function () {}
  }, __rsgConfig.deviceInfo || {});

  var loggerSources = [];
  var singletons = {
    LoggerAPI: {
      apiVersion: 1,
      getLoggerRef: function (src) {
        var ref = { __src: String(src || "rsg") };
        loggerSources.push(ref);
        return ref;
      },
      logDevConsole: function (ref, level, msg, suffix) {
        var base = (ref && ref.__src) || "rsg";
        var tag = suffix ? base + "." + suffix : base;
        logs.push("[" + tag + "] " + String(msg));
      },
      setCurrentLogLevelUpdateHandler: function () {},
      setLogSourceFilterUpdateHandler: function () {}
    },
    Registry: {
      apiVersion: 1,
      create: getRegSection,
      get: getRegSection,
      getSectionList: function () {
        var ks = Object.keys(regData);
        var list = [];
        for (var i = 0; i < ks.length; i++) list.push(getRegSection(ks[i]));
        return list;
      },
      delete: function (name) {
        var existed = name in regData;
        delete regData[name];
        return existed;
      },
      flush: function () { return Promise.resolve(true); },
      getSpaceAvailable: function () { return Promise.resolve(16384); }
    },
    DeviceInfo: deviceInfo,
    AppInfo: appInfo,
    Input: {
      apiVersion: 1,
      setInputHandler: function () {},
      setVoiceInputHandler: function () {},
      setVoiceInputStatus: function () { return true; }
    },
    LaunchConfig: {
      apiVersion: 1,
      setLaunchParamsUpdateHandler: function (h) {
        if (h && Object.keys(__rsgConfig.launchParams || {}).length > 0) {
          h(Object.assign({}, __rsgConfig.launchParams));
        }
      }
    },
    SignalBeacon: {
      signal: function (name) {
        beacons.push(String(name));
      }
    },
    FontMeasureApi: {
      apiVersion: 0,
      getOneLineWidth: function (text, fontSize) {
        var s = String(text || "");
        var size = typeof fontSize === "number" && fontSize > 0 ? fontSize : 28;
        return Math.ceil(s.length * size * 0.55);
      },
      getOneLineHeight: function (fontSize) {
        var size = typeof fontSize === "number" && fontSize > 0 ? fontSize : 28;
        return Math.ceil(size * 1.2);
      },
      whenReady: function () { return Promise.resolve(true); }
    },
    LifecycleAPI: {
      apiVersion: 0,
      setSuspendHandler: function () {},
      setResumeHandler: function () {},
      completeSuspend: function () { throw new Error("completeSuspend called when not waiting for suspend acknowledgment"); },
      completeResume: function () { throw new Error("completeResume called when not waiting for resume acknowledgment"); }
    },
    AppMemoryMonitor: {
      apiVersion: 0,
      getMemoryLimitPercent: function () { return 7; },
      getChannelAvailableMemory: function () { return 258079; },
      getChannelMemoryLimit: function () {
        return { maxForegroundMemory: 277504, maxBackgroundMemory: 220160, maxRokuManagedHeapMemory: 212992 };
      },
      getTSHeapInfo: function () { return { hermes_heapSize: "4194304" }; },
      setMemoryWarningHandler: function () {},
      enableMemoryWarningEvent: function () {}
    },
    AudioGuide: {
      apiVersion: 0,
      say: function () {},
      flush: function () {},
      silence: function () {},
      speakDuration: function () {},
      speakPrice: function () {},
      speakTimeRange: function () {}
    },
    TextToSpeech: {
      apiVersion: 0,
      isEnabled: function () { return false; },
      getAvailableLanguages: function () { return ["en-US"]; },
      getLanguage: function () { return "en-US"; },
      getMode: function () { return 0; },
      say: function () { return 1; },
      silence: function () {},
      setEnabledChangeHandler: function () {}
    },
    FileSystem: {
      apiVersion: 0,
      exists: function () { return false; },
      stat: function () { return null; },
      getDirectoryListing: function () { return []; },
      getVolumeList: function () { return ["pkg:", "tmp:", "cachefs:"]; },
      getVolumeInfo: function () { return { blocks: 1024, blocksize: 4096, freeblocks: 512, usedblocks: 512 }; },
      setStorageDeviceChangeHandler: function () {}
    },
    ComponentLibraryFactory: {
      apiVersion: 0,
      createLibrary: function (name) {
        if (!name || !String(name).trim()) throw new Error("Library name cannot be empty");
        throw new Error("Library '" + name + "' not found in DCL channels");
      }
    },
    CEC: { apiVersion: 0, setCECStatusHandler: function () {} },
    HdmiStatus: {
      apiVersion: 0,
      isConnected: function () { return true; },
      getHdcpVersion: function () { return "2.2"; },
      isHdcpActive: function () { return true; },
      getTVPowerStatus: function () { return "on"; },
      setStatusHandler: function () {},
      setAllmStatusHandler: function () {}
    },
    AppManager: { apiVersion: 1, getUptime: function () { return 0; }, getAppInfo: function () { return appInfo; } },
    ChannelStore: { apiVersion: 1, getCatalog: function () { return Promise.resolve([]); } }
  };

  function getRuntimeSingletonSync(key) {
    if (key in singletons) return singletons[key];
    throw new Error('[rsg-web:hermes] Runtime singleton "' + key + '" is not implemented.');
  }

  var features = __rsgConfig.features || {};
  g.roku = {
    AnchorManipulationEventApi: {
      setCreateAnchorHandler: function () {},
      setDestroyAnchorHandler: function () {},
      onAnchorNodeBoolPropChange: function () {},
      onAnchorNodeIntPropChange: function () {},
      onAnchorNodeFloatPropChange: function () {},
      onAnchorNodeStringPropChange: function () {},
      onAnchorNodeNullPropChange: function () {},
      onAnchorNodeArrayPropChange: function () {},
      onAnchorNodeObjectPropChange: function () {}
    },
    AudioGuideHostFunc: function () { return singletons.AudioGuide; },
    CecState: { Active: 0, Inactive: 1, Unknown: 2 },
    ComponentDeclarationApi: {
      declareComponent: function (nameRef, extendsRef, libraryNameRef) {
        var resolvedName = resolveInternedString(nameRef);
        var resolvedExtends = extendsRef !== undefined ? resolveInternedString(extendsRef) : "Group";
        var resolvedLib = libraryNameRef !== undefined ? resolveInternedString(libraryNameRef) : undefined;
        declaredComponents.push(resolvedName);
        declaredComponentRecords.push({
          nameRef: nameRef,
          name: resolvedName,
          extendsName: resolvedExtends,
          libraryName: resolvedLib
        });
      },
      addStringField: function () {},
      addIntField: function () {},
      addFloatField: function () {},
      addBooleanField: function () {},
      addArrayField: function () {},
      addObjectField: function () {},
      commit: function () { runTransactionCommit(); }
    },
    DSAHostFunc: function () { return {}; },
    DeviceCryptoHostFunc: function () { return {}; },
    EVPDigestHostFunc: function () { return {}; },
    HMACHostFunc: function () { return {}; },
    InternStringApi: InternStringApi,
    LogLevel: { TRACE: 0, DEBUG: 1, INFO: 2, WARN: 3, ERROR: 4, FATAL: 5 },
    MemoryLevel: { LOW: 0, NORMAL: 1, CRITICAL: 2 },
    RSAHostFunc: function () { return {}; },
    Setup: {
      initApiObject: function (apiObj) {
        registeredSetupApi = apiObj || null;
      }
    },
    StructuredDataApi: StructuredDataApi,
    TextToSpeechHostFunc: function () { return singletons.TextToSpeech; },
    TmErrorReason: { UNKNOWN: 0 },
    TmErrorResult: { OK: 0 },
    Transaction: Transaction,
    TreeManipulationApi: TreeManipulationApi,
    UIResolutionName: { SD: 0, HD: 1, FHD: 2 },
    VoiceDictationHostFunc: function () { return {}; },
    crypto: {
      getRandomBytes: function (len) {
        var n = Math.max(0, Math.floor(Number(len) || 0));
        var buf = new Uint8Array(n);
        for (var i = 0; i < n; i++) buf[i] = (i * 31 + 17) & 0xff;
        return buf.buffer;
      }
    },
    getRuntimeSingleton: function (key) {
      try {
        return Promise.resolve(getRuntimeSingletonSync(key));
      } catch (err) {
        return Promise.reject(err);
      }
    },
    getRuntimeSingletonSync: getRuntimeSingletonSync,
    hasFeature: function (key) { return !!features[key]; },
    perfetto: {
      flowEvent: function () {},
      beginEvent: function () {},
      endEvent: function () {},
      instantEvent: function () {},
      terminateFlow: function () {},
      captureHeapGraph: function () {}
    }
  };

  function serializeNode(node, depth) {
    if (!node || depth > 25) return null;
    var safeProps = {};
    var ks = Object.keys(node.props);
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i];
      var v = node.props[k];
      var tv = typeof v;
      if (v === null || tv === "string" || tv === "number" || tv === "boolean") {
        safeProps[k] = v;
      } else if (Array.isArray(v)) {
        safeProps[k] = v;
      }
    }
    var children = [];
    for (var c = 0; c < node.children.length; c++) {
      var serialized = serializeNode(node.children[c], depth + 1);
      if (serialized) children.push(serialized);
    }
    return {
      id: node.__id,
      tag: node.tag,
      props: safeProps,
      focused: !!node.focused,
      children: children
    };
  }

  function countNodes(node) {
    if (!node) return 0;
    var total = 1;
    for (var i = 0; i < node.children.length; i++) {
      total += countNodes(node.children[i]);
    }
    return total;
  }

  function runBoundaryAudit() {
    var unexpected = [];
    if (__rsgConfig.strictGlobals) {
      for (var i = 0; i < __rsgConfig.forbiddenGlobals.length; i++) {
        var forbidden = __rsgConfig.forbiddenGlobals[i];
        if (
          preserveHermesSetImmediate &&
          (forbidden === "setImmediate" || forbidden === "clearImmediate")
        ) {
          continue;
        }
        if (typeof g[forbidden] !== "undefined") {
          unexpected.push(forbidden);
        }
      }
    }
    var missingRoku = [];
    for (var r = 0; r < __rsgConfig.expectedRokuKeys.length; r++) {
      var rk = __rsgConfig.expectedRokuKeys[r];
      if (typeof g.roku[rk] === "undefined") {
        missingRoku.push(rk);
      }
    }
    return {
      passed: unexpected.length === 0 && missingRoku.length === 0,
      strictGlobals: !!__rsgConfig.strictGlobals,
      maskedGlobals: maskedGlobals.slice(),
      maskedBuiltins: maskedBuiltins.slice(),
      unexpectedGlobals: unexpected,
      missingRokuKeys: missingRoku
    };
  }

  function buildReport() {
    flushTimers(__rsgConfig.maxTimerTicks);
    runTransactionCommit();

    var hermesPresent = typeof g.HermesInternal !== "undefined" && g.HermesInternal !== null;
    var hermesKeys = [];
    var hermesProps = null;
    if (hermesPresent) {
      try {
        hermesKeys = Object.getOwnPropertyNames(g.HermesInternal).sort();
      } catch (_) {}
      try {
        if (typeof g.HermesInternal.getRuntimeProperties === "function") {
          hermesProps = g.HermesInternal.getRuntimeProperties();
        }
      } catch (_) {}
    }

    var audit = runBoundaryAudit();
    var allTestsPassed = true;
    for (var t = 0; t < tests.length; t++) {
      if (!tests[t].passed) {
        allTestsPassed = false;
        break;
      }
    }

    return {
      ok: audit.passed && errors.length === 0 && allTestsPassed,
      hermesInternalPresent: hermesPresent,
      hermesInternalKeys: hermesKeys,
      hermesRuntimeProperties: hermesProps,
      boundaryAudit: audit,
      renderStats: {
        nodeCount: countNodes(rootAnchorNode),
        commitCount: txCommitCount,
        declaredComponents: declaredComponents.slice(),
        beacons: beacons.slice(),
        tree: serializeNode(rootAnchorNode, 0)
      },
      tests: tests.slice(),
      logs: logs.slice(),
      errors: errors.slice()
    };
  }

  Object.defineProperty(g, "__rsgHermesHost", {
    value: {
      anchorNode: rootAnchorNode,
      anchorNodeRef: rootAnchorRef,
      launchParams: Object.assign({}, __rsgConfig.launchParams),
      flushTimers: flushTimers,
      commitTransaction: runTransactionCommit,
      mountDeclaredComponents: function () {
        if (
          !registeredSetupApi ||
          !registeredSetupApi.anchorNode ||
          typeof registeredSetupApi.anchorNode.createAnchorNode !== "function" ||
          declaredComponentRecords.length === 0
        ) {
          return false;
        }
        if (countNodes(rootAnchorNode) > 1) {
          return false;
        }
        var primary = null;
        for (var i = 0; i < declaredComponentRecords.length; i++) {
          if (!declaredComponentRecords[i].libraryName) {
            primary = declaredComponentRecords[i];
            break;
          }
        }
        if (!primary) {
          primary = declaredComponentRecords[0];
        }
        try {
          registeredSetupApi.anchorNode.createAnchorNode(primary.nameRef, rootAnchorRef);
          runTransactionCommit();
          return true;
        } catch (err) {
          var msg = err && err.stack ? String(err.stack) : String(err);
          errors.push(msg);
          return false;
        }
      },
      recordError: function (err) {
        var msg = err && err.stack ? String(err.stack) : String(err);
        errors.push(msg);
        if (uncaughtCb) {
          try { uncaughtCb(err, function () {}); } catch (_) {}
        }
      },
      runTest: function (name, fn) {
        var start = Date.now();
        try {
          var res = fn();
          if (res && typeof res.then === "function") {
            var tracked = res.then(
              function () {
                tests.push({ name: String(name), passed: true, durationMs: Date.now() - start });
              },
              function (err) {
                tests.push({
                  name: String(name),
                  passed: false,
                  error: err && err.message ? String(err.message) : String(err),
                  durationMs: Date.now() - start
                });
              }
            );
            pendingPromises.push(tracked);
            return tracked;
          }
          tests.push({ name: String(name), passed: true, durationMs: Date.now() - start });
        } catch (err) {
          tests.push({
            name: String(name),
            passed: false,
            error: err && err.message ? String(err.message) : String(err),
            durationMs: Date.now() - start
          });
        }
      },
      assert: function (cond, message) {
        if (!cond) {
          throw new Error(message || "Hermes assertion failed");
        }
      },
      trackPromise: function (p) {
        if (p && typeof p.then === "function") {
          pendingPromises.push(
            p.then(
              function () {},
              function () {}
            )
          );
        }
      },
      waitForPending: function () {
        function drain() {
          if (pendingPromises.length === 0) {
            return Promise.resolve();
          }
          var batch = pendingPromises.splice(0, pendingPromises.length);
          return Promise.all(batch).then(drain);
        }
        return drain();
      },
      getReport: buildReport,
      finalizeAndPrintReport: function () {
        var report = buildReport();
        rawPrint(__rsgConfig.reportPrefix + JSON.stringify(report));
        return report;
      }
    },
    enumerable: false,
    configurable: true,
    writable: false
  });
})(${JSON.stringify(config)});
`;
}

export function parseHeadlessHermesReport(stdout: string): HeadlessHermesReport | null {
  const lines = stdout.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line.startsWith(HERMES_REPORT_PREFIX)) {
      const rawJson = line.slice(HERMES_REPORT_PREFIX.length);
      try {
        return JSON.parse(rawJson) as HeadlessHermesReport;
      } catch {
        return null;
      }
    }
  }
  return null;
}
