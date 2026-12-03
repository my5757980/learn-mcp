import { describe, expect, it } from "vitest";
import { cleanLine, makePreview, matchKey } from "../src/notes/text";

// The text helpers behind account names, account matching and list previews (data-model.md).

describe("cleanLine", () => {
  it("trims the ends and turns a line break into one space", () => {
    expect(cleanLine("  Karachi\nFoods ")).toBe("Karachi Foods");
  });

  it("turns tabs and control characters into one space", () => {
    expect(cleanLine("Karachi\t\u0007  Foods")).toBe("Karachi Foods");
  });

  it("removes a lone surrogate (half of a broken emoji)", () => {
    expect(cleanLine("Karachi \ud83d Foods")).toBe("Karachi Foods");
  });

  it("keeps Urdu and emoji unchanged", () => {
    expect(cleanLine("کراچی فوڈز 📦")).toBe("کراچی فوڈز 📦");
  });
});

describe("matchKey", () => {
  it("ignores letter case and outer spaces", () => {
    expect(matchKey("karachi foods ")).toBe(matchKey("Karachi Foods"));
  });

  it("treats both Unicode spellings of é as the same", () => {
    expect(matchKey("Café")).toBe(matchKey("Café"));
  });

  it("keeps different accounts apart", () => {
    expect(matchKey("Karachi Foods")).not.toBe(matchKey("Lahore Traders"));
  });
});

describe("makePreview", () => {
  it("leaves short text alone, apart from cleaning", () => {
    expect(makePreview("Called Ali,\nwants a price list")).toBe("Called Ali, wants a price list");
  });

  it("cuts long text to exactly 120 units, ending in …", () => {
    const preview = makePreview("a".repeat(300));
    expect(preview).toHaveLength(120);
    expect(preview.endsWith("…")).toBe(true);
  });

  it("never splits an emoji at the cut", () => {
    // 118 letters, then an emoji whose two UTF-16 units sit at positions 118 and 119.
    const preview = makePreview(`${"a".repeat(118)}📦${"b".repeat(50)}`);
    expect(preview.length).toBeLessThanOrEqual(120);
    expect(preview.endsWith("…")).toBe(true);
    expect(/\p{Cs}/u.test(preview)).toBe(false);
  });
});
