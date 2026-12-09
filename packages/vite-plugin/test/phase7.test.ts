// @vitest-environment node
import { EventEmitter } from "node:events";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { attachEcpBridge, type EcpHostLike, type EcpRelayCommand } from "../src/client";
import { createEcpMiddleware, startDedicatedEcpServer } from "../src/ecp";
import { rsgWebPlugin, VIRTUAL_MANIFEST_ID } from "../src/index";
import {
  discoverRsgManifest,
  parseRsgManifest,
  resolveManifestIconPath,
} from "../src/manifest";
import { startPreviewServer } from "../src/preview";
import {
  loadTsconfigAliases,
  stripJsonCommentsAndTrailingCommas,
} from "../src/tsconfigPaths";

const SAMPLE_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rsg-web-phase7-"));
  tempDirs.push(dir);
  return dir;
}

function invokeServerHandler(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
  options: {
    url: string;
    method?: string;
    body?: string;
    remoteAddress?: string;
  }
): Promise<{ statusCode: number; headers: Record<string, string>; body: Buffer }> {
  const req = Object.assign(new EventEmitter(), {
    url: options.url,
    method: options.method ?? "GET",
    headers: { host: "127.0.0.1" },
    socket: { remoteAddress: options.remoteAddress ?? "127.0.0.1" },
    async *[Symbol.asyncIterator]() {
      if (options.body) {
        yield Buffer.from(options.body, "utf8");
      }
    },
  }) as unknown as IncomingMessage;

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    const headers: Record<string, string> = {};
    let statusCode = 200;
    const rawRes = new EventEmitter();
    Object.defineProperties(rawRes, {
      statusCode: {
        get: () => statusCode,
        set: (code: number) => {
          statusCode = code;
        },
        enumerable: true,
      },
    });
    Object.assign(rawRes, {
      setHeader: (name: string, value: string | number | readonly string[]) => {
        headers[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value);
        return rawRes;
      },
      getHeader: (name: string) => headers[name.toLowerCase()],
      write: (chunk: string | Buffer) => {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
        return true;
      },
      end: (chunk?: string | Buffer) => {
        if (chunk) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
        }
        resolve({ statusCode, headers, body: Buffer.concat(chunks) });
        return rawRes;
      },
    });
    handler(req, rawRes as unknown as ServerResponse);
  });
}

