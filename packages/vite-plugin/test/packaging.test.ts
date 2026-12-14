// @vitest-environment node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const CORE_DIR = path.join(REPO_ROOT, "packages", "core");
const VITE_PLUGIN_DIR = path.join(REPO_ROOT, "packages", "vite-plugin");

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rsg-web-packaging-"));
  tempDirs.push(dir);
  return dir;
}

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function collectExportTargets(exportsField: unknown): string[] {
  const targets: string[] = [];
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      targets.push(value);
      return;
    }
    if (value && typeof value === "object") {
      for (const entry of Object.values(value as Record<string, unknown>)) {
        visit(entry);
      }
    }
  };
  visit(exportsField);
  return targets;
}

function stagePublishedVitePlugin(consumerRoot: string): void {
  const pkgTarget = path.join(consumerRoot, "node_modules", "@rsg-web", "vite-plugin");
  fs.mkdirSync(pkgTarget, { recursive: true });
  fs.copyFileSync(path.join(VITE_PLUGIN_DIR, "package.json"), path.join(pkgTarget, "package.json"));
  fs.copyFileSync(path.join(VITE_PLUGIN_DIR, "env.d.ts"), path.join(pkgTarget, "env.d.ts"));
  fs.copyFileSync(path.join(VITE_PLUGIN_DIR, "LICENSE"), path.join(pkgTarget, "LICENSE"));
  fs.cpSync(path.join(VITE_PLUGIN_DIR, "dist"), path.join(pkgTarget, "dist"), { recursive: true });
}

const sourceFileCache = new Map<string, ts.SourceFile>();

function typecheckConsumer(
  consumerRoot: string,
  entryFile: string,
  options: ts.CompilerOptions
): readonly ts.Diagnostic[] {
  const host = ts.createCompilerHost(options);
  const origGetSourceFile = host.getSourceFile.bind(host);
  host.getCurrentDirectory = () => consumerRoot;
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
    // Cache read-only TypeScript standard library files across test invocations.
    if (fileName.includes(`${path.sep}typescript${path.sep}lib${path.sep}`)) {
      const cacheKey = `${fileName}:${languageVersion}`;
      const cached = sourceFileCache.get(cacheKey);
      if (cached) {
        return cached;
      }
      const created = origGetSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile);
      if (created) {
        sourceFileCache.set(cacheKey, created);
      }
      return created;
    }
    return origGetSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile);
  };
  const program = ts.createProgram([entryFile], options, host);
  return ts.getPreEmitDiagnostics(program);
}

