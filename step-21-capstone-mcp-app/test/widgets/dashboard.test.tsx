import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Dashboard } from "../../widgets/dashboard/Dashboard.tsx";
import {
  type DashboardView,
  changeOf,
  forecastBars,
  kpiCards,
  monthBars,
  nextDashboardArguments,
  partNames,
  shownMessage,
} from "../../widgets/dashboard/view.ts";

// The dashboard screen (specs/step-19-generative-ui-dashboard/spec.md US3, FR-006, FR-007): its view
// functions, checked in Node, and the screen rendered to static HTML, which is what a screen reader
// and a keyboard user get.

const MARKUP = `<img src=x onerror="alert('stockroom')">`;
const SCRIPT = `<script>alert('stockroom')</script>`;

const VIEW: DashboardView = {
  title: "Sales dashboard",
  period: { from_month: "2026-07", to_month: "2026-09", preset: "last_quarter", label: "2026-07 to 2026-09 (last quarter)" },
  currency: "PKR",
  parts: [
    {
      kind: "kpis",
      title: "Key figures",
      compared_with: { from_month: "2026-04", to_month: "2026-06" },
      items: [
        { key: "revenue", label: "Revenue", unit: "money", value: "1234567.50", previous: "1000000.00", change_percent: 23.5 },
        { key: "orders", label: "Orders", unit: "count", value: "1204", previous: "1300", change_percent: -7.4 },
        { key: "units", label: "Units", unit: "count", value: "5000", previous: "5000", change_percent: 0 },
        { key: "average_order", label: "Average order", unit: "money", value: "1025.39", previous: "0.00", change_percent: null },
      ],
    },
    {
      kind: "sales_by_month",
      title: "Sales by month",
      months: [
        { month: "2026-07", revenue: "400.00", orders: 2, units: 4 },
        { month: "2026-08", revenue: "0.00", orders: 0, units: 0 },
        { month: "2026-09", revenue: "800.00", orders: 3, units: 6 },
      ],
      total: { revenue: "1200.00", orders: 5, units: 10 },
    },
    {
      kind: "top_customers",
      title: "Top customers",
      rows: [{ customer_id: 7, customer: MARKUP, city: SCRIPT, revenue: "800.00", orders: 3, units: 6 }],
      left_out: 2,
    },
    {
      kind: "forecast",
      title: "Forecast",
      method: "A straight line fitted by least squares through the 3 months 2026-07 to 2026-09, carried on for 2 months.",
      history: [
        { month: "2026-07", revenue: "400.00" },
        { month: "2026-08", revenue: "0.00" },
        { month: "2026-09", revenue: "800.00" },
      ],
      projected: [
        { month: "2026-10", revenue: "866.67" },
        { month: "2026-11", revenue: "1066.67" },
      ],
      trend_per_month: "200.00",
    },
    {
      kind: "my_draft",
      title: "My draft order",
      draft: {
        customer: { customer_id: 7, customer: MARKUP, city: SCRIPT },
        lines: [{ product_code: "P-9", product: SCRIPT, quantity: 2, unit_price: "250.00", line_total: "500.00" }],
        estimated_total: "500.00",
        currency: "PKR",
        updated_at: "2026-12-14T09:30:00.000Z",
      },
    },
    { kind: "unavailable", part: "my_latest_import", title: "My latest import", message: "Your imports couldn't be read just now." },
  ],
};

function render(view: DashboardView = VIEW): string {
  return renderToStaticMarkup(<Dashboard view={view} loading={false} status={{ message: "Dashboard shown.", tone: "info" }} onPeriod={() => {}} />);
}