describe("Phase 7 — Manifest Parsing, tsconfig Aliases & Dedicated Localhost ECP Server", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("parses RSG manifest files with comments, whitespace, versions, ui_resolutions, icons, and custom keys", () => {
    const parsed = parseRsgManifest(
      [
        "\uFEFF# Sample RSG manifest",
        "title = Streamer Demo",
        "subtitle=Local Preview Channel",
        "major_version=2",
        "minor_version=5",
        "build_version=109",
        "ui_resolutions = hd, fhd",
        "mm_icon_focus_hd=pkg:/images/icon_hd.png",
        "mm_icon_focus_fhd=pkg:/images/icon_fhd.png",
        "api_base_url=https://api.example.invalid/v1?mode=dev&lang=en",
        "malformed_line_without_equals",
        "",
      ].join("\r\n")
    );

    expect(parsed.title).toBe("Streamer Demo");
    expect(parsed.subtitle).toBe("Local Preview Channel");
    expect(parsed.majorVersion).toBe("2");
    expect(parsed.minorVersion).toBe("5");
    expect(parsed.buildVersion).toBe("109");
    expect(parsed.version).toBe("2.5.109");
    expect(parsed.uiResolutions).toEqual(["hd", "fhd"]);
    expect(parsed.preferredResolution).toBe("1080p");
    expect(parsed.iconFocusHd).toBe("pkg:/images/icon_hd.png");
    expect(parsed.iconFocusFhd).toBe("pkg:/images/icon_fhd.png");
    expect(parsed.raw.api_base_url).toBe("https://api.example.invalid/v1?mode=dev&lang=en");
    expect(parsed.raw.malformed_line_without_equals).toBeUndefined();

    // HD-only manifest infers 720p resolution.
    const hdOnly = parseRsgManifest("title=HD App\nui_resolutions=hd\nmajor_version=1\n");
    expect(hdOnly.preferredResolution).toBe("720p");
    expect(hdOnly.version).toBe("1.0.0");
  });

  it("discovers manifest files, resolves mm_icon_focus_fhd/hd safely, and exposes virtual:rsg-web/manifest in rsgWebPlugin", async () => {
    const dir = createTempDir();
    expect(discoverRsgManifest(dir)).toBeNull();
    expect(() => discoverRsgManifest(dir, "missing-manifest")).toThrow(/not found/);

    fs.mkdirSync(path.join(dir, "public", "images"), { recursive: true });
    const fhdIconPath = path.join(dir, "public", "images", "focus_fhd.png");
    const hdIconPath = path.join(dir, "public", "images", "focus_hd.png");
    fs.writeFileSync(fhdIconPath, SAMPLE_PNG_BYTES);
    fs.writeFileSync(hdIconPath, SAMPLE_PNG_BYTES);
    fs.writeFileSync(
      path.join(dir, "manifest"),
      [
        "title=Catalog App",
        "subtitle=Nightly",
        "major_version=3",
        "minor_version=1",
        "build_version=4",
        "mm_icon_focus_hd=pkg:/images/focus_hd.png",
        "mm_icon_focus_fhd=pkg:/images/focus_fhd.png",
        "feature_tier=plus",
      ].join("\n")
    );

    const discovered = discoverRsgManifest(dir);
    expect(discovered).not.toBeNull();
    expect(discovered!.manifest.title).toBe("Catalog App");
    expect(discovered!.manifest.version).toBe("3.1.4");
    expect(
      resolveManifestIconPath(discovered!.manifest, path.join(dir, "public"), dir)
    ).toBe(fhdIconPath);

    // Falls back to HD icon if FHD is absent, and blocks directory traversal.
    fs.unlinkSync(fhdIconPath);
    expect(
      resolveManifestIconPath(discovered!.manifest, path.join(dir, "public"), dir)
    ).toBe(hdIconPath);
    expect(
      resolveManifestIconPath(
        parseRsgManifest("mm_icon_focus_fhd=pkg:/../../etc/passwd"),
        path.join(dir, "public"),
        dir
      )
    ).toBeNull();

    // Verify rsgWebPlugin resolves and loads `virtual:rsg-web/manifest`.
    const plugin = rsgWebPlugin();
    const configResolved = plugin.configResolved as (config: unknown) => void;
    configResolved({ root: dir, publicDir: path.join(dir, "public") });

    const resolveId = plugin.resolveId as (source: string) => Promise<string | null>;
    const load = plugin.load as (id: string) => string | null;
    const resolvedId = await resolveId(VIRTUAL_MANIFEST_ID);
    expect(resolvedId).toBe("\0rsg-web-manifest");
    const moduleCode = load(resolvedId!);
    expect(moduleCode).toContain('"Catalog App"');
    expect(moduleCode).toContain('"3.1.4"');
    expect(moduleCode).toContain('"feature_tier":"plus"');
  });

  it("parses JSONC tsconfig.json with extends, baseUrl, and paths into Vite resolve.alias entries", () => {
    const dir = createTempDir();
    expect(loadTsconfigAliases(dir)).toEqual([]);

    const stripped = stripJsonCommentsAndTrailingCommas(`{
      // single-line comment
      "url": "https://example.com/a//b", /* block comment */
      "items": [1, 2,],
    }`);
    expect(JSON.parse(stripped)).toEqual({
      url: "https://example.com/a//b",
      items: [1, 2],
    });

    fs.mkdirSync(path.join(dir, "src", "components"), { recursive: true });
    fs.mkdirSync(path.join(dir, "shared"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "tsconfig.base.json"),
      `{
        // Base config with trailing commas
        "compilerOptions": {
          "baseUrl": ".",
          "paths": {
            "@shared/*": ["shared/*"],
            "@/*": ["legacy/*"],
          },
        },
      }`
    );
    fs.writeFileSync(
      path.join(dir, "tsconfig.json"),
      `{
        "extends": "./tsconfig.base.json",
        "compilerOptions": {
          /* Override @/* and add exact alias */
          "paths": {
            "@/*": ["src/*"],
            "@config": ["src/config.ts"],
          }
        }
      }`
    );

    const aliases = loadTsconfigAliases(dir);
    const applyAliases = (spec: string): string => {
      for (const entry of aliases) {
        if (entry.find instanceof RegExp && entry.find.test(spec)) {
          return spec.replace(entry.find, entry.replacement);
        }
      }
      return spec;
    };

    expect(applyAliases("@config")).toBe(path.join(dir, "src", "config.ts").replace(/\\/g, "/"));
    expect(applyAliases("@/components/Card")).toBe(
      path.join(dir, "src", "components", "Card").replace(/\\/g, "/")
    );
    expect(applyAliases("@shared/theme")).toBe(
      path.join(dir, "shared", "theme").replace(/\\/g, "/")
    );
    // baseUrl subdirectory resolution for `src/*` without explicit path entry
    expect(applyAliases("src/components/Card")).toBe(
      path.join(dir, "src", "components", "Card").replace(/\\/g, "/")
    );
    // Bare npm package specifiers are not rewritten
    expect(applyAliases("@roku-sdk/solid")).toBe("@roku-sdk/solid");

    // Malformed tsconfig fails gracefully instead of throwing.
    const badDir = createTempDir();
    fs.writeFileSync(path.join(badDir, "tsconfig.json"), "{ invalid json");
    expect(loadTsconfigAliases(badDir)).toEqual([]);
  });

  it("shares one ECP middleware across Vite and a strictly 127.0.0.1 dedicated ECP port and serves manifest icon", async () => {
    const dir = createTempDir();
    fs.mkdirSync(path.join(dir, "public", "images"), { recursive: true });
    const iconPath = path.join(dir, "public", "images", "app_icon.png");
    fs.writeFileSync(iconPath, SAMPLE_PNG_BYTES);

    const middleware = createEcpMiddleware({ appIconPath: iconPath });
    const dedicated = await startDedicatedEcpServer(middleware, 0);

    try {
      expect(dedicated.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(dedicated.port).toBeGreaterThan(0);
      const addr = dedicated.server.address();
      expect(typeof addr).toBe("object");
      expect((addr as { address: string }).address).toBe("127.0.0.1");

      const dispatchToDedicated = (
        url: string,
        method = "GET",
        body?: string,
        remoteAddress = "127.0.0.1"
      ) =>
        invokeServerHandler(
          (req, res) => {
            dedicated.server.emit("request", req, res);
          },
          { url, method, body, remoteAddress }
        );

      // Connect a simulated browser tab via the middleware's SSE relay.
      const host: EcpHostLike = {
        rootNode: { tag: "anchor", props: {}, children: [] },
      };
      const bridge = attachEcpBridge({
        host,
        stage: { stage: { style: { backgroundColor: "#000000" } }, width: 1280, height: 720 },
        getAppInfo: () => ({ id: "dev", title: "Manifest Channel", version: "2.1.0" }),
        EventSource: undefined,
      });

      const sseReq = Object.assign(new EventEmitter(), {
        url: "/__rsg_ecp/events",
        method: "GET",
        headers: { host: "127.0.0.1" },
        socket: { remoteAddress: "127.0.0.1" },
      }) as unknown as IncomingMessage;

      const sseRes = Object.assign(new EventEmitter(), {
        statusCode: 200,
        setHeader: () => sseRes,
        write: (chunk: string | Buffer) => {
          const text = chunk.toString();
          const dataLine = text
            .split("\n")
            .find((line) => line.startsWith("data: "));
          if (text.includes("event: command") && dataLine) {
            const cmd = JSON.parse(dataLine.slice("data: ".length)) as EcpRelayCommand;
            void bridge.handleCommand(cmd).then((reply) => {
              void dispatchToDedicated("/__rsg_ecp/reply", "POST", JSON.stringify(reply));
            });
          }
          return true;
        },
        end: () => sseRes,
      }) as unknown as ServerResponse;

      // Connect via Vite's middleware, then issue ECP queries against the dedicated server to prove shared state.
      middleware(sseReq, sseRes, () => {});
      expect(middleware.getConnectedClientCount()).toBe(1);

      const appRes = await dispatchToDedicated("/query/active-app");
      expect(appRes.statusCode).toBe(200);
      expect(appRes.headers["content-type"]).toBe('text/xml; charset="utf-8"');
      const appXml = appRes.body.toString("utf8");
      expect(appXml).toContain('version="2.1.0"');
      expect(appXml).toContain(">Manifest Channel</app>");

      // Query /query/icon/dev returns the real manifest PNG bytes.
      const iconRes = await dispatchToDedicated("/query/icon/dev");
      expect(iconRes.statusCode).toBe(200);
      expect(iconRes.headers["content-type"]).toBe("image/png");
      expect(iconRes.body.equals(SAMPLE_PNG_BYTES)).toBe(true);

      // Unknown appId returns 404 empty body; non-loopback returns 403.
      const missingIconRes = await dispatchToDedicated("/query/icon/other");
      expect(missingIconRes.statusCode).toBe(404);
      expect(missingIconRes.body.length).toBe(0);

      const remoteRes = await dispatchToDedicated("/query/active-app", "GET", undefined, "203.0.113.10");
      expect(remoteRes.statusCode).toBe(403);

      // Unmatched paths on the dedicated server return 404 instead of SPA fallback.
      const unknownRes = await dispatchToDedicated("/not-an-ecp-route");
      expect(unknownRes.statusCode).toBe(404);

      bridge.disconnect();
    } finally {
      middleware.close();
      await dedicated.close();
    }
  });

  it("boots startPreviewServer with manifest discovery, tsconfig paths, --resolution/--title, and --ecp-port", async () => {
    const projectDir = createTempDir();
    fs.mkdirSync(path.join(projectDir, "src", "utils"), { recursive: true });
    fs.mkdirSync(path.join(projectDir, "public", "images"), { recursive: true });

    fs.writeFileSync(
      path.join(projectDir, "manifest"),
      [
        "title=Repo Channel",
        "subtitle=Preview Build",
        "major_version=4",
        "minor_version=2",
        "build_version=0",
        "ui_resolutions=hd",
        "mm_icon_focus_hd=pkg:/images/icon.png",
      ].join("\n")
    );
    fs.writeFileSync(path.join(projectDir, "public", "images", "icon.png"), SAMPLE_PNG_BYTES);
    fs.writeFileSync(
      path.join(projectDir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
          paths: {
            "@/*": ["src/*"],
          },
        },
      })
    );
    fs.writeFileSync(
      path.join(projectDir, "src", "utils", "greeting.ts"),
      `export const GREETING = "Aliased Banner";\n`
    );
    fs.writeFileSync(
      path.join(projectDir, "src", "App.tsx"),
      `import { GREETING } from "@/utils/greeting";\nexport default function App() { return GREETING; }\n`
    );

    const started = await startPreviewServer({
      cwd: projectDir,
      host: "127.0.0.1",
      port: 0,
      ecpPort: 0,
      checkCorePackage: false,
      logLevel: "silent",
    });

    try {
      expect(started.resolution).toBe("720p");
      expect(started.title).toBe("Repo Channel");
      expect(started.manifest?.version).toBe("4.2.0");
      expect(started.ecpUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(started.ecpPort).toBeGreaterThan(0);

      // Verify `@/utils/greeting` alias resolves cleanly inside Vite without any vite.config.ts.
      const resolvedAlias = await started.server.pluginContainer.resolveId(
        "@/utils/greeting",
        path.join(projectDir, "src", "App.tsx")
      );
      expect(resolvedAlias?.id.replace(/\\/g, "/")).toBe(
        path.join(projectDir, "src", "utils", "greeting.ts").replace(/\\/g, "/")
      );

      const appTransformed = await started.server.transformRequest("/src/App.tsx");
      expect(appTransformed?.code).toBeTruthy();
      expect(appTransformed!.code).toContain("greeting.ts");

      // Virtual HTML uses manifest title, and ECP middleware returns 503 when disconnected.
      const htmlRes = await invokeServerHandler(
        (req, res) => started.server.middlewares(req, res),
        { url: "/" }
      );
      expect(htmlRes.statusCode).toBe(200);
      expect(htmlRes.body.toString("utf8")).toContain("<title>Repo Channel</title>");

      const ecpRes = await invokeServerHandler(
        (req, res) => started.server.middlewares(req, res),
        { url: "/query/device-info" }
      );
      expect(ecpRes.statusCode).toBe(503);
    } finally {
      await started.close();
    }
  });
});
