// Builds the Worker with Cloudflare's Vite plugin 2.0, which reads cloudflare.config.ts (AGENTS.md,
// Copying a step). The widgets have their own Vite build (scripts/build-widgets.ts, configFile: false),
// so this file never touches them.
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// Port 8787, as in every earlier step, and strict: BETTER_AUTH_URL names this origin for sign-in
// (environments.ts, LOCAL), so the server must never move to another port when this one is taken.
export default defineConfig({
  plugins: [cloudflare()],
  server: { port: 8787, strictPort: true },
});
