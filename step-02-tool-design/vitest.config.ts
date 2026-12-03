import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Runs every test inside the Workers runtime (workerd), configured from this step's wrangler.jsonc,
// so the tests exercise the same code and bindings that `wrangler deploy` ships.
export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
  test: {
    // Each test file starts its own workerd, and some tests save 20 to 25 notes through real MCP
    // requests. On a busy laptop the first test in a file once took 6 s, past Vitest's 5 s default.
    testTimeout: 20_000,
  },
});
