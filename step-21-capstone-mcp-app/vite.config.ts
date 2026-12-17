// Builds the Worker with Cloudflare's Vite plugin, which reads cloudflare.config.ts. The screens have a Vite build of
// their own (scripts/build-widgets.ts), so this file never touches them.
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// Port 8787, and strict: the sign-in pages name this origin (environments.ts, LOCAL), so the server must never move to
// another port when this one is taken.
export default defineConfig({
  plugins: [cloudflare()],
  server: { port: 8787, strictPort: true },
});
