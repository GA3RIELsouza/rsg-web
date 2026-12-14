import { rsgWebPlugin } from "@rsg-web/vite-plugin";
import { defineConfig } from "vite";

const enableEcp = process.env.RSG_ECP !== "false";

export default defineConfig({
  plugins: [rsgWebPlugin({ ecp: enableEcp })],
  define: {
    __RSG_ECP__: JSON.stringify(enableEcp),
  },
  optimizeDeps: {
    include: ["solid-js"],
  },
  server: {
    port: 5173,
  },
});
