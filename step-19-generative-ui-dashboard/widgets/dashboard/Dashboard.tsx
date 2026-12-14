import { useState } from "react";
import { BarChart } from "../lib/BarChart";
import { DataTable } from "../lib/DataTable";
import { Field } from "../lib/Field";
import { KpiCards } from "../lib/KpiCard";
import { Panel } from "../lib/Panel";
import { ReportSummary } from "../lib/ReportSummary";
import { counted, groupDigits, money } from "../shared/format";
import { Status, type Tone } from "../shared/status";
import {
  type DashboardView,
  PRESETS,
  PRESET_LABELS,
  type PartView,
  type Preset,
  forecastBars,
  forecastChartLabel,
  kpiCards,
  monthBars,
  monthsChartLabel,
} from "./view";

export interface DashboardProps {
  view: DashboardView;
  /** True while another period is on its way. */
  loading: boolean;
  status: { message: string; tone: Tone };
  onPeriod: (preset: Preset) => void;
}

/**
 * The sales dashboard (step 19): the parts the model chose, in its order, each drawn with a widget
 * from the library (widgets/lib/). Every chart has its numbers in a table too. Names are React text,
 * so a stored name holding markup stays text (book lesson 20.7). Changing the period calls
 * show_sales_dashboard again through the host, as the signed-in person (book lesson 20.4).
 */
export function Dashboard({ view, loading, status, onPeriod }: DashboardProps) {
  const [chosen, setChosen] = useState<Preset | "">(view.period.preset ?? "");
  return (
    <main className="screen">
      <header className="dashboard-head">
        <h1>{view.title}</h1>
        <p className="muted">{`${view.period.label}. Amounts in ${view.currency}.`}</p>
      </header>
      <form
        className="row"
        onSubmit={(event) => {
          event.preventDefault();
          if (!loading && chosen !== "") onPeriod(chosen);
        }}
      >
        <Field id="period" label="Period">
          <select id="period" value={chosen} onChange={(event) => setChosen(event.target.value as Preset | "")}>
            {view.period.preset === null && <option value="">{`${view.period.from_month} to ${view.period.to_month}`}</option>}
            {PRESETS.map((preset) => (
              <option key={preset} value={preset}>
                {PRESET_LABELS[preset]}
              </option>
            ))}
          </select>
        </Field>
        {/* aria-disabled, not disabled, while loading: the button keeps the keyboard's focus. */}
        <button type="submit" aria-disabled={loading || undefined}>
          {loading ? "Loading…" : "Show"}
        </button>
      </form>
      {view.parts.map((part) => (
        <Part key={part.kind === "unavailable" ? `unavailable:${part.part}` : part.kind} part={part} currency={view.currency} />
      ))}
      <Status message={status.message} tone={status.tone} />
    </main>
  );
}

