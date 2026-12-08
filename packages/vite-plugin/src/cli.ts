#!/usr/bin/env node
import process from "node:process";

import {
  formatCliHelp,
  parsePreviewCliArgs,
  startPreviewServer,
} from "./preview.js";

export async function runCli(argv = process.argv.slice(2)): Promise<number> {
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
      cwd: process.cwd(),
      entry: parsed.entry,
      port: parsed.port,
      host: parsed.host,
      pkgRoot: parsed.pkgRoot,
      resolution: parsed.resolution,
      title: parsed.title,
      ecp: parsed.ecp,
      ecpPort: parsed.ecpPort,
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
    if (started.ecpUrl) {
      console.log(`[rsg-web] ECP server: ${started.ecpUrl} (localhost-only)`);
    } else if (parsed.ecp) {
      console.log(`[rsg-web] ECP bridge enabled (localhost-only) at ${started.url}`);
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

const isDirectExecution =
  typeof process.argv[1] === "string" &&
  (process.argv[1].endsWith("cli.js") ||
    process.argv[1].endsWith("cli.ts") ||
    process.argv[1].endsWith("rsg-web"));

if (isDirectExecution) {
  void runCli().then((code) => {
    if (code !== 0) {
      process.exit(code);
    }
  });
}
