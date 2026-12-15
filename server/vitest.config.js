import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    setupFiles: ["./tests/setup.js"],
    hookTimeout: 120000,
    coverage: {
      provider: "v8",
      include: ["**/*.js"],
      exclude: ["tests/**", "coverage/**", "node_modules/**", "vitest.config.js"],
      reporter: ["text-summary", "html"],
      thresholds: {
        lines: 75,
        statements: 75,
        functions: 75,
        branches: 75,
      },
    },
  },
});
