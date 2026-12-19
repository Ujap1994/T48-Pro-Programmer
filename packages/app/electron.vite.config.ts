import { defineConfig } from "electron-vite";

export default defineConfig({
  main: {
    build: {
      // Workspace packages are bundled; third-party native modules (usb) stay external.
      externalizeDeps: { exclude: ["@t48/core"] },
    },
  },
  preload: {
    build: { externalizeDeps: false },
  },
});
