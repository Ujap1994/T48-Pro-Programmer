import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

/** Strict Content-Security-Policy for the built app (the dev server needs inline scripts and a socket). */
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const csp = {
  name: "t48-csp",
  transformIndexHtml(html: string, context: { server?: unknown }) {
    return context.server
      ? html.replace("<!--CSP-->", "")
      : html.replace(
          "<!--CSP-->",
          `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
        );
  },
};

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
  renderer: {
    plugins: [react(), csp],
  },
});
