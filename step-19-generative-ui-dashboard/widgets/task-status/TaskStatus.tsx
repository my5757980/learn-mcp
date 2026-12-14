import { DataTable } from "../lib/DataTable";
import { ReportSummary } from "../lib/ReportSummary";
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
 * label, which screen readers announce. Since step 19 it is built from the widget library's report and
 * table (widgets/lib/).
 */
export function TaskStatus({ view, status }: TaskStatusProps) {
  return (
    <main className="screen">
      {view.kind === "started" && <p>The report has started. This screen shows how it is going.</p>}
      {view.kind !== "started" && view.title !== null && <h2>{view.title}</h2>}
      {view.kind === "progress" && (
        <ReportSummary
          lead={
            <>
              <strong>{view.state}</strong>
              {`: ${view.step}.`}
            </>
          }
          facts={[]}
          progress={view.bar === null ? null : { value: view.bar.read, max: view.bar.total, label: view.bar.label }}
        >
          {view.answerBy !== null && <p>{`The person who started it can answer until ${view.answerBy}.`}</p>}
        </ReportSummary>
      )}
      {view.kind === "report" && (
        <>
          {view.note !== null && <p className="muted">{view.note}</p>}
          <ReportSummary lead={`${view.totals.orders}, ${view.totals.units}, revenue ${view.totals.revenue}.`} facts={[]}>
            <Lines caption="Each month" name="Month" lines={view.months} />
            <Lines caption="Top products" name="Product" lines={view.products} />
            <Lines caption="Top customers" name="Customer" lines={view.customers} />
          </ReportSummary>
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
    <DataTable
      caption={caption}
      columns={[
        { label: name, cell: (line: Line) => line.label },
        { label: "Count", cell: (line: Line) => line.detail },
        { label: "Revenue", numeric: true, nowrap: true, cell: (line: Line) => line.revenue },
      ]}
      rows={lines}
      rowKey={(line) => line.key}
    />
  );
}
