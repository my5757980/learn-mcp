import { describe, expect, it } from "vitest";
import {
  BUDGET_BYTES,
  SCREEN_NAMES,
  checkBudget,
  contentHash,
  screenModule,
  screenUri,
} from "../../scripts/widget-bundles.ts";
import { SCREENS } from "../../src/widgets/bundles.generated.ts";

// Each screen is one HTML file the Worker serves as a ui:// resource (research R3). It must fit the
// 500 KB budget, carry everything it needs inside it (the host's default sandbox blocks loading
// anything), and change its address whenever its content changes, so no host shows a stale copy.

describe("the screens' budget and generated module", () => {
  it("allows 500 KB and refuses a byte more, naming the screen and its size", () => {
    expect(BUDGET_BYTES).toBe(500 * 1024);
    expect(() => checkBudget("orders-table", BUDGET_BYTES)).not.toThrow();
    expect(() => checkBudget("sales-chart", BUDGET_BYTES + 1)).toThrow("sales-chart is 501 KB, over the 500 KB budget");
  });

  it("puts a content hash in each address, so a changed screen gets a new one", () => {
    const hash = contentHash("<p>one</p>");
    expect(hash).toMatch(/^[0-9a-f]{12}$/);
    expect(contentHash("<p>one</p>")).toBe(hash);
    expect(contentHash("<p>two</p>")).not.toBe(hash);
    expect(screenUri("order-form", hash)).toBe(`ui://stockroom/order-form-${hash}.html`);
  });

  it("writes a module whose HTML reads back exactly as built", () => {
    const html = '<!doctype html><script>const s = "</p> \\"quoted\\"";</script>';
    const text = screenModule([{ name: "orders-table", html }]);
    const json = text.slice(text.indexOf("= {") + 2, text.lastIndexOf(";"));
    const entry = JSON.parse(json)["orders-table"];
    expect(entry).toEqual({
      uri: screenUri("orders-table", contentHash(html)),
      hash: contentHash(html),
      bytes: Buffer.byteLength(html, "utf8"),
      html,
    });
  });

  it("refuses to write a module for a screen over the budget", () => {
    expect(() => screenModule([{ name: "order-form", html: "x".repeat(BUDGET_BYTES + 1024) }])).toThrow(
      "order-form is 501 KB, over the 500 KB budget",
    );
  });

  it("built all three screens, each within the budget and with nothing to load from elsewhere", () => {
    expect(Object.keys(SCREENS).sort()).toEqual([...SCREEN_NAMES].sort());
    for (const name of SCREEN_NAMES) {
      const screen = SCREENS[name];
      expect(screen.bytes).toBe(Buffer.byteLength(screen.html, "utf8"));
      expect(screen.bytes).toBeLessThanOrEqual(BUDGET_BYTES);
      expect(screen.uri).toBe(screenUri(name, contentHash(screen.html)));
      expect(screen.html.toLowerCase()).toMatch(/^<!doctype html>/);
      expect(screen.html).not.toMatch(/<script[^>]*\ssrc=/i);
      expect(screen.html).not.toMatch(/<link[^>]*\shref=/i);
    }
  });

  // light-dark() follows the color-scheme the host's theme sets. Vite's minifier rewrites it for
  // older browsers into variables that follow the computer's theme instead, which would show a
  // light screen in a dark chat, so the build must leave it as written.
  it("keeps light-dark() as written, so the screens follow the host's theme", () => {
    for (const name of SCREEN_NAMES) {
      expect(SCREENS[name].html).toContain("light-dark(");
      expect(SCREENS[name].html).not.toContain("--lightningcss-");
    }
  });
});
