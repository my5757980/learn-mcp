// npm run build:widgets (research R2, R3): builds each screen in widgets/ into one HTML file, with
// its JavaScript and styles inside, using Vite and vite-plugin-singlefile; checks each against the
// 500 KB budget; and writes src/widgets/bundles.generated.ts, which the Worker serves the screens
// from. `npm run dev`, `test`, `typecheck` and `deploy` run it first.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { build } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { SCREEN_NAMES, type ScreenName, screenModule } from "./widget-bundles.ts";

const WIDGETS = join(import.meta.dirname, "..", "widgets");
const MODULE = join(import.meta.dirname, "..", "src", "widgets", "bundles.generated.ts");

const screens: { name: ScreenName; html: string }[] = [];
for (const name of SCREEN_NAMES) {
  const outDir = join(WIDGETS, "dist", name);
  await build({
    // One build per screen, with these settings only: no config file is read.
    configFile: false,
    root: join(WIDGETS, name),
    logLevel: "warn",
    // TSX with React's automatic runtime. No React plugin: its Fast Refresh is for development only.
    oxc: { jsx: { runtime: "automatic" } },
    plugins: [viteSingleFile()],
    build: {
      outDir,
      emptyOutDir: true,
      // The first versions with light-dark(), which follows the theme the host sets. With Vite's
      // older default, the minifier rewrites it to follow the computer's theme instead.
      cssTarget: ["chrome123", "edge123", "firefox120", "safari17.5", "ios17.5"],
    },
  });
  screens.push({ name, html: readFileSync(join(outDir, "index.html"), "utf8") });
}

// screenModule stops here, before anything is written, if a screen is over the budget.
const text = screenModule(screens);
mkdirSync(dirname(MODULE), { recursive: true });
writeFileSync(MODULE, text);
for (const { name, html } of screens) {
  console.log(`${name}: ${(Buffer.byteLength(html, "utf8") / 1024).toFixed(1)} KB`);
}
