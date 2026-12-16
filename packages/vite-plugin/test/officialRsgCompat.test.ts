import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { afterEach, describe, expect, it } from "vitest";

import {
  generateHeadlessHermesHostPrelude,
  parseHeadlessHermesReport,
} from "@rsg-web/core/hermes";
import {
  discoverPreviewEntry,
  discoverRokuConfig,
  discoverRsgManifest,
  parseHermesCliArgs,
  resolveWildcardRsgImage,
  rsgWebPlugin,
} from "../src/index.js";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Official RSG 2.0 SDK compatibility (roku-config, wildcard images, CLI & Hermes)", () => {
  it("discovers app.entryPoint and manifestEntries from roku-config.ts and falls back to src/index.ts", () => {
    const dir = makeTempDir("rsg-roku-config-");
    fs.mkdirSync(path.join(dir, "src", "eager"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src", "eager", "index.ts"), "export {};\n", "utf8");
    fs.writeFileSync(
      path.join(dir, "roku-config.ts"),
      [
        "const configuration = {",
        "  app: {",
        '    entryPoint: "src/eager/index.ts",',
        "    manifestEntries: {",
        '      title: "Slideshow Demo",',
        "      major_version: 2,",
        "      minor_version: 1,",
        "      build_version: 0,",
        '      ui_resolutions: "hd",',
        '      mm_icon_focus_hd: "pkg:/images/icon-hd.png",',
        "    }",
        "  }",
        "};",
        "export default configuration;",
      ].join("\n"),
      "utf8"
    );

    const cfg = discoverRokuConfig(dir);
    expect(cfg?.entryPoint).toBe("src/eager/index.ts");
    expect(cfg?.manifestEntries.title).toBe("Slideshow Demo");
    expect(cfg?.manifestEntries.ui_resolutions).toBe("hd");
    expect(cfg?.manifestEntries.mm_icon_focus_hd).toBe("pkg:/images/icon-hd.png");

    expect(discoverPreviewEntry(dir)).toBe(path.join(dir, "src", "eager", "index.ts"));

    const manifest = discoverRsgManifest(dir);
    expect(manifest?.manifest.title).toBe("Slideshow Demo");
    expect(manifest?.manifest.version).toBe("2.1.0");
    expect(manifest?.manifest.preferredResolution).toBe("720p");

    // Fallback to src/index.ts when roku-config.ts is absent
    const fallbackDir = makeTempDir("rsg-index-ts-");
    fs.mkdirSync(path.join(fallbackDir, "src"), { recursive: true });
    fs.writeFileSync(path.join(fallbackDir, "src", "index.ts"), "export {};\n", "utf8");
    expect(discoverPreviewEntry(fallbackDir)).toBe(path.join(fallbackDir, "src", "index.ts"));
  });

  it("resolves Roku resolution-wildcard image imports (foo-*.webp & foo-*.9.png) to { uri, dimensions }", async () => {
    const dir = makeTempDir("rsg-wildcard-img-");
    const imgDir = path.join(dir, "src", "images");
    fs.mkdirSync(imgDir, { recursive: true });
    const fhdWebp = path.join(imgDir, "sc-logo-fhd.webp");
    const hdWebp = path.join(imgDir, "sc-logo-hd.webp");
    const fhdNine = path.join(imgDir, "focus-highlight-fhd.9.png");
    fs.writeFileSync(fhdWebp, Buffer.from("RIFF\x00\x00\x00\x00WEBP"));
    fs.writeFileSync(hdWebp, Buffer.from("RIFF\x00\x00\x00\x00WEBP"));
    fs.writeFileSync(fhdNine, Buffer.alloc(32));

    expect(resolveWildcardRsgImage(path.join(imgDir, "sc-logo-*.webp"), "1080p")).toBe(fhdWebp);
    expect(resolveWildcardRsgImage(path.join(imgDir, "sc-logo-*.webp"), "720p")).toBe(hdWebp);
    expect(resolveWildcardRsgImage(path.join(imgDir, "focus-highlight-*.9.png"), "1080p")).toBe(
      fhdNine
    );

    const plugin = rsgWebPlugin();
    const resolveId = plugin.resolveId as (
      this: Record<string, unknown>,
      source: string,
      importer?: string
    ) => Promise<string | null>;
    const load = plugin.load as (id: string) => string | null;

    const importer = path.join(dir, "src", "scene.tsx");
    const resolvedId = await resolveId.call({}, "./images/sc-logo-*.webp", importer);
    expect(resolvedId).toBe(`\0rsg-web-image:${fhdWebp}`);

    const loadedCode = load(resolvedId!);
    expect(loadedCode).toContain("export const uri = assetUrl;");
    expect(loadedCode).toContain("sc-logo-fhd.webp?url");
  });

  it("accepts --entry / -e flags on `rsg-web hermes check` and `run`", () => {
    expect(parseHermesCliArgs(["hermes", "check", "--entry", "src/index.ts"]).target).toBe(
      "src/index.ts"
    );
    expect(parseHermesCliArgs(["hermes", "run", "-e", "src/App.tsx"]).target).toBe("src/App.tsx");
    expect(parseHermesCliArgs(["hermes", "run", "--entry=src/main.ts"]).target).toBe("src/main.ts");
  });

  it("resolves interned component names, mounts declared components, and serves fetch('pkg:/manifest') in Hermes prelude", async () => {
    const printed: string[] = [];
    const prelude = generateHeadlessHermesHostPrelude({
      manifest: { title: "Hermes Manifest App", rsg_version: "2.0" },
    });
    const ctx = vm.createContext({
      print: (line: string) => printed.push(String(line)),
    });

    vm.runInContext(
      `${prelude}
      (function () {
        var nameRef = globalThis.roku.InternStringApi.internString("OfficialSampleApp");
        var extRef = globalThis.roku.InternStringApi.internString("Group");
        var fieldRef = globalThis.roku.InternStringApi.internString("title");
        globalThis.roku.ComponentDeclarationApi.declareComponent(nameRef, extRef);
        globalThis.roku.ComponentDeclarationApi.addStringField(nameRef, fieldRef, true, false);
        globalThis.roku.Setup.initApiObject({
          anchorNode: {
            createAnchorNode: function (nRef, aRef) {
              var group = globalThis.roku.TreeManipulationApi.createNode(aRef, globalThis.roku.InternStringApi.internString("group"));
              globalThis.roku.TreeManipulationApi.appendNode(aRef, aRef, group);
            }
          }
        });
        globalThis.__rsgHermesHost.mountDeclaredComponents();
        globalThis.__rsgHermesHost.runTest("pkg-manifest", function () {
          return globalThis.fetch("pkg:/manifest").then(function (res) {
            return res.text();
          }).then(function (txt) {
            globalThis.__rsgHermesHost.assert(txt.indexOf("title=Hermes Manifest App") !== -1, "manifest text missing");
          });
        });
      })();`,
      ctx
    );

    await vm.runInContext("__rsgHermesHost.waitForPending()", ctx);
    vm.runInContext("__rsgHermesHost.finalizeAndPrintReport()", ctx);

    const report = parseHeadlessHermesReport(printed.join("\n"));
    expect(report).not.toBeNull();
    expect(report!.ok).toBe(true);
    expect(report!.renderStats.declaredComponents).toEqual(["OfficialSampleApp"]);
    expect(report!.renderStats.nodeCount).toBe(2);
    expect(report!.tests).toHaveLength(1);
    expect(report!.tests[0]?.passed).toBe(true);
  });
});
