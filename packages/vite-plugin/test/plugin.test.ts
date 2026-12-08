import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ConfigEnv, ResolvedConfig } from "vite";
import { describe, expect, it } from "vitest";

import { readImageDimensions, rsgWebPlugin } from "../src/index";

describe("@rsg-web/vite-plugin", () => {
  it("compiles TSX with babel-preset-solid universal mode targeting @roku-sdk/solid", async () => {
    const plugin = rsgWebPlugin();
    const transform = plugin.transform as (
      code: string,
      id: string
    ) => Promise<{ code: string; map: unknown } | null>;

    const source = `
      export function Sample() {
        return <rectangle width={100} height={50} color="0xFF0000FF" />;
      }
    `;

    const result = await transform(source, "/workspace/src/Sample.tsx");
    expect(result).not.toBeNull();
    expect(result!.code).toContain("@roku-sdk/solid");
    expect(result!.code).not.toContain("solid-js/web");
    expect(result!.code).toContain("createElement");
  });

  it("keeps @rsg-web/core/shims ahead of Babel-injected @roku-sdk/solid imports", async () => {
    const plugin = rsgWebPlugin();
    const transform = plugin.transform as (
      code: string,
      id: string
    ) => Promise<{ code: string; map: unknown } | null>;

    const entrySource = `
      import "@rsg-web/core/shims";
      import { mountRsgApp } from "@rsg-web/core";
      export function boot(container: HTMLElement) {
        return mountRsgApp(() => <group />, { container });
      }
    `;

    const result = await transform(entrySource, "/workspace/src/main.tsx");
    expect(result).not.toBeNull();
    const shimsIdx = result!.code.indexOf("@rsg-web/core/shims");
    const solidIdx = result!.code.indexOf("@roku-sdk/solid");
    expect(shimsIdx).toBeGreaterThanOrEqual(0);
    expect(solidIdx).toBeGreaterThan(shimsIdx);
  });

  it("transforms raw TSX inside node_modules/@roku-sdk/* and skips unrelated node_modules", async () => {
    const plugin = rsgWebPlugin();
    const transform = plugin.transform as (
      code: string,
      id: string
    ) => Promise<{ code: string; map: unknown } | null>;

    const source = `export const Comp = () => <group />;`;

    const sdkResult = await transform(
      source,
      "/workspace/node_modules/@roku-sdk/components/src/group.tsx"
    );
    expect(sdkResult).not.toBeNull();
    expect(sdkResult!.code).toContain("@roku-sdk/solid");

    const thirdPartyResult = await transform(
      source,
      "/workspace/node_modules/some-other-lib/index.tsx"
    );
    expect(thirdPartyResult).toBeNull();
  });

  it("stubs .xml and .brs imports with their component stem default export", async () => {
    const plugin = rsgWebPlugin();
    const resolveId = plugin.resolveId as (
      source: string,
      importer?: string
    ) => Promise<string | null>;
    const load = plugin.load as (id: string) => string | null;

    const xmlId = await resolveId("./FocusBoundaryBaseShim.xml", "/app/src/focus.tsx");
    expect(xmlId).toBeTruthy();
    expect(load(xmlId!)).toContain('export default "FocusBoundaryBaseShim"');

    const brsId = await resolveId("./helper.brs", "/app/src/focus.tsx");
    expect(brsId).toBeTruthy();
    expect(load(brsId!)).toContain('export default "helper"');
  });

  it("wraps bare image imports into RSG { uri, dimensions } modules and resolves pkg:/ paths", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsg-img-test-"));
    try {
      // Minimal valid 24-byte PNG header declaring 64x32 dimensions.
      const pngHeader = Buffer.alloc(24);
      pngHeader.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
      pngHeader.writeUInt32BE(13, 8);
      pngHeader.write("IHDR", 12, "ascii");
      pngHeader.writeUInt32BE(64, 16);
      pngHeader.writeUInt32BE(32, 20);

      const imgDir = path.join(tmpDir, "images");
      fs.mkdirSync(imgDir, { recursive: true });
      const pngPath = path.join(imgDir, "badge.png");
      fs.writeFileSync(pngPath, pngHeader);

      expect(readImageDimensions(pngPath)).toEqual({ width: 64, height: 32 });

      const plugin = rsgWebPlugin({ pkgRoot: tmpDir });
      const configResolved = plugin.configResolved as (config: ResolvedConfig) => void;
      configResolved({ root: tmpDir, publicDir: tmpDir } as ResolvedConfig);

      const resolveId = plugin.resolveId as (
        source: string,
        importer?: string
      ) => Promise<string | null>;
      const load = plugin.load as (id: string) => string | null;

      const virtualId = await resolveId("pkg:/images/badge.png", path.join(tmpDir, "src/App.tsx"));
      expect(virtualId).toBe(`\0rsg-web-image:${pngPath}`);

      const code = load(virtualId!);
      expect(code).toContain("export const uri = assetUrl;");
      expect(code).toContain('"width":64,"height":32');
      expect(code).toContain("export default { uri, dimensions };");

      // Explicit ?url query bypasses the wrapper so Vite handles the raw URL asset.
      const rawUrlId = await resolveId(`${pngPath}?url`, path.join(tmpDir, "src/App.tsx"));
      expect(rawUrlId).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("defines __DEV__ and excludes @roku-sdk/* from optimizeDeps", () => {
    const plugin = rsgWebPlugin();
    const configFn = plugin.config as (
      config: Record<string, unknown>,
      env: ConfigEnv
    ) => {
      define: Record<string, string>;
      optimizeDeps: { exclude: string[] };
    };

    const devCfg = configFn({}, { command: "serve", mode: "development" });
    expect(devCfg.define.__DEV__).toBe("true");
    expect(devCfg.define.__SIGNAL__).toBe("false");
    expect(devCfg.optimizeDeps.exclude).toContain("@roku-sdk/components");
    expect(devCfg.optimizeDeps.exclude).toContain("@roku-sdk/text-layout");
    expect(devCfg.optimizeDeps.exclude).toContain("@roku-sdk/flex-grid");
    expect(devCfg.optimizeDeps.exclude).toContain("@roku-sdk/slideshow");

    const prodCfg = configFn({}, { command: "build", mode: "production" });
    expect(prodCfg.define.__DEV__).toBe("false");
  });
});
