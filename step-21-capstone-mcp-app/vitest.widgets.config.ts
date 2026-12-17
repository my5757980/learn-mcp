import { defineConfig } from "vitest/config";

// The tests that run in Node: the screens (their pure modules, and each one rendered to static HTML with
// react-dom/server) and the build's own files. They need neither the Workers runtime nor the test Postgres, so they
// have their own config, and vitest.config.ts leaves them out. `npm test` runs both.
export default defineConfig({
  // TSX with React's automatic runtime, as the screens' build compiles it (scripts/build-widgets.ts).
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["test/widgets/**/*.test.{ts,tsx}", "test/build/**/*.test.ts"],
    environment: "node",
  },
});
