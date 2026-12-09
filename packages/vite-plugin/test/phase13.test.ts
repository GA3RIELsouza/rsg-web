// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";

import { runCli } from "../src/cli";
import { rsgWebPlugin } from "../src/index";
import {
  formatInitCliHelp,
  formatScaffoldSummary,
  parseInitCliArgs,
  scaffoldRsgProject,
} from "../src/init";
import {
  assertCorePackageInstalled,
  createVirtualBootstrapCode,
  createVirtualPreviewHtml,
  discoverPkgRoot,
  formatCliHelp,
  parsePreviewCliArgs,
  resolvePreviewCssPaths,
  startPreviewServer,
  VIRTUAL_PREVIEW_ENTRY_URL,
} from "../src/preview";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const CORE_DIR = path.join(REPO_ROOT, "packages", "core");
const VITE_PLUGIN_DIR = path.join(REPO_ROOT, "packages", "vite-plugin");
const EXAMPLE_DIR = path.join(REPO_ROOT, "examples", "hello-rsg");

const tempDirs: string[] = [];

function createTempDir(prefix = "rsg-web-phase13-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe("Phase 13 — Custom Preview CSS (--css) & Consumer Scaffolding (rsg-web init)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("Custom Preview Stylesheets (--css)", () => {
    it("parses single and repeatable --css flags and validates missing values", () => {
      expect(parsePreviewCliArgs(["preview", "--css", "src/fonts.css"])).toMatchObject({
        command: "preview",
        css: ["src/fonts.css"],
      });

      expect(
        parsePreviewCliArgs([
          "preview",
          "--css",
          "styles/fonts.css",
          "--css=styles/theme.css",
          "--css",
          "../shared/reset.css",
        ])
      ).toMatchObject({
        command: "preview",
        css: ["styles/fonts.css", "styles/theme.css", "../shared/reset.css"],
      });

      expect(() => parsePreviewCliArgs(["preview", "--css"])).toThrow(/Missing value for --css/);
      expect(() => parsePreviewCliArgs(["preview", "--css="])).toThrow(/Missing value for --css/);

      const helpText = formatCliHelp();
      expect(helpText).toContain("--css <path>");
      expect(helpText).toContain("rsg-web init [options]");
    });

    it("resolves, deduplicates, and validates preview stylesheet paths", () => {
      const dir = createTempDir();
      fs.mkdirSync(path.join(dir, "styles"), { recursive: true });
      const fontsCss = path.join(dir, "styles", "fonts.css");
      const themeCss = path.join(dir, "styles", "theme.css");
      fs.writeFileSync(fontsCss, "@font-face { font-family: 'Demo'; src: local('Arial'); }\n");
      fs.writeFileSync(themeCss, "body { background: #101218; }\n");

      expect(resolvePreviewCssPaths(dir)).toEqual([]);
      expect(resolvePreviewCssPaths(dir, "styles/fonts.css")).toEqual([fontsCss]);
      expect(
        resolvePreviewCssPaths(dir, ["styles/fonts.css", "styles/theme.css", "./styles/fonts.css"])
      ).toEqual([fontsCss, themeCss]);

      expect(() => resolvePreviewCssPaths(dir, "styles/missing.css")).toThrow(
        /Preview stylesheet file not found/
      );
      expect(() => resolvePreviewCssPaths(dir, "styles")).toThrow(
        /Preview stylesheet file not found/
      );
      expect(() => resolvePreviewCssPaths(dir, "   ")).toThrow(/Invalid --css value/);
    });

    it("renders stylesheet links in virtual HTML and imports CSS after shims in bootstrap code", async () => {
      const html = createVirtualPreviewHtml("Styled Preview", [
        "/styles/fonts.css",
        "/styles/theme.css?v=1&x=2",
      ]);
      expect(html).toContain('<link rel="stylesheet" href="/styles/fonts.css" />');
      expect(html).toContain('<link rel="stylesheet" href="/styles/theme.css?v=1&amp;x=2" />');

      const cwd = path.resolve("/workspace/demo");
      const entryPath = path.join(cwd, "src", "App.tsx");
      const cssPath = path.join(cwd, "styles", "fonts.css");
      const code = createVirtualBootstrapCode({
        cwd,
        entryPath,
        cssPaths: [cssPath],
      });

      expect(code.trimStart().startsWith('import "@rsg-web/core/shims";')).toBe(true);
      expect(code).toContain('import "/styles/fonts.css";');

      const plugin = rsgWebPlugin();
      const transform = plugin.transform as (
        source: string,
        id: string
      ) => Promise<{ code: string; map: unknown } | null>;
      const transformed = await transform(code, "\0rsg-web-preview-entry.tsx");
      expect(transformed?.code).toBeTruthy();
      const shimsIdx = transformed!.code.indexOf("@rsg-web/core/shims");
      const cssIdx = transformed!.code.indexOf("/styles/fonts.css");
      const solidIdx = transformed!.code.indexOf("@roku-sdk/solid");
      expect(shimsIdx).toBeGreaterThanOrEqual(0);
      expect(cssIdx).toBeGreaterThan(shimsIdx);
      expect(solidIdx).toBeGreaterThan(shimsIdx);
      expect(transformed!.code).not.toContain("solid-js/web");
    });

    it("serves and transforms custom @font-face CSS (both inside and outside cwd) in startPreviewServer", async () => {
      const localCssRel = "node_modules/@fontsource/inter/400.css";
      const localCss = path.join(EXAMPLE_DIR, localCssRel);
      const externalDir = createTempDir("rsg-web-css-ext-");
      const externalCss = path.join(externalDir, "custom-fonts.css");
      fs.writeFileSync(
        externalCss,
        [
          "@font-face {",
          '  font-family: "CleanRoomSans";',
          "  font-style: normal;",
          "  font-weight: 400;",
          '  src: local("Sans");',
          "}",
          ":root { --rsg-preview-accent: #4c8dff; }",
          "",
        ].join("\n")
      );

      const started = await startPreviewServer({
        cwd: EXAMPLE_DIR,
        host: "127.0.0.1",
        port: 0,
        css: [localCssRel, externalCss],
        logLevel: "silent",
      });

      try {
        expect(started.cssPaths).toEqual([localCss, externalCss]);

        const entryTransformed = await started.server.transformRequest(VIRTUAL_PREVIEW_ENTRY_URL);
        expect(entryTransformed?.code).toBeTruthy();
        expect(entryTransformed!.code).toContain("400.css");
        expect(entryTransformed!.code).toContain("custom-fonts.css");
        const shimsIdx = entryTransformed!.code.indexOf("autoInstall");
        const solidIdx = entryTransformed!.code.indexOf("@roku-sdk/solid");
        expect(shimsIdx).toBeGreaterThanOrEqual(0);
        expect(solidIdx).toBeGreaterThan(shimsIdx);

        const localCssTransformed = await started.server.transformRequest(`/${localCssRel}`);
        expect(localCssTransformed?.code).toBeTruthy();
        expect(localCssTransformed!.code).toContain("Inter");

        const normalizedCss = externalCss.replace(/\\/g, "/");
        const fsCssUrl = normalizedCss.startsWith("/")
          ? `/@fs${normalizedCss}`
          : `/@fs/${normalizedCss}`;
        const cssTransformed = await started.server.transformRequest(fsCssUrl);
        expect(cssTransformed?.code).toBeTruthy();
        expect(cssTransformed!.code).toContain("CleanRoomSans");
        expect(cssTransformed!.code).toContain("--rsg-preview-accent");
      } finally {
        await started.close();
      }
    }, 15_000);
  });

  describe("Consumer Scaffolding (rsg-web init)", () => {
    it("parses init CLI arguments and rejects invalid flags or positional args", () => {
      expect(parseInitCliArgs(["init"])).toEqual({
        command: "init",
        playwright: false,
        dryRun: false,
        force: false,
        help: false,
      });

      expect(
        parseInitCliArgs([
          "init",
          "--entry",
          "src/Root.tsx",
          "--pkg-root=assets",
          "--playwright",
          "--dry-run",
          "--force",
        ])
      ).toEqual({
        command: "init",
        entry: "src/Root.tsx",
        pkgRoot: "assets",
        playwright: true,
        dryRun: true,
        force: true,
        help: false,
      });

      expect(parseInitCliArgs(["--entry=src/Main.tsx", "-h"])).toMatchObject({
        entry: "src/Main.tsx",
        help: true,
      });

      expect(formatInitCliHelp()).toContain("--playwright");
      expect(formatInitCliHelp()).toContain("--dry-run");
      expect(formatInitCliHelp()).toContain("--force");

      expect(() => parseInitCliArgs(["init", "--entry"])).toThrow(/Missing value for --entry/);
      expect(() => parseInitCliArgs(["init", "--entry="])).toThrow(/Missing value for --entry/);
      expect(() => parseInitCliArgs(["init", "--pkg-root"])).toThrow(
        /Missing value for --pkg-root/
      );
      expect(() => parseInitCliArgs(["init", "--bogus"])).toThrow(/Unknown option/);
      expect(() => parseInitCliArgs(["init", "extra-arg"])).toThrow(
        /Unexpected positional argument/
      );
    });

    it("supports --dry-run without writing any files and reports planned statuses accurately", () => {
      const dir = createTempDir();
      fs.writeFileSync(path.join(dir, "vite.config.ts"), "// existing config\n");

      const dryResult = scaffoldRsgProject({ cwd: dir, dryRun: true });
      expect(dryResult.entryImport).toBe("./App");
      expect(dryResult.entryExists).toBe(false);
      expect(dryResult.files.map((f) => [f.relativePath, f.status])).toEqual([
        ["vite.config.ts", "would-skip"],
        ["vitest.config.ts", "would-create"],
        ["preview.html", "would-create"],
        ["src/preview.tsx", "would-create"],
        ["src/rsg-web-env.d.ts", "would-create"],
      ]);
      // No new files created and existing file untouched.
      expect(fs.existsSync(path.join(dir, "vitest.config.ts"))).toBe(false);
      expect(fs.existsSync(path.join(dir, "src", "preview.tsx"))).toBe(false);
      expect(fs.readFileSync(path.join(dir, "vite.config.ts"), "utf8")).toBe(
        "// existing config\n"
      );

      const forceDryResult = scaffoldRsgProject({
        cwd: dir,
        dryRun: true,
        force: true,
        playwright: true,
      });
      expect(forceDryResult.files.map((f) => [f.relativePath, f.status])).toEqual([
        ["vite.config.ts", "would-overwrite"],
        ["vitest.config.ts", "would-create"],
        ["preview.html", "would-create"],
        ["src/preview.tsx", "would-create"],
        ["src/rsg-web-env.d.ts", "would-create"],
        ["playwright.config.ts", "would-create"],
        ["tests/visual/stage.spec.ts", "would-create"],
      ]);
      expect(fs.existsSync(path.join(dir, "playwright.config.ts"))).toBe(false);

      const summary = formatScaffoldSummary(forceDryResult, { dryRun: true, playwright: true });
      expect(summary).toContain("Dry run");
      expect(summary).toContain('"test:visual"');
    });

    it("scaffolds all 5 core files, respects non-destructive conflict safety, --force, and --playwright", async () => {
      const dir = createTempDir();
      fs.mkdirSync(path.join(dir, "src"), { recursive: true });
      fs.mkdirSync(path.join(dir, "public"), { recursive: true });
      fs.writeFileSync(
        path.join(dir, "src", "index.tsx"),
        "export default function Root() { return null; }\n"
      );

      const first = scaffoldRsgProject({ cwd: dir });
      expect(first.entryImport).toBe("./index");
      expect(first.entryExists).toBe(true);
      expect(first.pkgRootOption).toBe("public");
      expect(first.files.map((f) => [f.relativePath, f.status])).toEqual([
        ["vite.config.ts", "created"],
        ["vitest.config.ts", "created"],
        ["preview.html", "created"],
        ["src/preview.tsx", "created"],
        ["src/rsg-web-env.d.ts", "created"],
      ]);

      const viteConfig = fs.readFileSync(path.join(dir, "vite.config.ts"), "utf8");
      expect(viteConfig).toContain('pkgRoot: "public"');
      expect(viteConfig).toContain('previewHtml: "preview.html"');
      expect(viteConfig).toContain("loadTsconfigAliases(process.cwd())");
      expect(viteConfig).toContain("port: 5173");

      const vitestConfig = fs.readFileSync(path.join(dir, "vitest.config.ts"), "utf8");
      expect(vitestConfig).toContain("loadTsconfigAliases(process.cwd())");
      expect(vitestConfig).toContain('conditions: ["development", "browser"]');
      expect(vitestConfig).toContain('environment: "happy-dom"');
      expect(vitestConfig).toContain('setupFiles: ["@rsg-web/core/shims"]');
      expect(vitestConfig).toContain("inline: [/solid-js/, /@roku-sdk/, /@rsg-web\\/core/]");

      const previewHtml = fs.readFileSync(path.join(dir, "preview.html"), "utf8");
      expect(previewHtml).toContain('<div id="app"></div>');
      expect(previewHtml).toContain('src="/src/preview.tsx"');

      const envDts = fs.readFileSync(path.join(dir, "src", "rsg-web-env.d.ts"), "utf8");
      expect(envDts).toContain('/// <reference types="vite/client" />');
      expect(envDts).toContain('/// <reference types="@rsg-web/vite-plugin/env" />');

      const previewTsx = fs.readFileSync(path.join(dir, "src", "preview.tsx"), "utf8");
      expect(previewTsx.trimStart().startsWith('import "@rsg-web/core/shims";')).toBe(true);
      expect(previewTsx).toContain('import * as EntryModule from "./index";');
      expect(previewTsx).toContain('import { appInfo, manifest } from "virtual:rsg-web/manifest";');
      expect(previewTsx).toContain("createKeyboardFocusBridge(");
      expect(previewTsx).toContain("mountRsgAppWithHmr(");
      expect(previewTsx).toContain("hot: import.meta.hot");
      expect(previewTsx).toContain("onModalOpenChange:");
      expect(previewTsx).toContain("onLaunchParams:");
      expect(previewTsx).toContain("onInputParams:");
      expect(previewTsx).toContain("launchParams={launchParams()}");
      expect(previewTsx).toContain("inputParams={inputParams()}");

      // Compile scaffolded src/preview.tsx through rsgWebPlugin().transform (universal Solid JSX).
      const plugin = rsgWebPlugin();
      const transform = plugin.transform as (
        source: string,
        id: string
      ) => Promise<{ code: string; map: unknown } | null>;
      const transformed = await transform(previewTsx, path.join(dir, "src", "preview.tsx"));
      expect(transformed?.code).toBeTruthy();
      const shimsIdx = transformed!.code.indexOf("@rsg-web/core/shims");
      const solidIdx = transformed!.code.indexOf("@roku-sdk/solid");
      expect(shimsIdx).toBeGreaterThanOrEqual(0);
      expect(solidIdx).toBeGreaterThan(shimsIdx);
      expect(transformed!.code).not.toContain("solid-js/web");

      // Custom user edit must be preserved on re-run without --force.
      fs.writeFileSync(path.join(dir, "vite.config.ts"), "// custom user config\n");
      const second = scaffoldRsgProject({ cwd: dir });
      expect(second.files.every((f) => f.status === "skipped")).toBe(true);
      expect(fs.readFileSync(path.join(dir, "vite.config.ts"), "utf8")).toBe(
        "// custom user config\n"
      );

      // --force overwrites existing files and --playwright creates Playwright config + visual spec.
      const third = scaffoldRsgProject({ cwd: dir, force: true, playwright: true });
      expect(third.files.map((f) => [f.relativePath, f.status])).toEqual([
        ["vite.config.ts", "overwritten"],
        ["vitest.config.ts", "overwritten"],
        ["preview.html", "overwritten"],
        ["src/preview.tsx", "overwritten"],
        ["src/rsg-web-env.d.ts", "overwritten"],
        ["playwright.config.ts", "created"],
        ["tests/visual/stage.spec.ts", "created"],
      ]);

      const pwConfig = fs.readFileSync(path.join(dir, "playwright.config.ts"), "utf8");
      expect(pwConfig).toContain("viewport: { width: 1920, height: 1080 }");
      expect(pwConfig).toContain("http://127.0.0.1:4173");

      const pwSpec = fs.readFileSync(path.join(dir, "tests", "visual", "stage.spec.ts"), "utf8");
      expect(pwSpec).toContain('[data-rsg-stage="1920x1080"]');
      expect(pwSpec).toContain("toHaveScreenshot(");
    });

    it("dispatches `rsg-web init` cleanly via runCli and exits with expected codes", async () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      expect(await runCli(["init", "--help"])).toBe(0);
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("rsg-web init"));

      expect(await runCli(["init", "--unknown-flag"])).toBe(1);
      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("Unknown option"));

      const dir = createTempDir();
      expect(await runCli(["init", "--dry-run", "--playwright"], { cwd: dir })).toBe(0);
      expect(fs.existsSync(path.join(dir, "vite.config.ts"))).toBe(false);

      expect(await runCli(["init"], { cwd: dir })).toBe(0);
      expect(fs.existsSync(path.join(dir, "vite.config.ts"))).toBe(true);
      expect(fs.existsSync(path.join(dir, "src", "preview.tsx"))).toBe(true);

      // Re-running without --force still exits 0 and prints skipped notice.
      logSpy.mockClear();
      expect(await runCli(["init"], { cwd: dir })).toBe(0);
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("existing file(s) skipped"));
    });

    it("typechecks scaffolded src/rsg-web-env.d.ts + src/preview.tsx strictly against built package declarations", () => {
      const consumerRoot = createTempDir("rsg-web-init-tsc-");
      fs.mkdirSync(path.join(consumerRoot, "src"), { recursive: true });
      fs.writeFileSync(
        path.join(consumerRoot, "src", "App.tsx"),
        [
          'import type { RemoteKeyEvent } from "@roku-sdk/interfaces";',
          "",
          "export interface AppProps {",
          "  keyEvent: RemoteKeyEvent | null;",
          "  focusActive: boolean;",
          "  setHandledKeys: (keys: Record<string, boolean>) => void;",
          "  launchParams?: Record<string, string>;",
          "  inputParams?: Record<string, string> | null;",
          "}",
          "",
          "export function App(_props: AppProps) {",
          "  return <group />;",
          "}",
          "",
        ].join("\n")
      );

      scaffoldRsgProject({ cwd: consumerRoot });

      // Copy built @rsg-web/vite-plugin, @rsg-web/core, and vite client types into consumer node_modules
      // (avoiding OS symlink permission issues in restricted environments).
      const nm = path.join(consumerRoot, "node_modules");
      const rsgWebScope = path.join(nm, "@rsg-web");
      fs.mkdirSync(rsgWebScope, { recursive: true });

      const pluginTarget = path.join(rsgWebScope, "vite-plugin");
      fs.mkdirSync(pluginTarget, { recursive: true });
      fs.copyFileSync(
        path.join(VITE_PLUGIN_DIR, "package.json"),
        path.join(pluginTarget, "package.json")
      );
      fs.copyFileSync(path.join(VITE_PLUGIN_DIR, "env.d.ts"), path.join(pluginTarget, "env.d.ts"));
      fs.cpSync(path.join(VITE_PLUGIN_DIR, "dist"), path.join(pluginTarget, "dist"), {
        recursive: true,
      });

      const coreTarget = path.join(rsgWebScope, "core");
      fs.mkdirSync(coreTarget, { recursive: true });
      fs.copyFileSync(path.join(CORE_DIR, "package.json"), path.join(coreTarget, "package.json"));
      fs.cpSync(path.join(CORE_DIR, "dist"), path.join(coreTarget, "dist"), { recursive: true });

      const viteSource = path.join(VITE_PLUGIN_DIR, "node_modules", "vite");
      const viteTarget = path.join(nm, "vite");
      fs.mkdirSync(viteTarget, { recursive: true });
      fs.copyFileSync(path.join(viteSource, "package.json"), path.join(viteTarget, "package.json"));
      fs.copyFileSync(path.join(viteSource, "client.d.ts"), path.join(viteTarget, "client.d.ts"));
      fs.cpSync(path.join(viteSource, "types"), path.join(viteTarget, "types"), {
        recursive: true,
      });

      const compilerOptions: ts.CompilerOptions = {
        target: ts.ScriptTarget.ES2022,
        lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        jsx: ts.JsxEmit.Preserve,
        jsxImportSource: "@roku-sdk/solid",
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        typeRoots: [path.join(nm, "@types")],
      };

      const host = ts.createCompilerHost(compilerOptions);
      host.getCurrentDirectory = () => consumerRoot;
      const exampleContainingFile = path.join(EXAMPLE_DIR, "src", "main.tsx");
      host.resolveModuleNames = (moduleNames, containingFile) =>
        moduleNames.map((moduleName) => {
          const direct = ts.resolveModuleName(moduleName, containingFile, compilerOptions, host);
          if (direct.resolvedModule) {
            return direct.resolvedModule;
          }
          // Fall back to workspace example node_modules only for peer SDK packages.
          if (
            moduleName === "solid-js" ||
            moduleName.startsWith("solid-js/") ||
            moduleName.startsWith("@roku-sdk/")
          ) {
            return ts.resolveModuleName(moduleName, exampleContainingFile, compilerOptions, host)
              .resolvedModule;
          }
          return undefined;
        });

      const rootFiles = [
        path.join(consumerRoot, "src", "rsg-web-env.d.ts"),
        path.join(consumerRoot, "src", "preview.tsx"),
        path.join(EXAMPLE_DIR, "node_modules", "@roku-sdk", "interfaces", "global.d.ts"),
        path.join(EXAMPLE_DIR, "node_modules", "@roku-sdk", "rsg-ts", "src", "types", "sg-jsx.d.ts"),
      ];

      const program = ts.createProgram(rootFiles, compilerOptions, host);
      const diagnostics = ts.getPreEmitDiagnostics(program);
      expect(
        diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"))
      ).toEqual([]);
    }, 20_000);

    it("fails fast with an actionable install message when @rsg-web/core is missing", async () => {
      expect(assertCorePackageInstalled(EXAMPLE_DIR)).toContain("package.json");

      const missingCoreDir = createTempDir("rsg-web-no-core-");
      fs.mkdirSync(path.join(missingCoreDir, "src"), { recursive: true });
      fs.writeFileSync(
        path.join(missingCoreDir, "src", "App.tsx"),
        "export default function App() { return null; }\n"
      );

      expect(() => assertCorePackageInstalled(missingCoreDir)).toThrow(
        /Cannot resolve "@rsg-web\/core".*pnpm add -D @rsg-web\/core/
      );
      await expect(
        startPreviewServer({ cwd: missingCoreDir, port: 0, logLevel: "silent" })
      ).rejects.toThrow(/Cannot resolve "@rsg-web\/core"/);
    });

    it("rewrites GET / to previewHtml only when index.html is absent while preserving query strings", () => {
      const dir = createTempDir("rsg-web-preview-html-");
      fs.writeFileSync(path.join(dir, "preview.html"), "<!doctype html><div id='app'></div>\n");

      const plugin = rsgWebPlugin({ previewHtml: "preview.html" });
      const configResolved = plugin.configResolved as (config: unknown) => void;
      configResolved({ root: dir, publicDir: path.join(dir, "public") });

      const middlewares: Array<
        (req: { url?: string; method?: string }, res: unknown, next: () => void) => void
      > = [];
      const configureServer = plugin.configureServer as (server: unknown) => void;
      configureServer({
        config: { root: dir },
        middlewares: {
          use: (
            fn: (req: { url?: string; method?: string }, res: unknown, next: () => void) => void
          ) => {
            middlewares.push(fn);
          },
        },
      });
      expect(middlewares).toHaveLength(1);
      const middleware = middlewares[0];

      // Without index.html, GET / and GET /?scene=grid rewrite to /preview.html preserving query params.
      const rootReq = { url: "/", method: "GET" };
      let nextCalled = false;
      middleware(rootReq, {}, () => {
        nextCalled = true;
      });
      expect(nextCalled).toBe(true);
      expect(rootReq.url).toBe("/preview.html");

      const queryReq = { url: "/?scene=grid&contentId=42", method: "GET" };
      middleware(queryReq, {}, () => {});
      expect(queryReq.url).toBe("/preview.html?scene=grid&contentId=42");

      // Non-root routes and POST requests are left untouched.
      const assetReq = { url: "/src/preview.tsx", method: "GET" };
      middleware(assetReq, {}, () => {});
      expect(assetReq.url).toBe("/src/preview.tsx");

      const postReq = { url: "/", method: "POST" };
      middleware(postReq, {}, () => {});
      expect(postReq.url).toBe("/");

      // Once index.html exists, GET / is never hijacked.
      fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><h1>Existing</h1>\n");
      const existingIndexReq = { url: "/", method: "GET" };
      middleware(existingIndexReq, {}, () => {});
      expect(existingIndexReq.url).toBe("/");
    });

    it("auto-discovers pkg/ when public/ is absent and sets publicDir in scaffolded vite.config.ts", () => {
      const dir = createTempDir("rsg-web-pkg-dir-");
      fs.mkdirSync(path.join(dir, "pkg", "images"), { recursive: true });
      fs.mkdirSync(path.join(dir, "src"), { recursive: true });
      fs.writeFileSync(path.join(dir, "src", "App.tsx"), "export default function App() { return null; }\n");

      expect(discoverPkgRoot(dir)).toBe(path.join(dir, "pkg"));

      const scaffolded = scaffoldRsgProject({ cwd: dir });
      expect(scaffolded.pkgRootOption).toBe("pkg");
      const viteConfig = fs.readFileSync(path.join(dir, "vite.config.ts"), "utf8");
      expect(viteConfig).toContain('publicDir: "pkg"');
      expect(viteConfig).toContain('pkgRoot: "pkg"');

      // public/ still takes precedence over pkg/ when both exist.
      fs.mkdirSync(path.join(dir, "public"), { recursive: true });
      expect(discoverPkgRoot(dir)).toBe(path.join(dir, "public"));
    });
  });
});
