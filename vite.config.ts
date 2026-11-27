import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Relative base: the packaged app loads index.html over file://, where
  // absolute /assets/... paths resolve to the drive root and 404.
  base: "./",
  server: { port: 5173, strictPort: true },
  build: {
    outDir: "dist",
    // Electron loads over file://; modulepreload links and crossorigin attrs break there.
    modulePreload: false,
  },
  plugins: [
    react(),
    {
      // Vite injects crossorigin on module scripts; under file:// that can block execution.
      name: "strip-crossorigin",
      transformIndexHtml: (html) => html.replace(/\s+crossorigin/g, ""),
    },
  ],
});
