import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { Dashboard } from "../../src/screens/dashboard";
import { callTool, readFailure } from "../shared/call-tool";
import type { Line } from "../shared/Status";
import { Waiting, useScreen } from "../shared/use-screen";
import { DashboardView } from "./DashboardView";
import "../shared/styles.css";

/** The dashboard, opened by show_inventory_dashboard. Another period asks the same tool for the same parts. */
function DashboardScreen() {
  const { app, view: dashboard, setView, waiting } = useScreen<Dashboard>("Stockroom dashboard", "Loading the dashboard…");
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<Line>();
  if (app === null || dashboard === undefined) return <Waiting line={waiting} />;

  async function show(days: number) {
    if (app === null || dashboard === undefined) return;
    setBusy(true);
    setLine({ message: "Loading…", tone: "info" });
    const parts = dashboard.parts.map((part) => part.part);
    const outcome = await callTool<Dashboard>(app, "show_inventory_dashboard", { parts, days });
    setBusy(false);
    // A refusal keeps the dashboard that is shown, and says why.
    if (!outcome.ok) return setLine({ message: readFailure(outcome), tone: "error" });
    setView(outcome.data);
    setLine(undefined);
  }

  return <DashboardView dashboard={dashboard} busy={busy} line={line} onDays={(days) => void show(days)} />;
}

createRoot(document.getElementById("root") as HTMLElement).render(<DashboardScreen />);
