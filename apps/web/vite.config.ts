/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Fejlesztéskor az /api hívások a helyben futó API-Workerre (wrangler dev, 8787) mennek.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://127.0.0.1:8787", changeOrigin: false } },
  },
  build: {
    sourcemap: true,
    target: "es2022",
    // A Worker ugyanebből a mappából szolgálja ki a felületet.
    outDir: "../api/public",
    emptyOutDir: true,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
