import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import legacy from "@vitejs/plugin-legacy";

// The Portal's system WebView may be old (Android 9 shipped Chrome 66-69 era WebViews and
// Meta may never have updated it). Modern chunk targets Chrome 69 (ES2018); plugin-legacy
// adds a SystemJS + core-js fallback bundle for anything older (nomodule path).
export default defineConfig({
  base: "./",
  plugins: [
    react(),
    legacy({
      targets: ["chrome >= 49", "android >= 5"],
      modernTargets: ["chrome >= 69"],
      modernPolyfills: true,
      renderLegacyChunks: true,
    }),
  ],
  build: {
    target: "chrome69",
    cssTarget: "chrome61",
    sourcemap: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
  server: { port: 5173 },
});
