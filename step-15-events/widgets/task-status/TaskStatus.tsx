import { Status, type Tone } from "../shared/status";
import type { Line, TaskView } from "./view";

export interface TaskStatusProps {
  /** What is shown. */
  view: TaskView;
  /** Why the last ask failed, or null. */
  status: { message: string; tone: Tone } | null;
}

/**
 * The TaskStatus screen (step 14; contracts/report-tools.md, "The TaskStatus screen"): the report
 * once it is saved, the run's progress while it is on its way, or why it ended. Names are React text,
 * so a product or customer name with markup in it stays text. The bar is a <progress> element with a
 * label, which screen readers announce.
 */
export function TaskStatus({ view, status }: TaskStatusProps) {
  return (
    <main className="screen">
      {view.kind === "started" && <p>The report has started. This screen shows how it is going.</p>}
      {view.kind !== "started" && view.title !== null && <h2>{view.title}</h2>}
      {view.kind === "progress" && (
        <>
          <p>
            <strong>{view.state}</strong>
            {`: ${view.step}.`}
          </p>
          {view.bar !== null && (
            <>
              <progress value={view.bar.read} max={view.bar.total} aria-label={view.bar.label} />
              <p className="muted">{view.bar.label}</p>
            </>
          )}
          {view.answerBy !== null && <p>{`The person who started it can answer until ${view.answerBy}.`}</p>}
        </>
      )}
      {view.kind === "report" && (
        <>
          {view.note !== null && <p className="muted">{view.note}</p>}
          <p>{`${view.totals.orders}, ${view.totals.units}, revenue ${view.totals.revenue}.`}</p>
          <Lines caption="Each month" name="Month" lines={view.months} />
          <Lines caption="Top products" name="Product" lines={view.products} />
          <Lines caption="Top customers" name="Customer" lines={view.customers} />
        </>
      )}
      {view.kind === "ended" && <Status message={view.message} tone="error" />}
      {status !== null && <Status message={status.message} tone={status.tone} />}
    </main>
  );
}

/** One of the report's lists, as a table: the name, its count, and its revenue. */
function Lines({ caption, name, lines }: { caption: string; name: string; lines: Line[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="table-wrap">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{name}</th>
            <th scope="col">Count</th>
            <th scope="col" className="num">
              Revenue
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.key}>
              <th scope="row">{line.label}</th>
              <td>{line.detail}</td>
              <td className="num nowrap">{line.revenue}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
