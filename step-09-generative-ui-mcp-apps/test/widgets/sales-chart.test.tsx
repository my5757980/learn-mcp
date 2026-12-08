import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SalesChart } from "../../widgets/sales-chart/SalesChart.tsx";
import type { Grouping, SalesSummaryView } from "../../widgets/sales-chart/bars.ts";

// The sales chart (FR-011, FR-013, FR-016 to FR-019; contracts/screens-and-ci.md, "Sales chart"),
// rendered to static HTML in Node: what a screen reader and a keyboard user get.

const VIEW: SalesSummaryView = {
  group_by: "product",
  period: { from_month: "2026-01", to_month: "2026-03" },
  currency: "PKR",
  groups: [
    { product_code: "P-01", product: "Green Tea", category: "Tea", revenue: "13800.00", orders: 3, units: 12 },
    { product_code: "P-02", product: "Basmati Rice", category: "Rice", revenue: "8200.00", orders: 2, units: 5 },
    { product_code: "P-09", product: "Bath Soap", category: "Soap", revenue: "0.00", orders: 0, units: 0 },
  ],
  total: { revenue: "25000.00", orders: 6, units: 20 },
  groups_left_out: 2,
};

function render(view: SalesSummaryView, selected: Grouping = view.group_by, loading = false): string {
  return renderToStaticMarkup(
    <SalesChart
      view={view}
      selected={selected}
      loading={loading}
      status={{ message: "Sales by product shown: 3 groups.", tone: "info" }}
      onGroupBy={() => {}}
    />,
  );
}

/** The radio buttons, in order: each one's attributes (React orders them its own way) and its label. */
function radios(html: string): { attrs: string; label: string }[] {
  return [...html.matchAll(/<label><input ([^>]*)\/> (\w+)<\/label>/g)].map(([, attrs, label]) => ({ attrs, label }));
}

describe("the sales chart", () => {
  it("is one image to a screen reader, named by its biggest group and its total", () => {
    const html = render(VIEW);
    expect(html.match(/<svg/g)).toHaveLength(1);
    expect(html).toMatch(/<svg[^>]* role="img"/);
    expect(html).toContain(
      'aria-label="Revenue by product, 2026-01 to 2026-03. Biggest: Green Tea (P-01), PKR 13,800.00. Total: PKR 25,000.00 from 6 orders."',
    );
  });

  it("draws one bar per group that sold something", () => {
    const html = render(VIEW);
    expect(html.match(/<rect/g)).toHaveLength(2);
    expect(html).toContain('width="100%"');
  });

  it("gives the same numbers in a table, with the total for every group", () => {
    const html = render(VIEW);
    expect(html).toContain("<caption>Revenue by product, 2026-01 to 2026-03, in PKR.</caption>");
    for (const header of ["Product", "Revenue", "Orders", "Units"]) {
      expect(html).toMatch(new RegExp(`<th scope="col"[^>]*>${header}</th>`));
    }
    expect(html).toMatch(/<th scope="row">Green Tea \(P-01\)<\/th><td class="num">PKR 13,800\.00<\/td><td class="num">3<\/td><td class="num">12<\/td>/);
    expect(html).toMatch(/<th scope="row">Total, all groups<\/th><td class="num">PKR 25,000\.00<\/td><td class="num">6<\/td><td class="num">20<\/td>/);
  });

  it("says how many groups were left out", () => {
    expect(render(VIEW)).toContain("2 more groups not shown");
    expect(render({ ...VIEW, groups_left_out: 0 })).not.toContain("not shown");
  });

  it("says so when nothing sold, with the tool's own words when it gave any", () => {
    const empty: SalesSummaryView = {
      ...VIEW,
      period: { from_month: null, to_month: null },
      groups: [],
      total: { revenue: "0.00", orders: 0, units: 0 },
      groups_left_out: 0,
    };
    expect(render(empty)).toContain("No sales in this period.");
    expect(render(empty)).not.toContain("<svg");
    expect(render({ ...empty, message: "This company has no sales yet." })).toContain("This company has no sales yet.");
  });

  it("offers month, product and customer as a labelled radio group, with the shown one checked", () => {
    const html = render(VIEW);
    expect(html).toContain("<legend>Group the sales by</legend>");
    const choices = radios(html);
    expect(choices.map((choice) => choice.label)).toEqual(["Month", "Product", "Customer"]);
    expect(choices.map((choice) => /value="(\w+)"/.exec(choice.attrs)?.[1])).toEqual(["month", "product", "customer"]);
    for (const { attrs } of choices) {
      expect(attrs).toContain('type="radio"');
      expect(attrs).toContain('name="group_by"');
    }
    expect(choices.map((choice) => choice.attrs.includes('checked=""'))).toEqual([false, true, false]);
  });

  it("keeps the choices focusable but marked busy while another grouping loads", () => {
    const html = render(VIEW, "customer", true);
    const choices = radios(html);
    expect(choices.map((choice) => choice.attrs.includes('checked=""'))).toEqual([false, false, true]);
    expect(choices.map((choice) => choice.attrs.includes('aria-disabled="true"'))).toEqual([true, true, true]);
    expect(html).not.toMatch(/ disabled=""/);
    expect(radios(render(VIEW)).some((choice) => choice.attrs.includes("aria-disabled"))).toBe(false);
  });

  it("shows a product name with markup in it as text, never as markup", () => {
    const html = render({ ...VIEW, groups: [{ ...VIEW.groups[0], product: "<b>Tea</b>" }] });
    expect(html).toContain("&lt;b&gt;Tea&lt;/b&gt;");
    expect(html).not.toContain("<b>");
  });

  it("has one status line that screen readers announce", () => {
    expect(render(VIEW)).toContain('<p class="status status-info" role="status" aria-live="polite">Sales by product shown: 3 groups.</p>');
  });
});
