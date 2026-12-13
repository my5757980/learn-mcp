import { useEffect, useRef } from "react";
import { money } from "../shared/format";
import { Status, type Tone } from "../shared/status";
import { type OrdersOutput, describeFilters } from "./paging";

export interface OrdersTableProps {
  /** The orders shown: every page so far, newest first. */
  view: OrdersOutput;
  /** True while the next page is on its way. */
  loading: boolean;
  status: { message: string; tone: Tone };
  onMore: () => void;
}

/**
 * The orders table (contracts/screens-and-ci.md, "Orders table"). Names and cities are shown as
 * React text, so a name with markup in it stays text. A large order says "large" in words, so bold
 * is never the only sign. The "more" button stays focusable while it loads (aria-disabled, not
 * disabled), so a keyboard user's focus doesn't jump away.
 */
export function OrdersTable({ view, loading, status, onMore }: OrdersTableProps) {
  const title = `Orders, newest first: ${describeFilters(view.filters)}. Totals in ${view.currency}.`;

  // The last page hides the "more" button. If it had the focus, the browser drops the focus to the
  // page, so it moves to the table instead, and a keyboard user carries on from the new rows.
  const region = useRef<HTMLDivElement>(null);
  const hadMore = useRef(view.has_more);
  useEffect(() => {
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (hadMore.current && !view.has_more && lost && document.hasFocus()) region.current?.focus();
    hadMore.current = view.has_more;
  });

  return (
    <main className="screen">
      {view.orders.length === 0 ? (
        <p>{view.message ?? "No orders match these filters."}</p>
      ) : (
        <>
          {/* The title stays in view above the scrolling box at any width; screen readers read it
              once, from the caption. */}
          <p className="table-title" aria-hidden="true">
            {title}
          </p>
          <div ref={region} className="table-wrap" role="region" aria-label="Orders" tabIndex={0}>
            <table>
              <caption className="visually-hidden">{title}</caption>
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Date</th>
                  <th scope="col">Customer</th>
                  <th scope="col">City</th>
                  <th scope="col" className="num">
                    Lines
                  </th>
                  <th scope="col" className="num">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.orders.map((row) => (
                  <tr key={row.order_id} className={row.large ? "large" : undefined}>
                    <th scope="row">{row.order_id}</th>
                    <td className="nowrap">{row.order_date}</td>
                    <td>{row.customer}</td>
                    <td>{row.city}</td>
                    <td className="num">{row.lines}</td>
                    <td className="num">
                      {money(row.total, view.currency)}
                      {row.large && (
                        <>
                          {" "}
                          <strong>large</strong>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {view.sales_threshold !== null && view.orders.length > 0 && (
        <p className="muted">{`Large: a total of ${money(view.sales_threshold, view.currency)} or more.`}</p>
      )}
      {view.has_more && (
        <button type="button" aria-disabled={loading || undefined} onClick={() => !loading && onMore()}>
          {loading ? "Loading more orders…" : "Show more orders"}
        </button>
      )}
      <Status message={status.message} tone={status.tone} />
    </main>
  );
}
