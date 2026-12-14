import { draftText } from "../tools/draft-view";
import { asData, formatMoney } from "../tools/results";
import type { DashboardOutput, DashboardPart } from "./schema";

// show_sales_dashboard's text answer (spec FR-002): every number the screen shows, in words, for a
// client that shows no screen and for the model, which reads the text. Stored names are quoted with
// asData, so a name can't pose as the server's own words (book lesson 20.7).

/** "1 order" or "1,204 orders". */
function counted(count: number, one: string, many: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

/** A change in words: "up 12.3%", "down 4%", "no change", or that there is nothing to compare with. */
export function changeText(percent: number | null): string {
  if (percent === null) return "nothing to compare with";
  if (percent === 0) return "no change";
  return percent > 0 ? `up ${percent}%` : `down ${-percent}%`;
}

/** One part in a sentence or two. */
function partText(part: DashboardPart): string {
  const heading = `${part.title}:`;
  switch (part.kind) {
    case "kpis": {
      if (part.items.length === 0) return `${heading} ${part.note ?? "nothing to show."}`;
      const items = part.items.map((item) => {
        const value = item.unit === "money" ? formatMoney(item.value) : Number(item.value).toLocaleString("en-US");
        return `${item.label.toLowerCase()} ${value} (${changeText(item.change_percent)})`;
      });
      const compared = `${part.compared_with.from_month} to ${part.compared_with.to_month}`;
      return `${heading} ${items.join(", ")}, compared with ${compared}.${part.note === undefined ? "" : ` ${part.note}`}`;
    }
    case "sales_by_month": {
      if (part.total.orders === 0) return `${heading} ${part.note ?? "No sales in this period."}`;
      const months = part.months.map((month) => `${month.month} ${formatMoney(month.revenue)} (${counted(month.orders, "order", "orders")})`);
      const total = `Total ${formatMoney(part.total.revenue)} from ${counted(part.total.orders, "order", "orders")}, ${counted(part.total.units, "unit", "units")}.`;
      return `${heading} ${months.join("; ")}. ${total}${part.note === undefined ? "" : ` ${part.note}`}`;
    }
    case "top_products": {
      if (part.rows.length === 0) return `${heading} ${part.note ?? "none."}`;
      const rows = part.rows.map(
        (row, index) =>
          `${index + 1}. ${row.product_code} ${asData(row.product)} ${formatMoney(row.revenue)} from ${counted(row.orders, "order", "orders")}`,
      );
      const more = part.left_out > 0 ? ` ${counted(part.left_out, "more product", "more products")} sold too.` : "";
      return `${heading} ${rows.join("; ")}.${more}`;
    }
    case "top_customers": {
      if (part.rows.length === 0) return `${heading} ${part.note ?? "none."}`;
      const rows = part.rows.map(
        (row, index) =>
          `${index + 1}. #${row.customer_id} ${asData(row.customer)}, ${asData(row.city)}, ${formatMoney(row.revenue)} from ` +
          counted(row.orders, "order", "orders"),
      );
      const more = part.left_out > 0 ? ` ${counted(part.left_out, "more customer", "more customers")} bought too.` : "";
      return `${heading} ${rows.join("; ")}.${more}`;
    }
    case "recent_orders": {
      if (part.orders.length === 0) return `${heading} ${part.note ?? "none."}`;
      const orders = part.orders.map(
        (order) =>
          `#${order.order_id} on ${order.order_date}, #${order.customer_id} ${asData(order.customer)}, ${asData(order.city)}, ` +
          `${counted(order.lines, "line", "lines")}, ${formatMoney(order.total)}`,
      );
      return `${heading} ${orders.join("; ")}.${part.has_more ? " The period has older orders too (list_orders pages through them)." : ""}`;
    }
    case "forecast": {
      if (part.projected.length === 0) return `${heading} ${part.note ?? part.method}`;
      const months = part.projected.map((month) => `${month.month} ${formatMoney(month.revenue)}`);
      const trend = part.trend_per_month === null ? "" : ` The line moves ${formatMoney(part.trend_per_month)} a month.`;
      return `${heading} ${months.join("; ")}.${trend} ${part.method}`;
    }
    case "my_draft":
      return `${heading} ${draftText(part.draft)}`;
    case "my_latest_import": {
      if (part.import === null) return `${heading} ${part.note ?? "none."}`;
      const found = part.import;
      const rows =
        `${counted(found.rows_done, "row", "rows")} saved, ${found.rows_failed} failed and ${found.rows_waiting} waiting ` +
        `of ${found.rows_total}`;
      return `${heading} import ${found.import_id}, ${found.status}: ${rows}. Started ${found.started_at}.${found.stop_reason === null ? "" : ` ${found.stop_reason}`}`;
    }
    case "latest_report": {
      if (part.run === null) return `${heading} ${part.note ?? "none."}`;
      const run = part.run;
      const totals =
        run.revenue === null || run.orders === null
          ? ""
          : ` Revenue ${formatMoney(run.revenue)} from ${counted(run.orders, "order", "orders")}.`;
      const who = run.started_by_you ? "started by you" : "started by someone else in the company";
      return (
        `${heading} run ${run.run_id} for ${run.from_month} to ${run.to_month}, ${run.state} (${run.step}), ${who} at ` +
        `${run.started_at}.${totals}${run.error === null ? "" : ` ${run.error}`}`
      );
    }
    case "unavailable":
      return `${heading} ${part.message}`;
  }
}

/** The whole answer: the heading, the period and the currency, then one line per part. */
export function dashboardText(dashboard: DashboardOutput): string {
  const heading = `Dashboard ${asData(dashboard.title)} for ${dashboard.period.label}. Amounts in ${dashboard.currency}.`;
  return [heading, ...dashboard.parts.map((part) => `- ${partText(part)}`)].join("\n");
}
