import { ReportSummary } from "../lib/ReportSummary";
import { Status, type Tone } from "../shared/status";
import { type MyPlanView, barOf, biggerPlansText, factsOf, limitText, titleOf } from "./view";

export interface PlanUsageProps {
  view: MyPlanView;
  /** True while the plan is being read again. */
  loading: boolean;
  status: { message: string; tone: Tone } | null;
  /** Opens the plans page in the person's browser, outside the chat. */
  onOpen: () => void;
  /** Reads the plan again, such as after paying. */
  onCheck: () => void;
}

/**
 * The plan and usage screen (step 20): the plan, the month as a bar with its numbers in words, and the day
 * the credits start again. It has no checkout: the one link opens the plans page in the browser, and a
 * server that may not show plans sends none, so the button isn't there.
 */
export function PlanUsage({ view, loading, status, onOpen, onCheck }: PlanUsageProps) {
  const limit = limitText(view);
  const bigger = biggerPlansText(view);
  return (
    <main className="screen">
      <h2>{titleOf(view)}</h2>
      {typeof view.note === "string" && <p>{view.note}</p>}
      <ReportSummary facts={factsOf(view)} progress={barOf(view)}>
        {limit !== null && <p className="status-error">{limit}</p>}
        {bigger !== null && <p className="muted">{bigger}</p>}
      </ReportSummary>
      <div className="row">
        {view.plans_page !== undefined && (
          <button type="button" onClick={onOpen}>
            Open the plans page
          </button>
        )}
        <button type="button" onClick={onCheck} disabled={loading}>
          Check again
        </button>
      </div>
      <Status message={status?.message ?? ""} tone={status?.tone ?? "info"} />
    </main>
  );
}
