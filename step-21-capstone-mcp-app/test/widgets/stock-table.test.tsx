import { describe, expect, it } from "vitest";
import type { StockTable } from "../../src/screens/stock-table";
import { StockTableView } from "../../widgets/stock-table/StockTableView";
import { atLevel, nextPage, withNextPage } from "../../widgets/stock-table/paging";
import { draw, unused } from "./render";

type Row = StockTable["rows"][number];

const row = (code: string, changes: Partial<Row> = {}): Row => ({
  code,
  name: `Product ${code}`,
  category: "Grocery",
  unit: "bag",
  active: true,
  status: "ok",
  on_hand: 12,
  on_order: 0,
  reorder_level: 5,
  target_level: 20,
  use_per_day: 0.5,
  days_left: 24,
  to_order: 8,
  last_counted_on: "2026-12-01",
  value: "78000.00",
  usual_supplier: "Karim Traders",
  ...changes,
});

const table = (changes: Partial<StockTable> = {}): StockTable => ({
  currency: "PKR",
  products: 3,
  low: 1,
  out: 1,
  rows: [row("OIL", { status: "out", on_hand: 0, days_left: 0, unit: "tin", value: "0.00" }), row("SOAP", { status: "low", on_hand: 1, unit: "piece" }), row("RICE")],
  query: { level: "all", include_retired: false },
  ...changes,
});

const drawn = (view: StockTable, busy = false) => draw(<StockTableView view={view} busy={busy} line={undefined} onLevel={unused} onMore={unused} onReorder={unused} />);

describe("the stock table", () => {
  it("says how many products there are and how many need attention, and shows each one in words as well as a mark", () => {
    const { words, html, buttons } = drawn(table());
    expect(words).toContain("Stock: 3 products, 1 low, 1 out");
    for (const said of ["Product OIL OIL, Grocery", "0 tins", "out of stock", "1 piece", "low", "12 bags", "in stock", "about 24", "78,000.00", "Worth, PKR"]) {
      expect(words).toContain(said);
    }
    expect(html.match(/<tbody>.*<\/tbody>/s)?.[0].match(/<tr/g)).toHaveLength(3);
    expect(buttons).toEqual(["All 3", "Low or out 2", "Out 1", "Order what is low"]);
  });

  it("says what isn't known instead of leaving a gap", () => {
    const { words } = drawn(table({ rows: [row("TEA", { days_left: null, to_order: null, value: null, category: null, active: false })] }));
    for (const said of ["TEA, retired", "no target", "no price", "nothing"]) expect(words).toContain(said);
  });

  it("offers the next page only when there is one, and the reorder form only when something is low", () => {
    expect(drawn(table({ next_cursor: "abc" })).buttons).toContain("Show more products");
    const calm = drawn(table({ low: 0, out: 0, rows: [row("RICE")] }));
    expect(calm.buttons).toEqual(["All 3", "Low or out 0", "Out 0"]);
  });

  it("says why a table is empty", () => {
    const nothing = { rows: [], low: 0, out: 0 };
    expect(drawn(table({ ...nothing, products: 0, query: { level: "all", include_retired: false, search: "ketchup" } })).words).toContain("No product matches.");
    expect(drawn(table({ ...nothing, query: { level: "out", include_retired: false } })).words).toContain("Nothing has run out.");
    expect(drawn(table({ ...nothing, query: { level: "low", include_retired: false } })).words).toContain("Nothing is low.");
  });

  it("keeps its buttons in place while it loads, so nobody loses their place", () => {
    const { html, buttons } = drawn(table({ next_cursor: "abc" }), true);
    expect(buttons).toContain("Show more products");
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(4);
  });

  it("shows a name as text, whatever is in it", () => {
    const { html } = drawn(table({ rows: [row("X", { name: '<img src=x onerror="alert(1)">' })] }));
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x");
  });
});

describe("the stock table's own calls", () => {
  const asked: StockTable["query"] = { search: "oil", level: "low", category: "Grocery", include_retired: false };

  it("keep what was asked for, on the next page and at another level", () => {
    const view = table({ query: asked, next_cursor: "next" });
    expect(nextPage(view)).toEqual({ ...asked, cursor: "next" });
    expect(atLevel(view, "out")).toEqual({ ...asked, level: "out" });
    expect(drawn(view).words).toContain('Only products matching "oil", in Grocery.');
  });

  it("put the next page under the table, and a product that moved between the two on it once", () => {
    const merged = withNextPage(table({ next_cursor: "next" }), table({ low: 2, rows: [row("RICE", { on_hand: 1 }), row("TEA")] }));
    expect(merged.rows.map((shown) => shown.code)).toEqual(["OIL", "SOAP", "RICE", "TEA"]);
    expect(merged.rows[2]!.on_hand).toBe(12);
    // The figures above the table are the newest ones, and there is no page after this one.
    expect([merged.low, merged.next_cursor]).toEqual([2, undefined]);
  });
});
