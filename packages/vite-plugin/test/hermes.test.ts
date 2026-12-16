import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { runCli } from "../src/cli";
import {
  bundleRsgForHermes,
  checkHermesBytecode,
  downlevelCodeForHermes,
  findHermesBinary,
  findHermescBinary,
  formatHermesCheckSummary,
  formatHermesCliHelp,
  formatHermesRunSummary,
  HERMES_BYTECODE_MAGIC,
  isHermesEngineVersionOutput,
  parseHbcHeader,
  parseHermesCliArgs,
  rsgWebPlugin,
  runHermesSmoke,
  TARGET_ROKU_OS_16_HBC_VERSION,
} from "../src/index";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/**
 * Creates a cross-platform executable stub invoking Node (`*.cmd` on Windows, `#!/usr/bin/env node` on POSIX)
 * so unit tests can deterministically exercise `hermesc` / `hermes` subprocess execution on every OS.
 */
function createNodeCliStub(dir: string, baseName: string, jsBody: string): string {
  const scriptPath = path.join(dir, `${baseName}.mjs`);
  fs.writeFileSync(scriptPath, jsBody, "utf8");
  if (process.platform === "win32") {
    const cmdPath = path.join(dir, `${baseName}.cmd`);
    fs.writeFileSync(cmdPath, `@echo off\r\n"${process.execPath}" "${scriptPath}" %*\r\n`, "utf8");
    return cmdPath;
  }
  const shPath = path.join(dir, baseName);
  fs.writeFileSync(shPath, `#!/bin/sh\nexec "${process.execPath}" "${scriptPath}" "$@"\n`, "utf8");
  fs.chmodSync(shPath, 0o755);
  return shPath;
}

const FAKE_HERMESC_JS = `
import fs from "node:fs";
import vm from "node:vm";

const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("Hermes JavaScript compiler.\\n  Hermes release version: 0.12.0\\n  HBC bytecode version: 96");
  process.exit(0);
}
const outIdx = args.indexOf("-out");
const outPath = outIdx !== -1 ? args[outIdx + 1] : null;
const inputPath = args[args.length - 1];
const source = fs.readFileSync(inputPath, "utf8");
try {
  new vm.Script(source, { filename: inputPath });
} catch (err) {
  console.error(inputPath + ":1:1: error: " + (err && err.message ? err.message : String(err)));
  process.exit(1);
}
const hbcVersion = Number(process.env.FAKE_HBC_VERSION || "96");
const buf = Buffer.alloc(64);
Buffer.from([0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f]).copy(buf, 0);
buf.writeUInt32LE(hbcVersion, 8);
if (outPath) {
  fs.writeFileSync(outPath, buf);
}
`;

const FAKE_HERMES_VM_JS = `
import fs from "node:fs";
import vm from "node:vm";

const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("Hermes JavaScript engine.\\n  Hermes release version: 0.12.0\\n  HBC bytecode version: 96");
  process.exit(0);
}
if (args.includes("-emit-binary")) {
  const outIdx = args.indexOf("-out");
  const outPath = outIdx !== -1 ? args[outIdx + 1] : null;
  const inputPath = args[args.length - 1];
  const src = fs.readFileSync(inputPath, "utf8");
  new vm.Script(src, { filename: inputPath });
  const header = Buffer.alloc(16);
  Buffer.from([0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f]).copy(header, 0);
  header.writeUInt32LE(96, 8);
  // Embed JS payload after 16-byte fake HBC header so our stub VM can execute the .hbc artifact too.
  fs.writeFileSync(outPath, Buffer.concat([header, Buffer.from(src, "utf8")]));
  process.exit(0);
}

const targetPath = args[args.length - 1];
const raw = fs.readFileSync(targetPath);
const isFakeHbc = raw.length >= 16 && raw.subarray(0, 8).equals(Buffer.from([0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f]));
const code = isFakeHbc ? raw.subarray(16).toString("utf8") : raw.toString("utf8");

const ctx = vm.createContext({
  print: (line) => console.log(String(line)),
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
  // Deliberately seed non-firmware globals so the prelude must mask them.
  window: {},
  document: {},
  URL: class FakeURL {},
  Intl: {},
  TextDecoder: class FakeTD {},
  process: {},
  Buffer: {},
});
vm.runInContext(code, ctx, { filename: targetPath });
`;

