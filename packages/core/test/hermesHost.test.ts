import vm from "node:vm";
import { describe, expect, it } from "vitest";

import {
  generateHeadlessHermesHostPrelude,
  HERMES_REPORT_PREFIX,
  parseHeadlessHermesReport,
  ROKU_OS_16_FORBIDDEN_GLOBALS,
  ROKU_OS_16_GLOBAL_KEYS,
  ROKU_OS_16_HERMES_BYTECODE_VERSION,
  ROKU_OS_16_HERMES_INTERNAL_KEYS,
  ROKU_OS_16_HERMES_OSS_VERSION,
  ROKU_OS_16_HERMES_PROFILE,
  ROKU_OS_16_NAMESPACE_KEYS,
} from "../src/hermes/index";

function runInIsolatedVm(
  scriptBody: string,
  options: Parameters<typeof generateHeadlessHermesHostPrelude>[0] = {},
  seedExtraGlobals: Record<string, unknown> = {}
) {
  const printed: string[] = [];
  const sandbox: Record<string, unknown> = {
    print: (line: unknown) => {
      printed.push(String(line));
    },
    HermesInternal: {
      concat: () => "",
      enablePromiseRejectionTracker: () => {},
      enqueueJob: () => {},
      getCallStack: () => "",
      getEpilogues: () => [],
      getFunctionLocation: () => ({}),
      getInstrumentedStats: () => ({}),
      getRuntimeProperties: () => ({
        "Bytecode Version": 96,
        "Builtins Frozen": false,
        "VM Experiments": 0,
        Build: "Release",
        GC: "hades (incremental)",
        "OSS Release Version": "0.12.0",
        "Debugger Enabled": true,
        "CommonJS Modules": "None",
      }),
      hasES6Class: () => true,
      hasPromise: () => true,
      setPromiseRejectionTrackingHook: () => {},
      ttiReached: () => {},
      ttrcReached: () => {},
      useEngineQueue: () => true,
    },
    // Intentionally leak browser/Node globals into the sandbox before the prelude runs to verify masking.
    window: { location: { href: "http://localhost/" } },
    document: { createElement: () => ({}) },
    URL: class FakeURL {},
    URLSearchParams: class FakeUSP {},
    TextDecoder: class FakeTextDecoder {},
    Blob: class FakeBlob {},
    crypto: { randomUUID: () => "fake" },
    structuredClone: (x: unknown) => x,
    process: { env: {} },
    Buffer: { from: () => new Uint8Array() },
    localStorage: {},
    requestAnimationFrame: () => 1,
    ...seedExtraGlobals,
  };
  const ctx = vm.createContext(sandbox);
  const prelude = generateHeadlessHermesHostPrelude(options);
  vm.runInContext(
    `${prelude}\n${scriptBody}\n__rsgHermesHost.finalizeAndPrintReport();\n`,
    ctx
  );
  const stdout = printed.join("\n");
  return {
    stdout,
    report: parseHeadlessHermesReport(stdout),
  };
}

