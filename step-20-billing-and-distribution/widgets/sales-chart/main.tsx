import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { callTool, readFailure, readResult } from "../shared/call-tool";
import { Status, type Tone } from "../shared/status";
import { STOPPED, useScreen } from "../shared/use-screen";
import { type Grouping, type SalesSummaryView, nextSummaryArguments, shownMessage } from "./bars";
import { SalesChart } from "./SalesChart";
import "../shared/styles.css";

type StatusLine = { message: string; tone: Tone };

/**
 * The sales chart, linked to get_sales_summary. It draws the model's call's result, and a new
 * grouping calls get_sales_summary again through the host, as the signed-in person, for the same
 * months.
 */
function SalesChartScreen() {
  const { app, input, result, error, cancelled } = useScreen("Stockroom sales chart");
  const [view, setView] = useState<SalesSummaryView>();
  const [selected, setSelected] = useState<Grouping>("month");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<StatusLine>({ message: "Loading the sales…", tone: "info" });

  // Each result of the model's own call replaces what is shown.
  useEffect(() => {
    if (result === undefined) return;
    const outcome = readResult<SalesSummaryView>(result);
    if (outcome.ok) {
      setView(outcome.data);
      setSelected(outcome.data.group_by);
      setStatus({ message: shownMessage(outcome.data), tone: "info" });
    } else {
      setStatus({ message: outcome.message, tone: "error" });
    }
  }, [result]);

  async function groupBy(next: Grouping) {
    if (app === null || view === undefined || loading || next === view.group_by) return;
    setSelected(next);
    setLoading(true);
    setStatus({ message: `Loading the sales by ${next}…`, tone: "info" });
    const outcome = await callTool<SalesSummaryView>(app, "get_sales_summary", nextSummaryArguments(view, next, input?.limit));
    setLoading(false);
    if (!outcome.ok) {
      // A refusal keeps the chart shown, checks its grouping again and says why, in the tool's words.
      setSelected(view.group_by);
      return setStatus({ message: readFailure(outcome), tone: "error" });
    }
    setView(outcome.data);
    setSelected(outcome.data.group_by);
    setStatus({ message: shownMessage(outcome.data), tone: "info" });
  }

  if (view === undefined) {
    const message =
      error !== null ? "This screen couldn't connect. The answer in the chat has the same numbers." : cancelled ? STOPPED : status.message;
    return (
      <main className="screen">
        <Status message={message} tone={error === null ? status.tone : "error"} />
      </main>
    );
  }
  return <SalesChart view={view} selected={selected} loading={loading} status={status} onGroupBy={(next) => void groupBy(next)} />;
}

createRoot(document.getElementById("root") as HTMLElement).render(<SalesChartScreen />);