/** One part, drawn with its widget. */
function Part({ part, currency }: { part: PartView; currency: string }) {
  switch (part.kind) {
    case "kpis":
      return (
        <Panel title={part.title} note={part.note}>
          {part.items.length > 0 && (
            <>
              <KpiCards cards={kpiCards(part, currency)} />
              <p className="muted">{`Compared with ${part.compared_with.from_month} to ${part.compared_with.to_month}.`}</p>
            </>
          )}
        </Panel>
      );
    case "sales_by_month":
      return (
        <Panel title={part.title} note={part.note}>
          {part.total.orders > 0 && (
            <>
              <BarChart label={monthsChartLabel(part, currency)} bars={monthBars(part.months, currency)} />
              <DataTable
                caption={`Sales by month, in ${currency}.`}
                region={part.title}
                columns={[
                  { label: "Month", cell: (month: (typeof part.months)[number]) => month.month },
                  { label: "Revenue", numeric: true, cell: (month: (typeof part.months)[number]) => money(month.revenue, currency) },
                  { label: "Orders", numeric: true, cell: (month: (typeof part.months)[number]) => groupDigits(String(month.orders)) },
                  { label: "Units", numeric: true, cell: (month: (typeof part.months)[number]) => groupDigits(String(month.units)) },
                ]}
                rows={part.months}
                rowKey={(month) => month.month}
                footer={{
                  label: "Total",
                  cells: [money(part.total.revenue, currency), groupDigits(String(part.total.orders)), groupDigits(String(part.total.units))],
                }}
              />
            </>
          )}
        </Panel>
      );
    case "top_products":
      return (
        <Panel title={part.title} note={leftOutNote(part.note, part.left_out, "more product sold", "more products sold")}>
          {part.rows.length > 0 && (
            <DataTable
              caption={`The best-selling products, by revenue, in ${currency}.`}
              region={part.title}
              columns={[
                { label: "Product", cell: (row: (typeof part.rows)[number]) => `${row.product} (${row.product_code})` },
                { label: "Category", cell: (row: (typeof part.rows)[number]) => row.category },
                { label: "Revenue", numeric: true, cell: (row: (typeof part.rows)[number]) => money(row.revenue, currency) },
                { label: "Units", numeric: true, cell: (row: (typeof part.rows)[number]) => groupDigits(String(row.units)) },
              ]}
              rows={part.rows}
              rowKey={(row) => row.product_code}
            />
          )}
        </Panel>
      );
    case "top_customers":
      return (
        <Panel title={part.title} note={leftOutNote(part.note, part.left_out, "more customer bought", "more customers bought")}>
          {part.rows.length > 0 && (
            <DataTable
              caption={`The biggest customers, by revenue, in ${currency}.`}
              region={part.title}
              columns={[
                { label: "Customer", cell: (row: (typeof part.rows)[number]) => `#${row.customer_id} ${row.customer}` },
                { label: "City", cell: (row: (typeof part.rows)[number]) => row.city },
                { label: "Revenue", numeric: true, cell: (row: (typeof part.rows)[number]) => money(row.revenue, currency) },
                { label: "Orders", numeric: true, cell: (row: (typeof part.rows)[number]) => groupDigits(String(row.orders)) },
              ]}
              rows={part.rows}
              rowKey={(row) => String(row.customer_id)}
            />
          )}
        </Panel>
      );
    case "recent_orders":
      return (
        <Panel title={part.title} note={part.note ?? (part.has_more ? "The period has older orders too: ask for the orders list." : undefined)}>
          {part.orders.length > 0 && (
            <DataTable
              caption={`The newest orders in the period, in ${currency}.`}
              region={part.title}
              columns={[
                { label: "Order", cell: (order: (typeof part.orders)[number]) => order.order_id },
                { label: "Date", nowrap: true, cell: (order: (typeof part.orders)[number]) => order.order_date },
                { label: "Customer", cell: (order: (typeof part.orders)[number]) => `#${order.customer_id} ${order.customer}` },
                { label: "City", cell: (order: (typeof part.orders)[number]) => order.city },
                { label: "Total", numeric: true, cell: (order: (typeof part.orders)[number]) => money(order.total, currency) },
              ]}
              rows={part.orders}
              rowKey={(order) => String(order.order_id)}
            />
          )}
        </Panel>
      );
    case "forecast":
      return (
        <Panel title={part.title} note={part.note}>
          {part.projected.length > 0 && (
            <>
              <BarChart label={forecastChartLabel(part, currency)} bars={forecastBars(part, currency)} />
              <DataTable
                caption={`Revenue by month and the forecast, in ${currency}.`}
                region={part.title}
                columns={[
                  { label: "Month", cell: (month: { month: string; revenue: string; kind: string }) => month.month },
                  { label: "Revenue", numeric: true, cell: (month: { month: string; revenue: string; kind: string }) => money(month.revenue, currency) },
                  { label: "Kind", cell: (month: { month: string; revenue: string; kind: string }) => month.kind },
                ]}
                rows={[
                  ...part.history.map((month) => ({ ...month, kind: "actual" })),
                  ...part.projected.map((month) => ({ ...month, kind: "forecast" })),
                ]}
                rowKey={(month) => `${month.kind}:${month.month}`}
              />
              <p className="muted">
                {part.trend_per_month === null ? part.method : `${part.method} The line moves ${money(part.trend_per_month, currency)} a month.`}
              </p>
            </>
          )}
        </Panel>
      );
    case "my_draft": {
      const { draft } = part;
      const customer =
        draft.customer === null
          ? "No customer yet"
          : draft.customer.customer === null
            ? `#${draft.customer.customer_id} (no longer found)`
            : `#${draft.customer.customer_id} ${draft.customer.customer}, ${draft.customer.city}`;
      return (
        <Panel title={part.title} note={draft.lines.length === 0 && draft.customer === null ? "Your draft is empty." : undefined}>
          {(draft.lines.length > 0 || draft.customer !== null) && (
            <ReportSummary
              facts={[
                { label: "Customer", value: customer },
                { label: "Lines", value: groupDigits(String(draft.lines.length)) },
                { label: "Estimated total", value: money(draft.estimated_total, draft.currency) },
                ...(draft.updated_at === null ? [] : [{ label: "Last changed", value: draft.updated_at.slice(0, 16).replace("T", " ") + " UTC" }]),
              ]}
            >
              {draft.lines.length > 0 && (
                <DataTable
                  caption="The draft's lines, at today's prices."
                  columns={[
                    { label: "Product", cell: (line: (typeof draft.lines)[number]) => `${line.product ?? "(not in the catalog)"} (${line.product_code})` },
                    { label: "Quantity", numeric: true, cell: (line: (typeof draft.lines)[number]) => groupDigits(String(line.quantity)) },
                    {
                      label: "Line total",
                      numeric: true,
                      cell: (line: (typeof draft.lines)[number]) => (line.line_total === null ? "–" : money(line.line_total, draft.currency)),
                    },
                  ]}
                  rows={draft.lines}
                  rowKey={(line) => line.product_code}
                />
              )}
            </ReportSummary>
          )}
        </Panel>
      );
    }
    case "my_latest_import": {
      const found = part.import;
      return (
        <Panel title={part.title} note={part.note}>
          {found !== null && (
            <ReportSummary
              lead={`Import ${found.import_id}: ${found.status}.`}
              facts={[
                { label: "Rows saved", value: groupDigits(String(found.rows_done)) },
                { label: "Rows failed", value: groupDigits(String(found.rows_failed)) },
                { label: "Rows waiting", value: groupDigits(String(found.rows_waiting)) },
                { label: "Started", value: found.started_at.slice(0, 16).replace("T", " ") + " UTC" },
              ]}
              progress={
                found.status === "queued" || found.status === "running"
                  ? {
                      value: found.rows_done + found.rows_failed,
                      max: Math.max(found.rows_total, 1),
                      label: `${groupDigits(String(found.rows_done + found.rows_failed))} of ${counted(found.rows_total, "row", "rows")} read`,
                    }
                  : null
              }
            >
              {found.stop_reason !== null && <p className="muted">{found.stop_reason}</p>}
            </ReportSummary>
          )}
        </Panel>
      );
    }
    case "latest_report": {
      const run = part.run;
      return (
        <Panel title={part.title} note={part.note}>
          {run !== null && (
            <ReportSummary
              lead={`Report for ${run.from_month} to ${run.to_month}: ${run.state}.`}
              facts={[
                { label: "Step", value: run.step },
                { label: "Started by", value: run.started_by_you ? "You" : "Someone else in the company" },
                { label: "Started", value: run.started_at.slice(0, 16).replace("T", " ") + " UTC" },
                ...(run.revenue === null ? [] : [{ label: "Revenue", value: money(run.revenue, currency) }]),
                ...(run.orders === null ? [] : [{ label: "Orders", value: groupDigits(String(run.orders)) }]),
              ]}
            >
              {run.error !== null && <p className="field-error">{run.error}</p>}
            </ReportSummary>
          )}
        </Panel>
      );
    }
    case "unavailable":
      return (
        <Panel title={part.title}>
          <p className="field-error">{part.message}</p>
        </Panel>
      );
  }
}

/** A list part's note: its own, or how many more there were. */
function leftOutNote(note: string | undefined, leftOut: number, one: string, many: string): string | undefined {
  if (note !== undefined) return note;
  return leftOut > 0 ? `${counted(leftOut, one, many)} too.` : undefined;
}
