// @vitest-environment node
import { EventEmitter } from "node:events";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { runCli } from "../src/cli";
import { parseRsgManifest } from "../src/manifest";
import {
  createVirtualBootstrapCode,
  createVirtualPreviewHtml,
  discoverPkgRoot,
  discoverPreviewEntry,
  formatCliHelp,
  parsePreviewCliArgs,
  startPreviewServer,
  VIRTUAL_PREVIEW_ENTRY_URL,
} from "../src/preview";

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rsg-web-cli-test-"));
  tempDirs.push(dir);
  return dir;
}

describe("@rsg-web/vite-plugin zero-config preview CLI", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("parses preview CLI arguments and validates invalid flags/ports", () => {
    expect(parsePreviewCliArgs(["preview"])).toEqual({
      command: "preview",
      port: 5173,
      host: "localhost",
      ecp: false,
      corsProxy: false,
      open: false,
      help: false,
    });

    expect(
      parsePreviewCliArgs([
        "preview",
        "src/CustomApp.tsx",
        "--port",
        "6100",
        "--host",
        "127.0.0.1",
        "--pkg-root",
        "assets",
        "--ecp",
        "--cors-proxy",
        "--open",
      ])
    ).toEqual({
      command: "preview",
      entry: "src/CustomApp.tsx",
      port: 6100,
      host: "127.0.0.1",
      pkgRoot: "assets",
      ecp: true,
      corsProxy: true,
      open: true,
      help: false,
    });

    expect(
      parsePreviewCliArgs([
        "preview",
        "--entry=src/Root.tsx",
        "--port=0",
        "--host",
        "--resolution",
        "720p",
        "--title",
        "Custom TV App",
        "--ecp-port",
        "8060",
      ])
    ).toMatchObject({
      entry: "src/Root.tsx",
      port: 0,
      host: "0.0.0.0",
      resolution: "720p",
      title: "Custom TV App",
      ecp: true,
      ecpPort: 8060,
    });

    expect(
      parsePreviewCliArgs(["preview", "--resolution=1080p", "--title=InlineTitle", "--ecp-port=8061"])
    ).toMatchObject({
      resolution: "1080p",
      title: "InlineTitle",
      ecp: true,
      ecpPort: 8061,
    });

    const helpText = formatCliHelp();
    expect(helpText).toContain("--resolution <720p|1080p>");
    expect(helpText).toContain("--title <name>");
    expect(helpText).toContain("--ecp-port <number>");

    expect(parsePreviewCliArgs(["--help"]).help).toBe(true);
    expect(() => parsePreviewCliArgs(["preview", "--port", "not-a-number"])).toThrow(/Invalid --port/);
    expect(() => parsePreviewCliArgs(["preview", "--ecp-port", "99999"])).toThrow(/Invalid --ecp-port/);
    expect(() => parsePreviewCliArgs(["preview", "--resolution", "4k"])).toThrow(/Invalid --resolution/);
    expect(() => parsePreviewCliArgs(["preview", "--title"])).toThrow(/Missing value for --title/);
    expect(() => parsePreviewCliArgs(["preview", "--unknown"])).toThrow(/Unknown option/);
    expect(() => parsePreviewCliArgs(["bogus"])).toThrow(/Unknown command/);
  });

  it("auto-discovers entry files and pkg:/ roots in consumer repositories", () => {
    const emptyDir = createTempDir();
    expect(() => discoverPreviewEntry(emptyDir)).toThrow(/Could not auto-discover/);
    expect(discoverPkgRoot(emptyDir)).toBe(emptyDir);

    const projectDir = createTempDir();
    fs.mkdirSync(path.join(projectDir, "src"), { recursive: true });
    fs.mkdirSync(path.join(projectDir, "public"), { recursive: true });
    const appPath = path.join(projectDir, "src", "App.tsx");
    fs.writeFileSync(appPath, "export function App() { return null; }\n");

    expect(discoverPreviewEntry(projectDir)).toBe(appPath);
    expect(discoverPkgRoot(projectDir)).toBe(path.join(projectDir, "public"));

    // src/index.tsx takes precedence over src/App.tsx.
    const indexPath = path.join(projectDir, "src", "index.tsx");
    fs.writeFileSync(indexPath, "export default function Root() { return null; }\n");
    expect(discoverPreviewEntry(projectDir)).toBe(indexPath);

    // Explicit --entry and --pkg-root override auto-discovery.
    expect(discoverPreviewEntry(projectDir, "src/App.tsx")).toBe(appPath);
    expect(discoverPkgRoot(projectDir, "custom-pkg")).toBe(path.join(projectDir, "custom-pkg"));
    expect(() => discoverPreviewEntry(projectDir, "src/Missing.tsx")).toThrow(/not found/);
  });

  it("generates virtual HTML and bootstrap TSX honoring shims load order, ECP, and CORS proxy flags", () => {
    const html = createVirtualPreviewHtml("Test Preview");
    expect(html).toContain("<title>Test Preview</title>");
    expect(html).toContain('<div id="app"></div>');
    expect(html).toContain(`src="${VIRTUAL_PREVIEW_ENTRY_URL}"`);

    const cwd = path.resolve("/workspace/demo");
    const entryPath = path.join(cwd, "src", "App.tsx");

    const plainCode = createVirtualBootstrapCode({ cwd, entryPath });
    expect(plainCode.trimStart().startsWith('import "@rsg-web/core/shims";')).toBe(true);
    expect(plainCode).toContain('import * as EntryModule from "/src/App.tsx";');
    expect(plainCode).toContain("mountRsgApp(");
    expect(plainCode).toContain("createKeyboardFocusBridge(");
    expect(plainCode).not.toContain("attachEcpBridge");
    expect(plainCode).not.toContain("installCorsProxyFetch");

    const manifest = parseRsgManifest(
      "title=Manifest Demo\nsubtitle=Preview\nmajor_version=2\nminor_version=3\nbuild_version=4\nui_resolutions=hd\ncustom_key=abc\n"
    );

    const fullCode = createVirtualBootstrapCode({
      cwd,
      entryPath,
      ecp: true,
      corsProxy: true,
      title: "CLI Title Override",
      manifest,
    });
    expect(fullCode).toContain("installCorsProxyFetch");
    expect(fullCode).toContain("attachEcpBridge");
    expect(fullCode).toContain("svgScreenshotFallback: true");
    // Inferred 720p stage from manifest `ui_resolutions=hd` + manifest/title runtime wiring
    expect(fullCode).toContain('"width":1280,"height":720');
    expect(fullCode).toContain('"custom_key":"abc"');
    expect(fullCode).toContain('"title":"CLI Title Override"');
    expect(fullCode).toContain('"version":"2.3.4"');
    // Deep-link & input end-to-end wiring
    expect(fullCode).toContain("launchParams={launchParams()}");
    expect(fullCode).toContain("inputParams={inputParams()}");
    expect(fullCode).toContain("dispatchRuntimeInput(params)");
    expect(fullCode).toContain("dispatchRuntimeLaunchParams(params)");
    // Stateful HMR remounting with HUD state preservation
    expect(fullCode).toContain("captureHudState(mounted)");
    expect(fullCode).toContain("applyHudStateToMountOptions");
    expect(fullCode).toContain("hot.accept(");
    expect(fullCode).toContain("hot.dispose(");
  });

  it("exits cleanly on --help via runCli", async () => {
    const code = await runCli(["--help"]);
    expect(code).toBe(0);
    const badCode = await runCli(["--nope"]);
    expect(badCode).toBe(1);
  });

async function invokeMiddleware(
  handler: (req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void) => void,
  url: string,
  method = "GET"
): Promise<{ statusCode: number; body: string }> {
  const req = Object.assign(new EventEmitter(), {
    url,
    method,
    headers: { host: "127.0.0.1" },
    socket: { remoteAddress: "127.0.0.1" },
  }) as unknown as IncomingMessage;

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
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
      setHeader: () => rawRes,
      getHeader: () => undefined,
      write: (chunk: string | Buffer) => {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
        return true;
      },
      end: (chunk?: string | Buffer) => {
        if (chunk) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
        }
        resolve({ statusCode, body: Buffer.concat(chunks).toString("utf8") });
        return rawRes;
      },
    });
    handler(req, rawRes as unknown as ServerResponse, (err) => {
      if (err) {
        reject(err);
      } else {
        resolve({ statusCode: 404, body: "" });
      }
    });
  });
}

  it("smoke-starts and closes the preview server against examples/hello-rsg with ECP enabled", async () => {
    const exampleDir = path.resolve(process.cwd(), "examples/hello-rsg");
    const started = await startPreviewServer({
      cwd: exampleDir,
      host: "127.0.0.1",
      port: 0,
      ecp: true,
      logLevel: "silent",
    });

    try {
      expect(started.entryPath).toBe(path.join(exampleDir, "src", "App.tsx"));
      expect(started.pkgRoot).toBe(path.join(exampleDir, "public"));
      expect(started.port).toBeGreaterThan(0);

      // Virtual HTML is served at / through Vite's middleware stack.
      const htmlRes = await invokeMiddleware(started.server.middlewares, "/");
      expect(htmlRes.statusCode).toBe(200);
      expect(htmlRes.body).toContain(VIRTUAL_PREVIEW_ENTRY_URL);

      // Virtual TSX entry compiles through universal Solid JSX transform and hoists shims first.
      const transformed = await started.server.transformRequest(VIRTUAL_PREVIEW_ENTRY_URL);
      expect(transformed?.code).toBeTruthy();
      const shimsIdx = transformed!.code.indexOf("autoInstall");
      const solidIdx = transformed!.code.indexOf("@roku-sdk/solid");
      expect(shimsIdx).toBeGreaterThanOrEqual(0);
      expect(solidIdx).toBeGreaterThan(shimsIdx);
      expect(transformed!.code).toContain("attachEcpBridge");

      // ECP endpoint is live and returns 503 when no browser tab is attached yet.
      const ecpRes = await invokeMiddleware(started.server.middlewares, "/query/device-info");
      expect(ecpRes.statusCode).toBe(503);
    } finally {
      await started.close();
    }
  }, 15_000);
});
