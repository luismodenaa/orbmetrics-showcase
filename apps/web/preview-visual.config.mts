import tailwindcss from "@tailwindcss/postcss";
import react from "@vitejs/plugin-react";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const webRoot = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(webRoot, "../..");
const previewRoot = resolve(repositoryRoot, "tests/web/visual-preview");

export default defineConfig({
  root: previewRoot,
  publicDir: resolve(webRoot, "public"),
  plugins: [react()],
  resolve: {
    alias: {
      "@": webRoot,
      "next/navigation": resolve(previewRoot, "next-navigation.ts"),
      "next/link": resolve(previewRoot, "next-link.tsx"),
      "next/image": resolve(previewRoot, "next-image.tsx"),
      "@orbmetrics/core/billing/billing-features": resolve(
        repositoryRoot,
        "core/src/billing/billing-features.ts",
      ),
    },
  },
  css: {
    postcss: { plugins: [tailwindcss()] },
  },
  server: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
    fs: { allow: [repositoryRoot] },
  },
});
