import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The screens' colours, by WCAG 2.2 (1.4.3 and 1.4.11): every text colour reaches 4.5 to 1 against both backgrounds, and
// the focus ring, the bars, the marks and the field borders reach 3 to 1, in light and in dark. It checks the fallbacks in
// widgets/shared/styles.css, which a host that sends no colours of its own gets. A host that sends its own keeps them
// readable itself.

const CSS = readFileSync(new URL("../../widgets/shared/styles.css", import.meta.url), "utf8");

/** Each --s-* colour's light and dark fallback, as the stylesheet gives them. */
function fallbacks(): Record<string, { light: string; dark: string }> {
  const found: Record<string, { light: string; dark: string }> = {};
  for (const [, name, light, dark] of CSS.matchAll(/--s-([a-z-]+):[^;]*light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)/gi)) {
    found[name] = { light, dark };
  }
  return found;
}

/** A colour's relative luminance, as WCAG defines it. */
function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: string, other: string): number {
  const [lighter, darker] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

const COLOURS = fallbacks();
const BACKGROUNDS = ["bg", "bg-alt"];
const TEXT = ["text", "muted", "danger", "success"];
const PARTS = ["ring", "bar", "border", "mark-warning", "mark-bad"];
const pairs = (fronts: string[]) => fronts.flatMap((front) => BACKGROUNDS.map((back) => [front, back]));

describe("the screens' fallback colours", () => {
  it("computes contrast as WCAG does", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });

  it("are all read from the stylesheet", () => {
    expect(Object.keys(COLOURS).sort()).toEqual([...BACKGROUNDS, ...TEXT, ...PARTS].sort());
  });

  for (const scheme of ["light", "dark"] as const) {
    it.each(pairs(TEXT))(`${scheme}: %s text on %s reaches 4.5 to 1`, (front, back) => {
      expect(contrast(COLOURS[front][scheme], COLOURS[back][scheme])).toBeGreaterThanOrEqual(4.5);
    });

    it.each(pairs(PARTS))(`${scheme}: the %s on %s reaches 3 to 1`, (front, back) => {
      expect(contrast(COLOURS[front][scheme], COLOURS[back][scheme])).toBeGreaterThanOrEqual(3);
    });
  }
});
