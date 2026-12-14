import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { callTool, readFailure, readResult } from "../shared/call-tool";
import { Status, type Tone } from "../shared/status";
import { STOPPED, useScreen } from "../shared/use-screen";
import { Dashboard } from "./Dashboard";
import { type DashboardView, type Preset, nextDashboardArguments, shownMessage } from "./view";
import "../shared/styles.css";

type StatusLine = { message: string; tone: Tone };

/**
 * The sales dashboard, linked to show_sales_dashboard (step 19). It draws the model's call's result,
 * and another period calls show_sales_dashboard again through the host, as the signed-in person, with
 * the same parts.
 */
function DashboardScreen() {
  const { app, input, result, error, cancelled } = useScreen("Stockroom sales dashboard");
  const [view, setView] = useState<DashboardView>();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<StatusLine>({ message: "Loading the dashboard…", tone: "info" });

  // Each result of the model's own call replaces what is shown.
  useEffect(() => {
    if (result === undefined) return;
    const outcome = readResult<DashboardView>(result);
    if (outcome.ok) {
      setView(outcome.data);
      setStatus({ message: shownMessage(outcome.data), tone: "info" });
    } else {
      setStatus({ message: outcome.message, tone: "error" });
    }
  }, [result]);

  async function changePeriod(preset: Preset) {
    if (app === null || view === undefined || loading) return;
    setLoading(true);
    setStatus({ message: "Loading the dashboard for the new period…", tone: "info" });
    const outcome = await callTool<DashboardView>(app, "show_sales_dashboard", nextDashboardArguments(view, preset, input));
    setLoading(false);
    // A refusal keeps the dashboard shown and says why, in the tool's words.
    if (!outcome.ok) return setStatus({ message: readFailure(outcome), tone: "error" });
    setView(outcome.data);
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
  // A new key per period, so the period picker starts from the period shown.
  return (
    <Dashboard
      key={`${view.period.from_month}:${view.period.to_month}:${view.period.preset ?? ""}`}
      view={view}
      loading={loading}
      status={status}
      onPeriod={(preset) => void changePeriod(preset)}
    />
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(<DashboardScreen />);
