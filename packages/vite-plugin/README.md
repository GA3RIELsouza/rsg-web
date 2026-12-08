# @rsg-web/vite-plugin

Vite plugin for compiling **RSG 2.0 SolidJS TypeScript applications** (`@roku-sdk/*` `2.20.0`) for local browser preview with `@rsg-web/core`.

## Features

- Compiles `.tsx`/`.jsx` using `babel-preset-solid` in universal mode (`{ generate: "universal", moduleName: "@roku-sdk/solid" }`).
- Transforms raw `.tsx` inside `@roku-sdk/*` packages and excludes them from Vite `optimizeDeps`.
- Deduplicates stateful singletons (`solid-js`, `@roku-sdk/solid`, `@roku-sdk/common`, `@roku-sdk/interfaces`).
- Keeps `import "@rsg-web/core/shims"` ahead of Babel-injected `@roku-sdk/solid` imports in `.tsx` entry files.
- Stubs `.xml` and `.brs` imports, resolves `pkg:/` asset paths, wraps bare PNG/JPEG/WebP imports into `{ uri, dimensions }`, and defines `__DEV__`, `__SIGNAL__`, `__BASE_LOG_LEVEL__`, and `__CURRENT_LOG_LEVEL__`.
- Optional dev-server-only CORS proxy middleware (`corsProxy`) with `@rsg-web/vite-plugin/client` fetch helpers.

## Usage

```ts
import { rsgWebPlugin } from "@rsg-web/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    rsgWebPlugin({
      // Optional dev-server CORS proxy for remote API/media previews:
      // corsProxy: { allowedHosts: ["api.example.com"] },
    }),
  ],
});
```

## License

MIT
