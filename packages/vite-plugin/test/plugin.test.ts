import path from "node:path";
import type { ConfigEnv, ResolvedConfig } from "vite";
import { describe, expect, it } from "vitest";

import { rsgWebPlugin } from "../src/index";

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

  it("stubs .xml and .brs imports with their component stem default export", () => {
    const plugin = rsgWebPlugin();
    const resolveId = plugin.resolveId as (source: string, importer?: string) => string | null;
    const load = plugin.load as (id: string) => string | null;

    const xmlId = resolveId("./FocusBoundaryBaseShim.xml", "/app/src/focus.tsx");
    expect(xmlId).toBeTruthy();
    expect(load(xmlId!)).toContain('export default "FocusBoundaryBaseShim"');

    const brsId = resolveId("./helper.brs", "/app/src/focus.tsx");
    expect(brsId).toBeTruthy();
    expect(load(brsId!)).toContain('export default "helper"');
  });

  it("resolves static pkg:/ imports against pkgRoot", () => {
    const pkgRoot = path.resolve("/virtual/pkg");
    const plugin = rsgWebPlugin({ pkgRoot });
    const configResolved = plugin.configResolved as (config: ResolvedConfig) => void;
    configResolved({ root: "/virtual", publicDir: "/virtual/public" } as ResolvedConfig);

    const resolveId = plugin.resolveId as (source: string, importer?: string) => string | null;
    const resolved = resolveId("pkg:/images/logo.png", "/virtual/src/App.tsx");
    expect(resolved).toBe(path.resolve(pkgRoot, "images/logo.png"));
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
    expect(devCfg.optimizeDeps.exclude).toContain("@roku-sdk/components");

    const prodCfg = configFn({}, { command: "build", mode: "production" });
    expect(prodCfg.define.__DEV__).toBe("false");
  });
});