afterEach(() => {
  delete process.env.FAKE_HBC_VERSION;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Phase 21 — Headless Native Hermes PC/CI Compatibility Runner", () => {
  it("validates HBC bytecode headers and distinguishes Meta Hermes binaries from unrelated CLIs", () => {
    const valid = Buffer.alloc(16);
    HERMES_BYTECODE_MAGIC.copy(valid, 0);
    valid.writeUInt32LE(TARGET_ROKU_OS_16_HBC_VERSION, 8);
    expect(parseHbcHeader(valid)).toEqual({ valid: true, version: 96, byteLength: 16 });
    expect(parseHbcHeader(Buffer.from("not-bytecode"))).toEqual({ valid: false, byteLength: 12 });
    expect(parseHbcHeader(Buffer.from("short"))).toEqual({ valid: false, byteLength: 5 });

    expect(
      isHermesEngineVersionOutput("Hermes JavaScript compiler.\n  HBC bytecode version: 96")
    ).toBe(true);
    expect(
      isHermesEngineVersionOutput("Hermes JavaScript engine.\n  Hermes release version: 0.12.0")
    ).toBe(true);
    // Unrelated CLI tools named `hermes` (such as hermes-acp) must be rejected.
    expect(isHermesEngineVersionOutput("hermes-acp 1.4.0 (Nous agent)")).toBe(false);
    expect(isHermesEngineVersionOutput("usage: hermes [chat|agent]")).toBe(false);
  });

  it("discovers valid hermesc/hermes binaries and skips unrelated PATH executables", () => {
    const dir = makeTempDir("rsg-hermes-find-");
    const fakeUnrelated = createNodeCliStub(
      dir,
      "hermes",
      'console.log("hermes-acp 0.9.0 unrelated agent cli");'
    );
    expect(fs.existsSync(fakeUnrelated)).toBe(true);

    // Unrelated binary on PATH must NOT be accepted as Meta Hermes JS engine.
    const foundBad = findHermesBinary({
      env: { PATH: dir },
      cwd: dir,
    });
    expect(foundBad).toBeNull();

    // Valid hermesc in explicit path is discovered and version-validated.
    const validHermesc = createNodeCliStub(dir, "hermesc", FAKE_HERMESC_JS);
    const foundGood = findHermescBinary({ binaryPath: validHermesc, cwd: dir });
    expect(foundGood).not.toBeNull();
    expect(foundGood!.path).toBe(validHermesc);
    expect(foundGood!.source).toBe("explicit");
    expect(foundGood!.version).toContain("Hermes release version: 0.12.0");

    // Valid hermes via env var is discovered.
    const validHermes = createNodeCliStub(dir, "hermes-engine", FAKE_HERMES_VM_JS);
    const foundEnv = findHermesBinary({
      env: { RSG_WEB_HERMES: validHermes, PATH: "" },
      cwd: dir,
    });
    expect(foundEnv).not.toBeNull();
    expect(foundEnv!.source).toBe("env");
  });

  it("compiles bundles via checkHermesBytecode(), reports syntax errors, warns on HBC version mismatch, and handles missing binary", async () => {
    const dir = makeTempDir("rsg-hermesc-check-");

    // Missing binary gives clear actionable guidance.
    const missing = await checkHermesBytecode({
      code: "var x = 1;",
      hermescPath: path.join(dir, "nonexistent-hermesc"),
      cwd: dir,
    });
    // Explicitly pointing to a nonexistent binary falls through if none on PATH; test when none exists:
    if (missing.missingBinary) {
      expect(missing.ok).toBe(false);
      expect(missing.errors[0]).toContain("hermes-compiler");
    }

    const hermesc = createNodeCliStub(dir, "hermesc", FAKE_HERMESC_JS);

    // 1. Clean JS compiles to valid HBC v96.
    const outHbc = path.join(dir, "out", "app.hbc");
    const okRes = await checkHermesBytecode({
      code: "function greet(name) { return 'hi ' + name; } greet('roku');",
      hermescPath: hermesc,
      outputPath: outHbc,
      optimize: true,
      cwd: dir,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.hbcVersion).toBe(96);
    expect(okRes.bytecodeSizeBytes).toBe(64);
    expect(okRes.warnings).toEqual([]);
    expect(fs.existsSync(outHbc)).toBe(true);
    expect(formatHermesCheckSummary(okRes)).toContain("PASS");

    // 2. Syntax error fails cleanly with structured errors.
    const badRes = await checkHermesBytecode({
      code: "const broken = (;",
      hermescPath: hermesc,
      cwd: dir,
    });
    expect(badRes.ok).toBe(false);
    expect(badRes.errors.length).toBeGreaterThan(0);
    expect(formatHermesCheckSummary(badRes)).toContain("FAIL");

    // 3. HBC version mismatch warns clearly against Roku OS 16.0.4 (v96).
    process.env.FAKE_HBC_VERSION = "99";
    const mismatchRes = await checkHermesBytecode({
      code: "var ok = 42;",
      hermescPath: hermesc,
      cwd: dir,
    });
    expect(mismatchRes.ok).toBe(true);
    expect(mismatchRes.hbcVersion).toBe(99);
    expect(mismatchRes.warnings.some((w) => w.includes("96"))).toBe(true);
  }, 15_000);

  it("bundles a real RSG 2.0 universal JSX app and runs it end-to-end through runHermesSmoke() with strict boundary enforcement", async () => {
    const dir = makeTempDir("rsg-hermes-smoke-");
    const hermes = createNodeCliStub(dir, "hermes", FAKE_HERMES_VM_JS);

    // Real RSG 2.0 SolidJS universal JSX component!
    const appEntry = path.join(dir, "App.tsx");
    fs.writeFileSync(
      appEntry,
      [
        'import { createSignal } from "@roku-sdk/solid";',
        "",
        "export default function App() {",
        '  const [title, setTitle] = createSignal("Initial");',
        '  setTitle("Hermes Ready");',
        '  const reg = globalThis.roku.getRuntimeSingletonSync("Registry");',
        '  reg.create("Smoke").write("ran", "yes");',
        '  globalThis.roku.getRuntimeSingletonSync("SignalBeacon").signal("AppLaunchComplete");',
        "  return (",
        '    <group id="root-group">',
        '      <rectangle id="bg" width={1920} height={1080} color="0x112233FF" />',
        '      <label id="title" text={title()} width={600} height={60} />',
        "    </group>",
        "  );",
        "}",
        "",
      ].join("\n"),
      "utf8"
    );

    const exampleCwd = path.resolve(process.cwd(), "examples/hello-rsg");
    const bundled = await bundleRsgForHermes({
      entry: appEntry,
      cwd: exampleCwd,
    });
    expect(bundled).toContain("Hermes Ready");

    // Run both direct JS and bytecode-compiled (.hbc) modes!
    const runRes = await runHermesSmoke({
      entry: appEntry,
      cwd: exampleCwd,
      hermesPath: hermes,
      hermescPath: hermes,
      compileBytecode: true,
    });

    expect(runRes.ok).toBe(true);
    expect(runRes.engine).toBe("hermes");
    expect(runRes.bytecodeCheck?.ok).toBe(true);
    expect(runRes.bytecodeCheck?.hbcVersion).toBe(96);
    expect(runRes.report?.hermesInternalPresent).toBe(true);
    expect(runRes.report?.boundaryAudit.passed).toBe(true);
    expect(runRes.report?.renderStats.beacons).toEqual(["AppLaunchComplete"]);
    expect(runRes.report?.renderStats.nodeCount).toBeGreaterThanOrEqual(4); // anchor + group + rect + label
    expect(runRes.report?.renderStats.commitCount).toBeGreaterThanOrEqual(1);
    const rootGroup = runRes.report?.renderStats.tree?.children[0];
    expect(rootGroup?.tag).toBe("group");
    expect(rootGroup?.props.id).toBe("root-group");
    const labelNode = rootGroup?.children.find((c) => c.tag === "label");
    expect(labelNode?.props.text).toBe("Hermes Ready");
    expect(formatHermesRunSummary(runRes)).toContain("PASS");

    // Confirm V8/browser-only API leak fails as it would on TV!
    const badLeakRes = await runHermesSmoke({
      code: 'new URL("https://example.com");',
      hermesPath: hermes,
      cwd: dir,
    });
    expect(badLeakRes.ok).toBe(false);
    expect(badLeakRes.errors.some((e) => /URL/i.test(e))).toBe(true);
    expect(formatHermesRunSummary(badLeakRes)).toContain("FAIL");
  }, 15_000);

  it("integrates hermesCheck hook in rsgWebPlugin writeBundle and CLI subcommands", async () => {
    const dir = makeTempDir("rsg-hermes-plugin-");
    const hermesc = createNodeCliStub(dir, "hermesc", FAKE_HERMESC_JS);
    const chunkPath = path.join(dir, "index.js");
    fs.writeFileSync(chunkPath, "(function () { var x = 42; return x; })();\n", "utf8");

    const results: Array<{ ok: boolean; file: string }> = [];
    const plugin = rsgWebPlugin({
      hermesCheck: {
        hermescPath: hermesc,
        onResult: (res, fileName) => {
          results.push({ ok: res.ok, file: fileName });
        },
      },
    });

    const warn = vi.fn();
    await (
      plugin.writeBundle as unknown as (
        this: { warn: typeof warn },
        opts: { dir: string },
        bundle: Record<string, { type: "chunk" }>
      ) => Promise<void>
    ).call({ warn }, { dir }, { "index.js": { type: "chunk" } });

    expect(results).toEqual([{ ok: true, file: "index.js" }]);
    expect(warn).not.toHaveBeenCalled();

    // CLI argument parsing & execution
    expect(formatHermesCliHelp()).toContain("rsg-web hermes check");
    const parsedCheck = parseHermesCliArgs([
      "hermes",
      "check",
      "dist/index.js",
      "--hermesc",
      hermesc,
      "-O",
      "--json",
    ]);
    expect(parsedCheck.subcommand).toBe("check");
    expect(parsedCheck.target).toBe("dist/index.js");
    expect(parsedCheck.optimize).toBe(true);
    expect(parsedCheck.json).toBe(true);

    const parsedRun = parseHermesCliArgs([
      "hermes",
      "run",
      "src/App.tsx",
      "--bytecode",
      "--mode",
      "app",
      "--no-strict-globals",
      "--timeout",
      "5000",
    ]);
    expect(parsedRun.subcommand).toBe("run");
    expect(parsedRun.compileBytecode).toBe(true);
    expect(parsedRun.mode).toBe("app");
    expect(parsedRun.strictGlobals).toBe(false);
    expect(parsedRun.timeoutMs).toBe(5000);

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const code = await runCli(
        ["hermes", "check", chunkPath, "--hermesc", hermesc, "--json"],
        { cwd: dir }
      );
      expect(code).toBe(0);
      const lastOutput = logSpy.mock.calls[logSpy.mock.calls.length - 1]?.[0];
      const parsedOut = JSON.parse(String(lastOutput));
      expect(parsedOut.ok).toBe(true);
      expect(parsedOut.hbcVersion).toBe(96);
    } finally {
      logSpy.mockRestore();
    }
  });

  it("downlevels ES6 classes and async/await to Hermes 0.12.0-compatible functions and generators without regeneratorRuntime", async () => {
    const sample = `
      var CacheDeToken = class {
        #secret = "tok";
        value = "init";
        async load(prefix) {
          const resolved = await Promise.resolve(prefix ?? "default");
          return resolved + ":" + this.#secret + ":" + this.value;
        }
      };
      class SubCache extends CacheDeToken {}
      const pedido = (async () => {
        const c = new SubCache();
        return await c.load("roku");
      })();
      globalThis.__hermesDownlevelResult = pedido;
    `;

    const downleveled = downlevelCodeForHermes(sample, "test.hermes.js");
    // Strip string literals before asserting no ES6 class or async syntax remains (Babel's
    // _classCallCheck helper includes the literal "Cannot call a class as a function").
    const stripStrings = (src: string) => src.replace(/(["'])(?:\\.|(?!\1).)*\1/g, '""');
    const stripped = stripStrings(downleveled);
    expect(stripped).not.toMatch(/\bclass\s+[A-Za-z_$]/);
    expect(stripped).not.toMatch(/=\s*class\b/);
    expect(stripped).not.toMatch(/\basync\s*(?:function\b|\()/);
    // Must use native ES6 generators (`function*`) rather than requiring `regeneratorRuntime`.
    expect(downleveled).toContain("function*");
    expect(downleveled).not.toContain("regeneratorRuntime");

    // Verify the downleveled code executes and resolves the async result cleanly.
    const execFn = new Function(downleveled);
    execFn();
    const promise = (globalThis as Record<string, unknown>).__hermesDownlevelResult as Promise<string>;
    expect(await promise).toBe("roku:tok:init");
    delete (globalThis as Record<string, unknown>).__hermesDownlevelResult;

    // Also verify bundleRsgForHermes() applies downleveling to consumer TS entries with class + async/await.
    const dir = makeTempDir("rsg-hermes-downlevel-");
    const entryFile = path.join(dir, "script.ts");
    fs.writeFileSync(
      entryFile,
      [
        "class TokenStore {",
        "  async fetchToken(name?: string) {",
        "    return await Promise.resolve(name ?? 'ok');",
        "  }",
        "}",
        "export async function run() {",
        "  const store = new TokenStore();",
        "  return await store.fetchToken('v0.1.1');",
        "}",
        "",
      ].join("\n"),
      "utf8"
    );
    const bundled = await bundleRsgForHermes({ entry: entryFile, cwd: dir, mode: "script" });
    const strippedBundled = stripStrings(bundled);
    expect(strippedBundled).not.toMatch(/\bclass\s+[A-Za-z_$]/);
    expect(strippedBundled).not.toMatch(/=\s*class\b/);
    expect(strippedBundled).not.toMatch(/\basync\s*(?:function\b|\()/);
    expect(bundled).not.toContain("regeneratorRuntime");
  });

  it("adapts defineAnchorNode(descriptor, implementation) tuples with descriptor inputFields defaults and outputs callbacks in runHermesSmoke()", async () => {
    const dir = makeTempDir("rsg-hermes-anchor-");
    const entryFile = path.join(dir, "AnchorApp.tsx");
    fs.writeFileSync(
      entryFile,
      [
        'import { createEffect } from "@roku-sdk/solid";',
        "",
        "const descriptor = {",
        '  componentName: "PainelAnchor",',
        "  inputFields: {",
        '    configJson: () => "{\\"env\\":\\"hermes\\"}",',
        "    semOciosidade: () => true,",
        "    focusActive: () => false,",
        "  },",
        "  outputFields: {",
        "    handledKeys: () => ({}),",
        '    statusOut: () => "",',
        "  },",
        "};",
        "",
        "function PainelAnchor(",
        "  inputs: { configJson: string; semOciosidade: boolean; focusActive: boolean },",
        "  outputs: { handledKeys: (keys: Record<string, boolean>) => void; statusOut: (s: string) => void }",
        ") {",
        "  createEffect(() => {",
        "    outputs.handledKeys({ left: true, right: true });",
        '    outputs.statusOut("mounted");',
        "  });",
        '  return <label id="anchor-label" text={`${inputs.configJson}|${String(inputs.semOciosidade)}|${String(inputs.focusActive)}`} />;',
        "}",
        "",
        "export default [descriptor, PainelAnchor] as const;",
        "",
      ].join("\n"),
      "utf8"
    );

    const fakeHermes = createNodeCliStub(dir, "hermes", FAKE_HERMES_VM_JS);
    const exampleCwd = path.resolve(process.cwd(), "examples/hello-rsg");
    const result = await runHermesSmoke({
      entry: entryFile,
      cwd: exampleCwd,
      hermesPath: fakeHermes,
      host: {
        strictGlobals: true,
        launchParams: { semOciosidade: "false" },
      },
    });

    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.report).not.toBeNull();
    const labelNode = result.report!.renderStats.tree?.children[0];
    expect(labelNode?.tag).toBe("label");
    expect(labelNode?.props.text).toBe('{"env":"hermes"}|false|true');
  });
});