describe("Phase 10 — Packaging, LICENSE & virtual:rsg-web/manifest Ambient Types", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("bundles identical MIT LICENSE files and valid built export targets in @rsg-web/core and @rsg-web/vite-plugin", () => {
    const rootLicense = fs.readFileSync(path.join(REPO_ROOT, "LICENSE"), "utf8");
    const coreLicense = fs.readFileSync(path.join(CORE_DIR, "LICENSE"), "utf8");
    const pluginLicense = fs.readFileSync(path.join(VITE_PLUGIN_DIR, "LICENSE"), "utf8");

    expect(coreLicense).toBe(rootLicense);
    expect(pluginLicense).toBe(rootLicense);

    const corePkg = readJson<{
      main: string;
      types: string;
      files: string[];
      sideEffects: string[];
      exports: Record<string, unknown>;
    }>(path.join(CORE_DIR, "package.json"));

    expect(corePkg.files).toEqual(expect.arrayContaining(["dist", "README.md", "LICENSE"]));
    expect(corePkg.files).not.toContain("src");
    expect(corePkg.files).not.toContain("test");

    const coreTargets = new Set<string>([
      corePkg.main,
      corePkg.types,
      ...corePkg.sideEffects,
      ...collectExportTargets(corePkg.exports),
    ]);
    for (const relTarget of coreTargets) {
      const fullPath = path.join(CORE_DIR, relTarget);
      expect(fs.existsSync(fullPath), `Missing @rsg-web/core target: ${relTarget}`).toBe(true);
    }

    const pluginPkg = readJson<{
      main: string;
      types: string;
      bin: Record<string, string>;
      files: string[];
      exports: Record<string, unknown>;
      dependencies: Record<string, string>;
    }>(path.join(VITE_PLUGIN_DIR, "package.json"));

    expect(pluginPkg.dependencies["@babel/core"]).toMatch(/^\^7\./);
    expect(pluginPkg.dependencies["@babel/preset-env"]).toMatch(/^\^7\./);
    expect(pluginPkg.dependencies["@babel/preset-typescript"]).toMatch(/^\^7\./);

    expect(pluginPkg.files).toEqual(
      expect.arrayContaining(["dist", "env.d.ts", "README.md", "LICENSE"])
    );
    expect(pluginPkg.files).not.toContain("src");
    expect(pluginPkg.files).not.toContain("test");
    expect(pluginPkg.exports["./env"]).toEqual({ types: "./env.d.ts" });

    const pluginTargets = new Set<string>([
      pluginPkg.main,
      pluginPkg.types,
      ...Object.values(pluginPkg.bin),
      ...collectExportTargets(pluginPkg.exports),
    ]);
    for (const relTarget of pluginTargets) {
      const fullPath = path.join(VITE_PLUGIN_DIR, relTarget);
      expect(fs.existsSync(fullPath), `Missing @rsg-web/vite-plugin target: ${relTarget}`).toBe(true);
    }

    const cliDist = fs.readFileSync(path.join(VITE_PLUGIN_DIR, "dist", "cli.js"), "utf8");
    expect(cliDist.startsWith("#!/usr/bin/env node\n") || cliDist.startsWith("#!/usr/bin/env node\r\n")).toBe(
      true
    );

    const envDts = fs.readFileSync(path.join(VITE_PLUGIN_DIR, "env.d.ts"), "utf8");
    expect(envDts).toContain('declare module "virtual:rsg-web/manifest"');
  });

  it("typechecks virtual:rsg-web/manifest in strict consumer projects via reference directive and tsconfig types without src/", () => {
    const consumerRoot = createTempDir();
    stagePublishedVitePlugin(consumerRoot);

    const refEntry = path.join(consumerRoot, "consumer-ref.ts");
    fs.writeFileSync(
      refEntry,
      [
        '/// <reference types="@rsg-web/vite-plugin/env" />',
        'import manifestDefault, { appInfo, manifest, parsed } from "virtual:rsg-web/manifest";',
        "",
        "export const rawMap: Record<string, string> = manifest;",
        "export const title: string | undefined = appInfo.title;",
        "export const subtitle: string | undefined = appInfo.subtitle;",
        "export const version: string | undefined = appInfo.version;",
        'export const preferred: "720p" | "1080p" | undefined = parsed?.preferredResolution;',
        "export const defaultTitle: string | undefined = manifestDefault.appInfo.title;",
        "export const defaultRaw: Record<string, string> = manifestDefault.manifest;",
        "export const defaultParsedVersion: string | undefined = manifestDefault.parsed?.version;",
        "",
      ].join("\n")
    );

    const bundlerDiagnostics = typecheckConsumer(consumerRoot, refEntry, {
      target: ts.ScriptTarget.ES2022,
      lib: ["lib.es2022.d.ts"],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      typeRoots: [path.join(consumerRoot, "node_modules", "@types")],
    });
    expect(
      bundlerDiagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))
    ).toEqual([]);

    // Also verify `compilerOptions.types: ["@rsg-web/vite-plugin/env"]` under NodeNext resolution.
    const tsconfigEntry = path.join(consumerRoot, "consumer-tsconfig.ts");
    fs.writeFileSync(
      tsconfigEntry,
      [
        'import { appInfo, manifest, parsed } from "virtual:rsg-web/manifest";',
        "",
        "export const resolved = {",
        "  title: appInfo.title,",
        "  version: parsed?.version,",
        "  rawKeys: Object.keys(manifest),",
        "};",
        "",
      ].join("\n")
    );

    const nodeNextDiagnostics = typecheckConsumer(consumerRoot, tsconfigEntry, {
      target: ts.ScriptTarget.ES2022,
      lib: ["lib.es2022.d.ts"],
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: ["@rsg-web/vite-plugin/env"],
    });
    expect(
      nodeNextDiagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))
    ).toEqual([]);

    // Negative check: mismatched assignment must fail typechecking (proving types are not `any`).
    const invalidEntry = path.join(consumerRoot, "consumer-invalid.ts");
    fs.writeFileSync(
      invalidEntry,
      [
        '/// <reference types="@rsg-web/vite-plugin/env" />',
        'import { appInfo } from "virtual:rsg-web/manifest";',
        "export const wrongType: number = appInfo.title;",
        "",
      ].join("\n")
    );

    const invalidDiagnostics = typecheckConsumer(consumerRoot, invalidEntry, {
      target: ts.ScriptTarget.ES2022,
      lib: ["lib.es2022.d.ts"],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      typeRoots: [path.join(consumerRoot, "node_modules", "@types")],
    });
    expect(invalidDiagnostics.some((d) => d.code === 2322)).toBe(true);
  }, 15_000);

  it("emits Node.js-compatible explicit .js relative ESM imports in dist/ and loads @rsg-web/core/hermes in native Node", () => {
    const findExtensionlessRelativeImports = (dir: string): string[] => {
      const bad: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          bad.push(...findExtensionlessRelativeImports(full));
        } else if (full.endsWith(".js")) {
          const text = fs.readFileSync(full, "utf8");
          for (const match of text.matchAll(/(?:from|import)\s+["'](\.\.?\/[^"']+)["']/g)) {
            if (!match[1].endsWith(".js") && !match[1].endsWith(".json")) {
              bad.push(`${path.relative(REPO_ROOT, full)} -> ${match[1]}`);
            }
          }
        }
      }
      return bad;
    };

    expect(findExtensionlessRelativeImports(path.join(CORE_DIR, "dist"))).toEqual([]);
    expect(findExtensionlessRelativeImports(path.join(VITE_PLUGIN_DIR, "dist"))).toEqual([]);

    const coreHermesUrl = pathToFileURL(path.join(CORE_DIR, "dist", "hermes", "index.js")).href;
    const out = execFileSync(
      process.execPath,
      [
        "-e",
        `import(${JSON.stringify(coreHermesUrl)}).then((m) => console.log(typeof m.generateHeadlessHermesHostPrelude))`,
      ],
      { encoding: "utf8" }
    ).trim();
    expect(out).toBe("function");
  });
});
