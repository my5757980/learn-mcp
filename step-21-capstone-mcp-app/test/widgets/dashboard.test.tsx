import { describe, expect, it } from "vitest";
import type { Dashboard, DashboardPart } from "../../src/screens/dashboard";
import { DashboardView } from "../../widgets/dashboard/DashboardView";
import { shareOf } from "../../widgets/dashboard/bars";
import { draw, unused } from "./render";

const figures: DashboardPart = {
  shape: "figures",
  part: "key_figures",
  title: "Key figures",
  about: "Right now",
  figures: [
    { label: "Products", value: "1,204", tone: "plain" },
    { label: "Out of stock", value: "3", tone: "bad" },
    { label: "Stock worth", value: "1,250,000.00 PKR", note: "Without 2 products that have no price", tone: "plain" },
  ],
};
const bars: DashboardPart = {
  shape: "bars",
  part: "fast_movers",
  title: "What moves most",
  about: "The last 28 days",
  bars: [
    { label: "Cooking oil", size: 5600, value: "5,600.00 PKR", note: "10 tins" },
    { label: "Matches", size: 14, value: "14.00 PKR", note: "7 packs" },
  ],
  empty: "Nothing was sold.",
};
const table: DashboardPart = {
  shape: "table",
  part: "low_stock",
  title: "Low or out of stock",
  about: "Right now",
  columns: [{ label: "Product", number: false }, { label: "In stock", number: true }],
  rows: [{ cells: ["Cooking oil", "0 tins"], tone: "bad" }],
  empty: "Nothing is low.",
};

const drawn = (parts: DashboardPart[], changes: Partial<Dashboard> = {}) =>
  draw(<DashboardView dashboard={{ currency: "PKR", days: 28, parts, ...changes }} busy={false} line={undefined} onDays={unused} />);

describe("the dashboard", () => {
  it("draws the parts that the model chose, in its order, each with what it covers", () => {
    const { words, html } = drawn([table, figures, bars]);
    const order = ["Low or out of stock", "Key figures", "What moves most"].map((title) => words.indexOf(title));
    expect(order.every((at, index) => at > (order[index - 1] ?? -1))).toBe(true);
    for (const said of ["1,204", "Without 2 products that have no price", "Cooking oil 0 tins", "The last 28 days"]) expect(words).toContain(said);
    expect(html.match(/<table/g)).toHaveLength(1);
  });

  it("writes every bar's value beside it, so nothing is said by its length or its colour alone", () => {
    const { words, html } = drawn([bars]);
    expect(words).toContain("Cooking oil 10 tins, 5,600.00 PKR");
    expect(words).toContain("Matches 7 packs, 14.00 PKR");
    expect(html).toContain('<div class="bar" aria-hidden="true" style="width:100%"></div>');
  });

  it("offers other periods only when a part looks back", () => {
    expect(drawn([bars]).buttons).toEqual(["7 days", "28 days", "90 days"]);
    expect(drawn([bars]).html).toContain('aria-pressed="true">28 days');
    expect(drawn([figures, table]).buttons).toEqual([]);
  });

  it("says why a part is empty", () => {
    expect(drawn([{ ...bars, bars: [] }]).words).toContain("Nothing was sold.");
    expect(drawn([{ ...table, rows: [] }]).words).toContain("Nothing is low.");
  });
});

describe("a bar's length", () => {
  it("is its share of the longest one, and a small amount still shows", () => {
    const sizes = [{ size: 5600 }, { size: 2800 }, { size: 1 }];
    expect(sizes.map(({ size }) => shareOf(size, sizes))).toEqual(["100%", "50%", "1%"]);
    expect(shareOf(0, sizes)).toBe("0%");
    expect(shareOf(0, [{ size: 0 }])).toBe("0%");
  });
});
