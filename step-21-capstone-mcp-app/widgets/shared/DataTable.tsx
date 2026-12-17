import type { ReactNode } from "react";

// Every table on every screen. The first column is each row's heading, so a screen reader names the row by it. Cells are
// React nodes, so a stored name is shown as text and never run (book lesson 20.7). A wide table scrolls inside its own
// box, never the page, and a keyboard can scroll it because the box takes the focus.

export interface Column<Row> {
  /** The column's heading. */
  label: string;
  /** Aligned to the end, for quantities and amounts. */
  numeric?: boolean;
  /** Kept on one line, such as a date. */
  nowrap?: boolean;
  /** The row's cell in this column. */
  cell: (row: Row) => ReactNode;
}

export interface DataTableProps<Row> {
  /** The table's name. Screens show a heading of their own above it, so it is there for screen readers. */
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  /** Each row's React key, unique even when two names match. */
  rowKey: (row: Row, index: number) => string;
  /** A last row under the others, such as the total: its heading, then one cell per other column. */
  footer?: { label: string; cells: ReactNode[] };
}

/** A cell's class from its column. */
function cellClass(column: { numeric?: boolean; nowrap?: boolean }): string | undefined {
  const names = [column.numeric ? "num" : "", column.nowrap ? "nowrap" : ""].filter(Boolean).join(" ");
  return names === "" ? undefined : names;
}

export function DataTable<Row>({ caption, columns, rows, rowKey, footer }: DataTableProps<Row>) {
  const [first, ...others] = columns;
  return (
    <div className="table-wrap" role="region" aria-label={caption} tabIndex={0}>
      <table>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.label} scope="col" className={column.numeric ? "num" : undefined}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)}>
              <th scope="row">{first?.cell(row)}</th>
              {others.map((column) => (
                <td key={column.label} className={cellClass(column)}>
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer !== undefined && (
          <tfoot>
            <tr>
              <th scope="row">{footer.label}</th>
              {footer.cells.map((cell, index) => (
                <td key={others[index]?.label ?? index} className={cellClass(others[index] ?? {})}>
                  {cell}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** A cell with nothing known: a dash to the eye, and words to a screen reader. */
export function Unknown({ words = "not known" }: { words?: string }) {
  return (
    <>
      <span aria-hidden="true">–</span>
      <span className="visually-hidden">{words}</span>
    </>
  );
}
