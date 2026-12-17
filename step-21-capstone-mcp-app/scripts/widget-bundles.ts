// The rules for the built screens (research R3), kept apart from scripts/build-widgets.ts so the
// tests can check them without running a build: the 500 KB budget, the content hash in each ui://
// address, and the generated module the Worker imports.
import { createHash } from "node:crypto";

/** The most one screen's HTML may weigh, before compression. */
export const BUDGET_BYTES = 500 * 1024;

/** The screens: each is a folder of widgets/ with an index.html. Step 20 adds the plan and usage screen. */
export const SCREEN_NAMES = ["orders-table", "sales-chart", "order-form", "task-status", "dashboard", "plan-usage"] as const;
export type ScreenName = (typeof SCREEN_NAMES)[number];

/** Stops the build when a screen is over the budget, naming it and its size. */
export function checkBudget(name: string, bytes: number): void {
  if (bytes > BUDGET_BYTES) {
    throw new Error(`${name} is ${Math.ceil(bytes / 1024)} KB, over the ${BUDGET_BYTES / 1024} KB budget`);
  }
}

/** The first 12 hex characters of the HTML's SHA-256: a new screen gets a new address. */
export function contentHash(html: string): string {
  return createHash("sha256").update(html).digest("hex").slice(0, 12);
}

/** A screen's address. Hosts cache UI resources hard, so the hash makes each build's screen new. */
export function screenUri(name: string, hash: string): string {
  return `ui://stockroom/${name}-${hash}.html`;
}

/** The text of src/widgets/bundles.generated.ts: every screen's HTML with its address and size. */
export function screenModule(screens: ReadonlyArray<{ name: ScreenName; html: string }>): string {
  const entries = Object.fromEntries(
    screens.map(({ name, html }) => {
      const bytes = Buffer.byteLength(html, "utf8");
      checkBudget(name, bytes);
      const hash = contentHash(html);
      return [name, { uri: screenUri(name, hash), hash, bytes, html }];
    }),
  );
  return [
    "// Made by `npm run build:widgets` (scripts/build-widgets.ts) from widgets/. Don't edit or commit",
    "// it: git ignores it, and every build writes it again. Each screen is one HTML file, its code inside.",
    "export interface BuiltScreen {",
    "  readonly uri: string;",
    "  readonly hash: string;",
    "  readonly bytes: number;",
    "  readonly html: string;",
    "}",
    "",
    `export const SCREENS: Readonly<Record<${SCREEN_NAMES.map((name) => JSON.stringify(name)).join(" | ")}, BuiltScreen>> = ${JSON.stringify(entries, null, 2)};`,
    "",
  ].join("\n");
}
