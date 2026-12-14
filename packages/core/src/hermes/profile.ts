/**
 * Clean-room JavaScript runtime boundary profile observed via clean-room probe on
 * Roku OS 16.0.4 (build JGH.04E00853A, Hermes OSS 0.12.0, HBC bytecode version 96).
 */

export const ROKU_OS_16_HERMES_OSS_VERSION = "0.12.0";
export const ROKU_OS_16_HERMES_BYTECODE_VERSION = 96;

/** Exact `HermesInternal` property keys observed on Roku OS 16.0.4. */
export const ROKU_OS_16_HERMES_INTERNAL_KEYS = [
  "concat",
  "enablePromiseRejectionTracker",
  "enqueueJob",
  "getCallStack",
  "getEpilogues",
  "getFunctionLocation",
  "getInstrumentedStats",
  "getRuntimeProperties",
  "hasES6Class",
  "hasPromise",
  "setPromiseRejectionTrackingHook",
  "ttiReached",
  "ttrcReached",
  "useEngineQueue",
] as const;

/** Exact `globalThis.roku` property keys observed on Roku OS 16.0.4. */
export const ROKU_OS_16_NAMESPACE_KEYS = [
  "AnchorManipulationEventApi",
  "AudioGuideHostFunc",
  "CecState",
  "ComponentDeclarationApi",
  "DSAHostFunc",
  "DeviceCryptoHostFunc",
  "EVPDigestHostFunc",
  "HMACHostFunc",
  "InternStringApi",
  "LogLevel",
  "MemoryLevel",
  "RSAHostFunc",
  "Setup",
  "StructuredDataApi",
  "TextToSpeechHostFunc",
  "TmErrorReason",
  "TmErrorResult",
  "Transaction",
  "TreeManipulationApi",
  "UIResolutionName",
  "VoiceDictationHostFunc",
  "crypto",
  "getRuntimeSingleton",
  "getRuntimeSingletonSync",
  "perfetto",
] as const;

/** Exact `globalThis` own property keys observed on Roku OS 16.0.4 before `@roku-sdk/native` polyfills. */
export const ROKU_OS_16_GLOBAL_KEYS = [
  "AbortControllerHostFunc",
  "AbortSignalHostFunc",
  "AggregateError",
  "Array",
  "ArrayBuffer",
  "BigInt",
  "BigInt64Array",
  "BigUint64Array",
  "BodyHostFunc",
  "Boolean",
  "DataView",
  "Date",
  "DebuggerInternal",
  "Error",
  "EvalError",
  "Float32Array",
  "Float64Array",
  "Function",
  "HeadersHostFunc",
  "HermesInternal",
  "HttpsAgentHostFunc",
  "Infinity",
  "Int16Array",
  "Int32Array",
  "Int8Array",
  "JSON",
  "Map",
  "Math",
  "NaN",
  "Number",
  "Object",
  "Process",
  "Promise",
  "Proxy",
  "QuitError",
  "RangeError",
  "ReferenceError",
  "Reflect",
  "RegExp",
  "RequestHostFunc",
  "ResponseHostFunc",
  "Set",
  "String",
  "Symbol",
  "SyntaxError",
  "TextEncoder",
  "TimeoutError",
  "TypeError",
  "URIError",
  "Uint16Array",
  "Uint32Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "WeakMap",
  "WeakRef",
  "WeakSet",
  "WebSocketServer",
  "atob",
  "btoa",
  "clearInterval",
  "clearTimeout",
  "console",
  "decodeURI",
  "decodeURIComponent",
  "encodeURI",
  "encodeURIComponent",
  "escape",
  "eval",
  "fetch",
  "gc",
  "globalThis",
  "isFinite",
  "isNaN",
  "parseFloat",
  "parseInt",
  "performance",
  "print",
  "queueMicrotask",
  "roku",
  "setInterval",
  "setTimeout",
  "undefined",
  "unescape",
] as const;

/**
 * Browser, Node, and newer-JS globals verified `undefined` on Roku OS 16.0.4.
 * The headless Hermes host masks/deletes these so accidental V8/Node/browser leaks fail in PC/CI
 * exactly as they would on real TV hardware.
 */
export const ROKU_OS_16_FORBIDDEN_GLOBALS = [
  "window",
  "document",
  "self",
  "navigator",
  "location",
  "localStorage",
  "sessionStorage",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "URL",
  "URLSearchParams",
  "TextDecoder",
  "Blob",
  "File",
  "FormData",
  "ReadableStream",
  "WritableStream",
  "TransformStream",
  "Intl",
  "crypto",
  "structuredClone",
  "process",
  "Buffer",
  "setImmediate",
  "clearImmediate",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "FinalizationRegistry",
  "SharedArrayBuffer",
  "Atomics",
  "WebAssembly",
] as const;

/**
 * ES2023+ / V8-only builtin members verified `undefined` on Roku OS 16.0.4 (Hermes 0.12.0).
 */
export const ROKU_OS_16_UNSUPPORTED_BUILTINS = [
  "Array.prototype.toSorted",
  "Object.groupBy",
  "Promise.withResolvers",
  "Error.prepareStackTrace",
] as const;

export interface RokuHermesRuntimeProfile {
  osVersion: string;
  hermesOssVersion: string;
  bytecodeVersion: number;
  hermesInternalKeys: readonly string[];
  globalKeys: readonly string[];
  rokuNamespaceKeys: readonly string[];
  forbiddenGlobals: readonly string[];
  unsupportedBuiltins: readonly string[];
}

export const ROKU_OS_16_HERMES_PROFILE: RokuHermesRuntimeProfile = {
  osVersion: "16.0.4",
  hermesOssVersion: ROKU_OS_16_HERMES_OSS_VERSION,
  bytecodeVersion: ROKU_OS_16_HERMES_BYTECODE_VERSION,
  hermesInternalKeys: ROKU_OS_16_HERMES_INTERNAL_KEYS,
  globalKeys: ROKU_OS_16_GLOBAL_KEYS,
  rokuNamespaceKeys: ROKU_OS_16_NAMESPACE_KEYS,
  forbiddenGlobals: ROKU_OS_16_FORBIDDEN_GLOBALS,
  unsupportedBuiltins: ROKU_OS_16_UNSUPPORTED_BUILTINS,
};
