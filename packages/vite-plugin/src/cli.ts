#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  checkHermesBytecode,
  formatHermesCheckSummary,
  formatHermesCliHelp,
  formatHermesRunSummary,
  parseHermesCliArgs,
  resolveHermesTarget,
  runHermesSmoke,
} from "./hermes.js";
import {
  formatInitCliHelp,
  formatScaffoldSummary,
  parseInitCliArgs,
  scaffoldRsgProject,
} from "./init.js";
import {
  formatCliHelp,
  parsePreviewCliArgs,
  startPreviewServer,
} from "./preview.js";

export interface RunCliOptions {
  cwd?: string;
}

export async function runCli(
  argv = process.argv.slice(2),
  options: RunCliOptions = {}
): Promise<number> {
  const cwd = options.cwd ? path.resolve(options.cwd) : process.cwd();

  if (argv[0] === "hermes") {
    let parsedHermes;
    try {
      parsedHermes = parseHermesCliArgs(argv);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[rsg-web] ${message}`);
      return 1;
    }

    if (parsedHermes.help || parsedHermes.subcommand === "help") {
      console.log(formatHermesCliHelp());
      return 0;
    }

    try {
      const resolved = resolveHermesTarget(cwd, parsedHermes.target);
      if (parsedHermes.subcommand === "check") {
        const result = await checkHermesBytecode({
          cwd,
          ...(resolved.kind === "bundle"
            ? { bundlePath: resolved.filePath }
            : { entry: resolved.filePath }),
          pkgRoot: parsedHermes.pkgRoot,
          hermescPath: parsedHermes.hermescPath,
          outputPath: parsedHermes.outputPath,
          optimize: parsedHermes.optimize,
          timeoutMs: parsedHermes.timeoutMs,
        });
        if (parsedHermes.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          console.log(formatHermesCheckSummary(result));
        }
        return result.ok ? 0 : 1;
      }

      const result = await runHermesSmoke({
        cwd,
        ...(resolved.kind === "bundle"
          ? { bundlePath: resolved.filePath }
          : { entry: resolved.filePath }),
        mode: parsedHermes.mode,
        pkgRoot: parsedHermes.pkgRoot,
        hermesPath: parsedHermes.hermesPath,
        hermescPath: parsedHermes.hermescPath,
        compileBytecode: parsedHermes.compileBytecode,
        host: { strictGlobals: parsedHermes.strictGlobals },
        timeoutMs: parsedHermes.timeoutMs,
      });
      if (parsedHermes.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(formatHermesRunSummary(result));
      }
      return result.ok ? 0 : 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[rsg-web hermes] ${message}`);
      return 1;
    }
  }

  if (argv[0] === "init") {
    let parsedInit;
    try {
      parsedInit = parseInitCliArgs(argv);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[rsg-web] ${message}`);
      return 1;
    }

    if (parsedInit.help) {
      console.log(formatInitCliHelp());
      return 0;
    }

    try {
      const scaffolded = scaffoldRsgProject({
        cwd,
        entry: parsedInit.entry,
        pkgRoot: parsedInit.pkgRoot,
        playwright: parsedInit.playwright,
        dryRun: parsedInit.dryRun,
        force: parsedInit.force,
      });
      console.log(
        formatScaffoldSummary(scaffolded, {
          dryRun: parsedInit.dryRun,
          playwright: parsedInit.playwright,
        })
      );
      return 0;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[rsg-web] Failed to scaffold project: ${message}`);
      return 1;
    }
  }

  let parsed;
  try {
    parsed = parsePreviewCliArgs(argv);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[rsg-web] ${message}`);
    return 1;
  }

  if (parsed.help || parsed.command === "help") {
    console.log(formatCliHelp());
    return 0;
  }

  try {
    const started = await startPreviewServer({
      cwd,
      entry: parsed.entry,
      port: parsed.port,
      host: parsed.host,
      pkgRoot: parsed.pkgRoot,
      resolution: parsed.resolution,
      title: parsed.title,
      css: parsed.css,
      ecp: parsed.ecp,
      ecpPort: parsed.ecpPort,
      ecpLiveRegistry: parsed.ecpLiveRegistry,
      ecpPluginInstall: parsed.ecpPluginInstall,
      ecpConsolePort: parsed.ecpConsolePort,
      strictFetch: parsed.strictFetch,
      corsProxy: parsed.corsProxy,
      open: parsed.open,
    });

    console.log(`[rsg-web] Preview server running at ${started.url}`);
    console.log(`[rsg-web] Entry:      ${started.entryPath}`);
    console.log(`[rsg-web] pkg:/ ->    ${started.pkgRoot}`);
    console.log(`[rsg-web] Resolution: ${started.resolution}`);
    if (started.manifestPath) {
      console.log(`[rsg-web] Manifest:   ${started.manifestPath}`);
    }
    if (started.cssPaths && started.cssPaths.length > 0) {
      console.log(`[rsg-web] Stylesheets: ${started.cssPaths.join(", ")}`);
    }
    if (started.ecpUrl) {
      console.log(`[rsg-web] ECP server: ${started.ecpUrl} (localhost-only)`);
    } else if (parsed.ecp) {
      console.log(`[rsg-web] ECP bridge enabled (localhost-only) at ${started.url}`);
    }
    if (started.consolePort) {
      console.log(`[rsg-web] Dev console TCP: 127.0.0.1:${started.consolePort} (localhost-only)`);
    }
    if (parsed.strictFetch) {
      console.log(`[rsg-web] Strict firmware fetch compatibility mode enabled`);
    }
    if (parsed.corsProxy) {
      console.log(`[rsg-web] CORS proxy enabled at ${started.url}/__rsg_proxy`);
    }

    const shutdown = () => {
      void started.close().finally(() => {
        process.exit(0);
      });
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[rsg-web] Failed to start preview server: ${message}`);
    return 1;
  }
}

export interface DirectCliExecutionOptions {
  realpathSync?: (targetPath: string) => string;
  platform?: NodeJS.Platform;
}

function resolveCanonicalFileUrl(targetPath: string, realpath: (p: string) => string): string {
  const resolved = path.resolve(targetPath);
  let canonical = resolved;
  try {
    canonical = realpath(resolved);
  } catch {
    // Fall back to resolved path when target does not exist on disk (e.g. synthetic test paths).
  }
  return pathToFileURL(path.normalize(canonical)).href;
}

export function isDirectCliExecution(
  argv1: string | undefined = process.argv[1],
  moduleUrl: string = import.meta.url,
  options: DirectCliExecutionOptions = {}
): boolean {
  if (typeof argv1 !== "string" || argv1.trim().length === 0) {
    return false;
  }

  let modulePath: string;
  try {
    modulePath = moduleUrl.startsWith("file:") ? fileURLToPath(moduleUrl) : moduleUrl;
  } catch {
    return false;
  }

  const realpath = options.realpathSync ?? ((p: string) => fs.realpathSync(p));
  const platform = options.platform ?? process.platform;

  const entryUrl = resolveCanonicalFileUrl(argv1, realpath);
  const currentUrl = resolveCanonicalFileUrl(modulePath, realpath);

  if (platform === "win32") {
    return entryUrl.toLowerCase() === currentUrl.toLowerCase();
  }
  return entryUrl === currentUrl;
}

if (isDirectCliExecution()) {
  void runCli().then((code) => {
    if (code !== 0) {
      process.exit(code);
    }
  });
}
