import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SCREEN_NAMES } from "../../scripts/widget-bundles";

// What Claude's directory asks of every screen's look (step 20, DISTRIBUTION.md): it shows the chat
// behind it in both themes, its controls are big enough for a thumb, and it never traps the chat's own
// scrolling. contrast.test.ts checks the colours, and budget.test.ts the size.

const read = (path: string) => readFileSync(new URL(`../../widgets/${path}`, import.meta.url), "utf8");
const CSS = read("shared/styles.css");

/** The body of the first rule whose selector list is exactly this one. */
function rule(selector: string): string {
  const names = selector.split(",").map((name) => name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const found = new RegExp(`(?:^|\\})\\s*(?:/\\*[^]*?\\*/\\s*)*${names.join("\\s*,\\s*")}\\s*\\{([^}]*)\\}`, "m").exec(CSS);
  if (found === null) throw new Error(`No rule for ${selector} in widgets/shared/styles.css.`);
  return found[1];
}

describe("the screens' look, as Claude's directory asks", () => {
  it.each(SCREEN_NAMES)("%s names both colour schemes before its styles load", (name) => {
    expect(read(`${name}/index.html`)).toContain('<meta name="color-scheme" content="light dark" />');
  });

  it("paints no page background, so the chat shows through", () => {
    expect(rule("html, body")).toMatch(/background: transparent;/);
  });

  it("gives every control a target of at least 44 pixels", () => {
    expect(rule("button, input, select")).toMatch(/min-height: 44px;/);
    // A choice's tick box is small, but its whole label takes the tap.
    expect(rule(".choices label")).toMatch(/min-height: 44px;/);
  });

  it("has no box that scrolls up and down inside the chat", () => {
    expect(CSS).not.toMatch(/overflow-y|max-height|overflow: (?:auto|scroll)/);
  });
});
