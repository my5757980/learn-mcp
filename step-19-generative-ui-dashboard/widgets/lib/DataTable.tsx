import type { ReactNode, Ref } from "react";

// The library's table (step 19): every table on every screen. The first column is each row's
// heading, so a screen reader names the row by it. Cells are React nodes, so a stored name is shown as
// text and never run (book lesson 20.7). A wide table scrolls inside its own box, never the page.

export interface Column<Row> {
  /** The column's heading. */
  label: string;
  /** Aligned to the end, for numbers and amounts. */
  numeric?: boolean;
  /** Kept on one line, such as a date. */
  nowrap?: boolean;
  /** The row's cell in this column. */
  cell: (row: Row) => ReactNode;
}

export interface DataTableProps<Row> {
  /** The table's name. */
  caption: string;
  /** Hides the caption, for a screen that shows its own title above the scrolling box. */
  captionHidden?: boolean;
  /** Makes the box a named region a keyboard user can scroll, for a table that can be wide. */
  region?: string;
  columns: Column<Row>[];
  rows: Row[];
  /** Each row's React key, unique even when two names match. */
  rowKey: (row: Row) => string;
  /** A row's class, such as "large", or undefined. */
  rowClass?: (row: Row) => string | undefined;
  /** A last row under the others, such as the totals: its heading, then one cell per other column. */
  footer?: { label: string; cells: ReactNode[] };
  /** The box, for a screen that moves the focus to it. */
  boxRef?: Ref<HTMLDivElement>;
}

/** A cell's class from its column. */
function cellClass(column: { numeric?: boolean; nowrap?: boolean }): string | undefined {
  const names = [column.numeric ? "num" : "", column.nowrap ? "nowrap" : ""].filter(Boolean).join(" ");
  return names === "" ? undefined : names;
}

export function DataTable<Row>({ caption, captionHidden, region, columns, rows, rowKey, rowClass, footer, boxRef }: DataTableProps<Row>) {
  const scrollable = region === undefined ? {} : { role: "region", "aria-label": region, tabIndex: 0 };
  const [first, ...others] = columns;
  return (
    <div ref={boxRef} className="table-wrap" {...scrollable}>
      <table>
        <caption className={captionHidden ? "visually-hidden" : undefined}>{caption}</caption>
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
          {rows.map((row) => (
            <tr key={rowKey(row)} className={rowClass?.(row)}>
              <th scope="row">{first.cell(row)}</th>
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
