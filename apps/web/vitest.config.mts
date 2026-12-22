import react from "@vitejs/plugin-react";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const webRoot = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(webRoot, "../..");

export default defineConfig({
  root: repositoryRoot,
  plugins: [react()],
  resolve: {
    alias: {
      "@": webRoot,
      "@orbmetrics/core/meta-conversions/meta-registration-context": resolve(repositoryRoot, "core/src/meta-conversions/meta-registration-context.ts"),
      "@orbmetrics/core/billing/billing-features": resolve(
        repositoryRoot,
        "core/src/billing/billing-features.ts",
      ),
    },
    tsconfigPaths: true,
  },
  test: {
    environment: "jsdom",
    include: ["tests/web/**/*.{test,spec}.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "lcov"],
      reportsDirectory: "coverage/web",
      include: ["apps/web/**/*.{ts,tsx}"],
      exclude: [
        "**/*.d.ts",
        "**/.next/**",
        "**/*.{spec,test}.{ts,tsx}",
        "apps/web/vitest.config.mts",
      ],
    },
  },
});
