import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * The web app lives in web/ and shares the pure modules in src/ with the CLI.
 * `npm run build:web` writes a static site to dist-web/ (nothing runs on a server).
 */
export default defineConfig({
  root: "web",
  plugins: [react()],
  resolve: {
    alias: { "@core": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  build: {
    outDir: "../dist-web",
    emptyOutDir: true,
    target: "es2022",
  },
});
