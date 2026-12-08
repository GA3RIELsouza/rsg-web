import { rsgWebPlugin } from "@rsg-web/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [rsgWebPlugin()],
  server: {
    port: 5173,
  },
});
