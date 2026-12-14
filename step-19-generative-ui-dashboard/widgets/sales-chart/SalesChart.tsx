import { counted, groupDigits, money } from "../shared/format";
import { Status, type Tone } from "../shared/status";
import { GROUPINGS, type Grouping, type SalesSummaryView, chartLabel, leftOutText, periodText, toBars } from "./bars";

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

/** The height of one group in the chart: its label line, then its bar. */
const ROW = 44;

/**
 * The sales chart (contracts/screens-and-ci.md, "Sales chart"). The SVG is one image to a screen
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
          <svg className="chart" role="img" aria-label={chartLabel(view)} width="100%" height={bars.length * ROW}>
            {bars.map((bar, index) => {
              const top = index * ROW;
              return (
                <g key={bar.key}>
                  <title>{bar.label}</title>
                  <text x="0" y={top + 16}>
                    {bar.short}
                  </text>
                  <text x="100%" y={top + 16} textAnchor="end">
                    {money(bar.revenue, view.currency)}
                  </text>
                  {bar.share > 0 && (
                    <rect className="bar" x="0" y={top + 22} width={`${Math.round(bar.share * 1000) / 10}%`} height="14" rx="2" />
                  )}
                </g>
              );
            })}
          </svg>
          {view.groups_left_out > 0 && <p className="muted">{leftOutText(view.groups_left_out)}</p>}
          <div className="table-wrap" role="region" aria-label="Sales table" tabIndex={0}>
            <table>
              <caption>{`Revenue by ${view.group_by}, ${period}, in ${view.currency}.`}</caption>
              <thead>
                <tr>
                  <th scope="col">{CHOICES[view.group_by]}</th>
                  <th scope="col" className="num">
                    Revenue
                  </th>
                  <th scope="col" className="num">
                    Orders
                  </th>
                  <th scope="col" className="num">
                    Units
                  </th>
                </tr>
              </thead>
              <tbody>
                {bars.map((bar) => (
                  <tr key={bar.key}>
                    <th scope="row">{bar.label}</th>
                    <td className="num">{money(bar.revenue, view.currency)}</td>
                    <td className="num">{groupDigits(String(bar.orders))}</td>
                    <td className="num">{groupDigits(String(bar.units))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{view.groups_left_out > 0 ? "Total, all groups" : "Total"}</th>
                  <td className="num">{money(revenue, view.currency)}</td>
                  <td className="num">{groupDigits(String(orders))}</td>
                  <td className="num">{groupDigits(String(units))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
      <Status message={status.message} tone={status.tone} />
    </main>
  );
}