describe("the dashboard's view functions", () => {
  it("says a change in words, with its direction, and nothing when there is nothing to compare with", () => {
    expect(changeOf(23.5)).toEqual({ text: "up 23.5%", direction: "up" });
    expect(changeOf(-7.4)).toEqual({ text: "down 7.4%", direction: "down" });
    expect(changeOf(0)).toEqual({ text: "no change", direction: "flat" });
    expect(changeOf(null)).toBeNull();
  });

  it("writes KPI figures in the company's currency or as grouped counts", () => {
    const cards = kpiCards(VIEW.parts[0] as Extract<DashboardView["parts"][number], { kind: "kpis" }>, "PKR");
    expect(cards.map((card) => card.value)).toEqual(["PKR 1,234,567.50", "1,204", "5,000", "PKR 1,025.39"]);
  });

  it("draws months in calendar order, a month without sales with no bar", () => {
    const part = VIEW.parts[1] as Extract<DashboardView["parts"][number], { kind: "sales_by_month" }>;
    expect(monthBars(part.months, "PKR").map((bar) => [bar.short, bar.share])).toEqual([
      ["2026-07", 0.5],
      ["2026-08", 0],
      ["2026-09", 1],
    ]);
  });

  it("draws the months ahead hollow, and says forecast in their labels", () => {
    const bars = forecastBars(VIEW.parts[3] as Extract<DashboardView["parts"][number], { kind: "forecast" }>, "PKR");
    expect(bars.map((bar) => [bar.short, bar.forecast])).toEqual([
      ["2026-07", false],
      ["2026-08", false],
      ["2026-09", false],
      ["2026-10 (forecast)", true],
      ["2026-11 (forecast)", true],
    ]);
  });

  it("asks for the same parts over another period, keeping the model's months ahead", () => {
    expect(partNames(VIEW)).toEqual(["kpis", "sales_by_month", "top_customers", "forecast", "my_draft", "my_latest_import"]);
    expect(nextDashboardArguments(VIEW, "last_12_months", { parts: ["kpis"], months_ahead: 2, from_month: "2026-07" })).toEqual({
      parts: ["kpis", "sales_by_month", "top_customers", "forecast", "my_draft", "my_latest_import"],
      period: "last_12_months",
      months_ahead: 2,
    });
    expect(shownMessage(VIEW)).toBe("Dashboard shown: 6 parts for 2026-07 to 2026-09 (last quarter).");
  });
});

describe("the dashboard screen", () => {
  it("draws each part in its own named section, in the model's order", () => {
    const html = render();
    const headings = [...html.matchAll(/<section class="panel" aria-labelledby="([^"]+)"><h2 id="\1">([^<]+)<\/h2>/g)].map((match) => match[2]);
    expect(headings).toEqual(["Key figures", "Sales by month", "Top customers", "Forecast", "My draft order", "My latest import"]);
  });

  it("gives every change in words, so colour is never the only sign", () => {
    const html = render();
    expect(html).toContain('<dd class="kpi-change kpi-up"><span aria-hidden="true">▲ </span>up 23.5%</dd>');
    expect(html).toContain('<dd class="kpi-change kpi-down"><span aria-hidden="true">▼ </span>down 7.4%</dd>');
    expect(html).toContain("Compared with 2026-04 to 2026-06.");
  });

  it("draws charts as one named image each, with the same numbers in a table", () => {
    const html = render();
    expect(html).toContain('aria-label="Revenue by month, 2026-07 to 2026-09. Biggest: 2026-09, PKR 800.00. Total: PKR 1,200.00."');
    expect(html.match(/class="bar bar-forecast"/g)).toHaveLength(2);
    expect(html).toContain("<caption>Revenue by month and the forecast, in PKR.</caption>");
    expect(html).toContain("<td>forecast</td>");
  });

  it("shows stored names as text, never as page code (book lesson 20.7)", () => {
    const html = render();
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;img src=x onerror=");
    expect(html).toContain("&lt;script&gt;alert(&#x27;stockroom&#x27;)&lt;/script&gt;");
  });

  it("says why a part couldn't be read, and still shows the others", () => {
    const html = render();
    expect(html).toContain('<p class="field-error">Your imports couldn&#x27;t be read just now.</p>');
  });

  it("offers the period presets, with the period shown chosen", () => {
    const html = render();
    expect(html).toContain('<label for="period">Period</label>');
    expect(html).toContain('<option value="last_quarter" selected="">Last quarter</option>');
    // A range of months the model asked for is offered as it is, and chosen.
    const range = render({ ...VIEW, period: { from_month: "2026-01", to_month: "2026-03", preset: null, label: "2026-01 to 2026-03" } });
    expect(range).toContain('<option value="" selected="">2026-01 to 2026-03</option>');
  });
});