describe("Phase 21 — Roku OS 16.0.4 Hermes profile & headless host prelude", () => {
  it("captures exact Roku OS 16.0.4 Hermes 0.12.0 / HBC v96 hardware probe constants", () => {
    expect(ROKU_OS_16_HERMES_OSS_VERSION).toBe("0.12.0");
    expect(ROKU_OS_16_HERMES_BYTECODE_VERSION).toBe(96);
    expect(ROKU_OS_16_HERMES_INTERNAL_KEYS).toHaveLength(14);
    expect(ROKU_OS_16_NAMESPACE_KEYS).toHaveLength(25);
    expect(ROKU_OS_16_GLOBAL_KEYS).toContain("TextEncoder");
    expect(ROKU_OS_16_GLOBAL_KEYS).not.toContain("TextDecoder");
    expect(ROKU_OS_16_FORBIDDEN_GLOBALS).toContain("window");
    expect(ROKU_OS_16_FORBIDDEN_GLOBALS).toContain("document");
    expect(ROKU_OS_16_FORBIDDEN_GLOBALS).toContain("URL");
    expect(ROKU_OS_16_FORBIDDEN_GLOBALS).toContain("Intl");
    expect(ROKU_OS_16_FORBIDDEN_GLOBALS).toContain("TextDecoder");
    expect(ROKU_OS_16_FORBIDDEN_GLOBALS).toContain("FinalizationRegistry");
    expect(ROKU_OS_16_HERMES_PROFILE.osVersion).toBe("16.0.4");
  });

  it("enforces strict Roku OS 16.0.4 global boundaries and masks browser/Node/ES2023+ APIs", () => {
    const { stdout, report } = runInIsolatedVm(`
      __rsgHermesHost.runTest("forbidden browser/Node globals are undefined", function () {
        var forbidden = [
          "window", "document", "URL", "URLSearchParams", "TextDecoder",
          "Blob", "Intl", "crypto", "structuredClone", "process", "Buffer",
          "localStorage", "requestAnimationFrame", "FinalizationRegistry"
        ];
        for (var i = 0; i < forbidden.length; i++) {
          var name = forbidden[i];
          __rsgHermesHost.assert(typeof globalThis[name] === "undefined", name + " should be undefined");
        }
        __rsgHermesHost.assert(typeof Array.prototype.toSorted === "undefined", "Array.prototype.toSorted should be masked");
        __rsgHermesHost.assert(typeof Object.groupBy === "undefined", "Object.groupBy should be masked");
        __rsgHermesHost.assert(typeof Promise.withResolvers === "undefined", "Promise.withResolvers should be masked");
      });

      __rsgHermesHost.runTest("present Roku OS 16.0.4 globals work", function () {
        var encoded = new TextEncoder().encode("Hi");
        __rsgHermesHost.assert(encoded.length === 2 && encoded[0] === 72 && encoded[1] === 105, "TextEncoder failed");
        __rsgHermesHost.assert(btoa("abc") === "YWJj" && atob("YWJj") === "abc", "base64 failed");
        __rsgHermesHost.assert(typeof performance.now() === "number", "performance.now failed");
        var h = HeadersHostFunc({ "X-Key": "Val" });
        __rsgHermesHost.assert(h.get("X-Key") === "Val" && h.get("x-key") === undefined, "HeadersHostFunc case-sensitivity failed");
        var ac = AbortControllerHostFunc();
        __rsgHermesHost.assert(ac.signal.aborted === false && ac.signal.reason === "", "AbortController initial state failed");
        ac.abort("stop");
        __rsgHermesHost.assert(ac.signal.aborted === true && ac.signal.reason === "stop", "AbortController abort failed");
      });
    `);

    expect(stdout).toContain(HERMES_REPORT_PREFIX);
    expect(report).not.toBeNull();
    expect(report!.ok).toBe(true);
    expect(report!.hermesInternalPresent).toBe(true);
    expect(report!.hermesRuntimeProperties?.["Bytecode Version"]).toBe(96);
    expect(report!.boundaryAudit.passed).toBe(true);
    expect(report!.boundaryAudit.unexpectedGlobals).toEqual([]);
    expect(report!.boundaryAudit.missingRokuKeys).toEqual([]);
    expect(report!.boundaryAudit.maskedGlobals).toContain("window");
    expect(report!.boundaryAudit.maskedGlobals).toContain("URL");
    expect(report!.boundaryAudit.maskedGlobals).toContain("Intl");
    expect(report!.tests).toHaveLength(2);
    expect(report!.tests.every((t) => t.passed)).toBe(true);
  });

  it("provides headless TreeManipulationApi, Transaction, Registry, SignalBeacon, and timer flushing", () => {
    const { report } = runInIsolatedVm(
      `
      var tm = roku.TreeManipulationApi;
      var intern = roku.InternStringApi;
      var anchorRef = __rsgHermesHost.anchorNodeRef;

      roku.Transaction.start();
      var groupRef = tm.createNode(anchorRef, intern.internString("group"));
      var labelRef = tm.createNode(anchorRef, intern.internString("label"));
      tm.setNodePropString(anchorRef, labelRef, intern.internString("text"), "Hello Hermes");
      tm.setNodePropInt(anchorRef, labelRef, intern.internString("width"), 400);
      tm.appendNode(anchorRef, groupRef, labelRef);
      tm.appendNode(anchorRef, anchorRef, groupRef);
      tm.setFocus(anchorRef, labelRef, true);
      roku.Transaction.end();

      var reg = roku.getRuntimeSingletonSync("Registry");
      var sec = reg.create("User");
      sec.write("theme", "dark");
      __rsgHermesHost.assert(sec.read("theme") === "dark", "Registry write/read failed");
      __rsgHermesHost.assert(roku.getRuntimeSingletonSync("AppInfo").getManifestValue("title") === "Hermes App", "manifest failed");

      roku.getRuntimeSingletonSync("SignalBeacon").signal("AppLaunchComplete");

      var timerRan = false;
      setTimeout(function () {
        timerRan = true;
        console.log("timer-fired");
      }, 50);
      __rsgHermesHost.flushTimers();
      __rsgHermesHost.assert(timerRan === true, "timer did not flush");
      `,
      {
        manifest: { title: "Hermes App" },
      }
    );

    expect(report).not.toBeNull();
    expect(report!.ok).toBe(true);
    expect(report!.renderStats.nodeCount).toBe(3); // anchor + group + label
    expect(report!.renderStats.commitCount).toBeGreaterThanOrEqual(1);
    expect(report!.renderStats.beacons).toEqual(["AppLaunchComplete"]);
    expect(report!.renderStats.tree?.children[0].tag).toBe("group");
    expect(report!.renderStats.tree?.children[0].children[0].props.text).toBe("Hello Hermes");
    expect(report!.renderStats.tree?.children[0].children[0].focused).toBe(true);
    expect(report!.logs.some((l) => l.includes("timer-fired"))).toBe(true);
  });

  it("fails cleanly when app code relies on a browser/V8-only global or fails a test assertion", () => {
    const { report } = runInIsolatedVm(`
      __rsgHermesHost.runTest("using URL throws ReferenceError", function () {
        new URL("https://example.com");
      });
    `);

    expect(report).not.toBeNull();
    expect(report!.ok).toBe(false);
    expect(report!.tests).toHaveLength(1);
    expect(report!.tests[0].passed).toBe(false);
    expect(report!.tests[0].error).toMatch(/URL is not a constructor|not defined/i);
  });

  it("preserves setImmediate/clearImmediate on desktop Hermes 0.12.0 when useEngineQueue() is false so InternalBytecode Promise works", () => {
    const fakeSetImmediate = (fn: () => void) => {
      fn();
      return 1;
    };
    const fakeClearImmediate = () => {};

    const { report } = runInIsolatedVm(
      `
      __rsgHermesHost.runTest("desktop Hermes preserves setImmediate while still masking other forbidden globals", function () {
        __rsgHermesHost.assert(typeof globalThis.setImmediate === "function", "setImmediate should remain available for Hermes InternalBytecode Promise");
        __rsgHermesHost.assert(typeof globalThis.clearImmediate === "function", "clearImmediate should remain available");
        __rsgHermesHost.assert(typeof globalThis.window === "undefined", "window must still be masked");
        __rsgHermesHost.assert(typeof globalThis.URL === "undefined", "URL must still be masked");
        __rsgHermesHost.assert(typeof globalThis.process === "undefined", "process must still be masked");
      });
      `,
      { strictGlobals: true },
      {
        HermesInternal: {
          useEngineQueue: () => false,
          hasPromise: () => true,
        },
        setImmediate: fakeSetImmediate,
        clearImmediate: fakeClearImmediate,
      }
    );

    expect(report).not.toBeNull();
    expect(report!.ok).toBe(true);
    expect(report!.boundaryAudit.passed).toBe(true);
    expect(report!.boundaryAudit.unexpectedGlobals).toEqual([]);
    expect(report!.boundaryAudit.maskedGlobals).not.toContain("setImmediate");
    expect(report!.boundaryAudit.maskedGlobals).toContain("window");
    expect(report!.tests).toHaveLength(1);
    expect(report!.tests[0].passed).toBe(true);
  });
});
