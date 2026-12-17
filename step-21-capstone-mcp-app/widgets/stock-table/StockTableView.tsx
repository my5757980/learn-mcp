import type { StockTable } from "../../src/screens/stock-table";
import { formatMoney } from "../../src/shared/money";
import { STOCK_WORDS, type StockStatus } from "../../src/shared/stock-rules";
import { countOf } from "../../src/shared/text";
import { formatQuantity, quantityOf } from "../../src/shared/units";
import { type Column, DataTable, Unknown } from "../shared/DataTable";
import { type Line, Status } from "../shared/Status";
import { Marked, type Tone } from "../shared/ToneMark";
import { type Level, describeQuery } from "./paging";

type Row = StockTable["rows"][number];

export interface StockTableViewProps {
  view: StockTable;
  /** True while a call is on its way. */
  busy: boolean;
  line: Line | undefined;
  onLevel: (level: Level) => void;
  onMore: () => void;
  /** Asks the chat for the reorder form. */
  onReorder: () => void;
}

const TONES: Record<StockStatus, Tone> = { out: "bad", low: "warning", ok: "plain" };

function columns(currency: string): Column<Row>[] {
  return [
    {
      label: "Product",
      cell: (row) => (
        <>
          {row.name}
          <br />
          <span className="muted">{[row.code, row.category, row.active ? null : "retired"].filter(Boolean).join(", ")}</span>
        </>
      ),
    },
    { label: "In stock", numeric: true, cell: (row) => quantityOf(row.on_hand, row.unit) },
    { label: "Level", nowrap: true, cell: (row) => <Marked tone={TONES[row.status]}>{STOCK_WORDS[row.status]}</Marked> },
    { label: "Days left", numeric: true, cell: (row) => (row.days_left === null ? <Unknown /> : `about ${formatQuantity(row.days_left)}`) },
    { label: "On order", numeric: true, cell: (row) => (row.on_order === 0 ? <Unknown words="nothing" /> : formatQuantity(row.on_order)) },
    { label: "To order", numeric: true, cell: (row) => (row.to_order === null ? <Unknown words="no target" /> : formatQuantity(row.to_order)) },
    { label: `Worth, ${currency}`, numeric: true, cell: (row) => (row.value === null ? <Unknown words="no price" /> : formatMoney(row.value)) },
  ];
}

/**
 * The stock: how many products there are, how many need attention, and the table, the most urgent first. The buttons
 * load through show_stock itself. They stay in place and keep the focus while they load (aria-disabled, not disabled),
 * so a keyboard user doesn't lose their place.
 */
export function StockTableView({ view, busy, line, onLevel, onMore, onReorder }: StockTableViewProps) {
  const { products, low, out, rows, query } = view;
  const levels: { level: Level; label: string }[] = [
    { level: "all", label: `All ${formatQuantity(products)}` },
    { level: "low", label: `Low or out ${formatQuantity(low + out)}` },
    { level: "out", label: `Out ${formatQuantity(out)}` },
  ];
  const about = describeQuery(view);
  return (
    <main className="screen">
      <div>
        <h1>{`Stock: ${countOf(products, "product")}, ${formatQuantity(low)} low, ${formatQuantity(out)} out`}</h1>
        {about !== undefined && <p className="muted">{about}</p>}
      </div>
      <div className="buttons" role="group" aria-label="Which products to show">
        {levels.map(({ level, label }) => (
          <button key={level} type="button" aria-pressed={query.level === level} aria-disabled={busy || undefined} onClick={() => !busy && onLevel(level)}>
            {label}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p>{products === 0 ? "No product matches." : query.level === "out" ? "Nothing has run out." : "Nothing is low."}</p>
      ) : (
        <DataTable caption="Stock, the most urgent first" columns={columns(view.currency)} rows={rows} rowKey={(row) => row.code} />
      )}
      <div className="buttons">
        {view.next_cursor !== undefined && (
          <button type="button" aria-disabled={busy || undefined} onClick={() => !busy && onMore()}>
            Show more products
          </button>
        )}
        {low + out > 0 && (
          <button type="button" onClick={onReorder}>
            Order what is low
          </button>
        )}
      </div>
      <Status line={line} />
    </main>
  );
}
