import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Runs every test inside the Workers runtime (workerd), configured from this step's wrangler.jsonc,
// so the tests exercise the same code and bindings that `wrangler deploy` ships.
export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
});
