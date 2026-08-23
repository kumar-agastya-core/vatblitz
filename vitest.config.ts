import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

// Standalone from vite.config.ts on purpose: that file is wired to
// @lovable.dev/vite-tanstack-config for the app build/SSR pipeline, which
// pulls in a lot more than a unit-test runner needs. This just needs the
// same "@/" path alias.
export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
