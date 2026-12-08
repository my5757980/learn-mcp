import { defineConfig } from "vitest/config";

// The screens' tests (research R5): their pure modules, and each component rendered to static HTML
// with react-dom/server, in Node. They need neither the Workers runtime nor the test Postgres, so
// they have their own config, and vitest.config.ts leaves test/widgets/ out. `npm test` runs both.
export default defineConfig({
  // TSX with React's automatic runtime, as the screens' build compiles it (scripts/build-widgets.ts).
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["test/widgets/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
