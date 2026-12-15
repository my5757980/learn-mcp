import { BarChart } from "../lib/BarChart";
import { DataTable } from "../lib/DataTable";
import { counted, groupDigits, money } from "../shared/format";
import { Status, type Tone } from "../shared/status";
import { type Bar, GROUPINGS, type Grouping, type SalesSummaryView, chartLabel, leftOutText, periodText, toBars } from "./bars";

export interface SalesChartProps {
  /** The summary shown. */
  view: SalesSummaryView;
  /** The grouping checked: the one shown, or the one on its way. */
  selected: Grouping;
  /** True while another grouping is on its way. */
  loading: boolean;
  status: { message: string; tone: Tone };
  onGroupBy: (groupBy: Grouping) => void;
}

const CHOICES: Record<Grouping, string> = { month: "Month", product: "Product", customer: "Customer" };

/**
 * The sales chart (contracts/screens-and-ci.md, "Sales chart"), built from the widget library
 * (widgets/lib/: BarChart and DataTable) since step 19. The SVG is one image to a screen
 * reader, named by its biggest group and its total; the table under it gives every number as
 * text. Sizes are in percent of the screen's width, not a scaled viewBox, so the text stays
 * readable at 320 pixels. Names are React text, so a name with markup in it stays text.
 */
export function SalesChart({ view, selected, loading, status, onGroupBy }: SalesChartProps) {
  const bars = toBars(view);
  const period = periodText(view.period);
  const { revenue, orders, units } = view.total;
  return (
    <main className="screen">
      <fieldset>
        <legend>Group the sales by</legend>
        <div className="choices">
          {GROUPINGS.map((choice) => (
            <label key={choice}>
              {/* aria-disabled, not disabled, while loading: the choice keeps the keyboard's focus. */}
              <input
                type="radio"
                name="group_by"
                value={choice}
                checked={selected === choice}
                aria-disabled={loading || undefined}
                onChange={() => !loading && onGroupBy(choice)}
              />
              {` ${CHOICES[choice]}`}
            </label>
          ))}
        </div>
      </fieldset>
      {bars.length === 0 ? (
        <p>{view.message ?? "No sales in this period."}</p>
      ) : (
        <>
          <p>
            {`Sales by ${view.group_by}, ${period}: ${money(revenue, view.currency)} from ` +
              `${counted(orders, "order", "orders")}, ${counted(units, "unit", "units")}.`}
          </p>
          <BarChart
            label={chartLabel(view)}
            bars={bars.map((bar) => ({ key: bar.key, label: bar.label, short: bar.short, value: money(bar.revenue, view.currency), share: bar.share }))}
          />
          {view.groups_left_out > 0 && <p className="muted">{leftOutText(view.groups_left_out)}</p>}
          <DataTable
            caption={`Revenue by ${view.group_by}, ${period}, in ${view.currency}.`}
            region="Sales table"
            columns={[
              { label: CHOICES[view.group_by], cell: (bar: Bar) => bar.label },
              { label: "Revenue", numeric: true, cell: (bar: Bar) => money(bar.revenue, view.currency) },
              { label: "Orders", numeric: true, cell: (bar: Bar) => groupDigits(String(bar.orders)) },
              { label: "Units", numeric: true, cell: (bar: Bar) => groupDigits(String(bar.units)) },
            ]}
            rows={bars}
            rowKey={(bar) => bar.key}
            footer={{
              label: view.groups_left_out > 0 ? "Total, all groups" : "Total",
              cells: [money(revenue, view.currency), groupDigits(String(orders)), groupDigits(String(units))],
            }}
          />
        </>
      )}
      <Status message={status.message} tone={status.tone} />
    </main>
  );
}
