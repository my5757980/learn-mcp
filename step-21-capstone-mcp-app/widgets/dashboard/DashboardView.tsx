import type { Dashboard, DashboardPart } from "../../src/screens/dashboard";
import { hasPeriod } from "../../src/shared/dashboard-parts";
import { DataTable } from "../shared/DataTable";
import { Panel } from "../shared/Panel";
import { type Line, Status } from "../shared/Status";
import { Marked, ToneMark } from "../shared/ToneMark";
import { shareOf } from "./bars";

/** The periods that the screen offers, in days. The model can ask for any other. */
const PERIODS = [7, 28, 90];

export interface DashboardViewProps {
  dashboard: Dashboard;
  /** True while another period is on its way. */
  busy: boolean;
  line: Line | undefined;
  onDays: (days: number) => void;
}

/**
 * The dashboard: the parts the model chose, in its order. The server has written out every amount, so this only draws
 * the three shapes a part can have. The period's buttons are there when a part depends on it.
 */
export function DashboardView({ dashboard, busy, line, onDays }: DashboardViewProps) {
  const { parts, days } = dashboard;
  return (
    <main className="screen">
      <h1>Inventory dashboard</h1>
      {parts.some((part) => hasPeriod(part.part)) && (
        <div className="buttons" role="group" aria-label="The period">
          {PERIODS.map((period) => (
            <button key={period} type="button" aria-pressed={period === days} aria-disabled={busy || undefined} onClick={() => !busy && onDays(period)}>
              {`${period} days`}
            </button>
          ))}
        </div>
      )}
      {parts.map((part) => (
        <Panel key={part.part} title={part.title} about={part.about}>
          <PartContent part={part} />
        </Panel>
      ))}
      <Status line={line} />
    </main>
  );
}

/** A part in its shape. */
function PartContent({ part }: { part: DashboardPart }) {
  switch (part.shape) {
    case "figures":
      return (
        <dl className="figures">
          {part.figures.map(({ label, value, note, tone }) => (
            <div className="figure" key={label}>
              <dt>{label}</dt>
              <dd className="figure-value">
                <ToneMark tone={tone} />
                {value}
              </dd>
              {note !== undefined && <dd className="muted">{note}</dd>}
            </div>
          ))}
        </dl>
      );
    case "bars":
      if (part.bars.length === 0) return <p>{part.empty}</p>;
      return (
        <ul className="bars">
          {part.bars.map((bar, index) => (
            <li key={index}>
              <div className="bar-words">
                <span>{bar.label}</span>
                <span>
                  {bar.note !== undefined && <span className="muted">{`${bar.note}, `}</span>}
                  {bar.value}
                </span>
              </div>
              {/* The words above say it all, so the bar itself is only for the eye. */}
              <div className="bar" aria-hidden="true" style={{ width: shareOf(bar.size, part.bars) }} />
            </li>
          ))}
        </ul>
      );
    case "table": {
      if (part.rows.length === 0) return <p>{part.empty}</p>;
      const columns = part.columns.map((column, index) => ({
        label: column.label,
        numeric: column.number,
        cell: (row: (typeof part.rows)[number]) =>
          index === 0 ? <Marked tone={row.tone}>{row.cells[index]}</Marked> : row.cells[index],
      }));
      return <DataTable caption={part.title} columns={columns} rows={part.rows} rowKey={(_, index) => String(index)} />;
    }
  }
}
