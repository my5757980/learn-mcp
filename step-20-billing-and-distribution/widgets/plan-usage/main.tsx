import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { callTool, readFailure, readResult } from "../shared/call-tool";
import { Status, type Tone } from "../shared/status";
import { STOPPED, useScreen } from "../shared/use-screen";
import { PlanUsage } from "./PlanUsage";
import type { MyPlanView } from "./view";
import "../shared/styles.css";

type StatusLine = { message: string; tone: Tone };

/**
 * The plan and usage screen, linked to get_my_plan (step 20). It draws the model's call's result, and
 * "Check again" calls get_my_plan through the host, as the signed-in person. The plans page opens with
 * the host's own open-link request: the host may refuse, and then the address is shown to copy.
 */
function PlanUsageScreen() {
  const { app, result, error, cancelled } = useScreen("Stockroom plan and usage");
  const [view, setView] = useState<MyPlanView>();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<StatusLine | null>(null);

  // Each result of the model's own call replaces what is shown.
  useEffect(() => {
    if (result === undefined) return;
    const outcome = readResult<MyPlanView>(result);
    if (outcome.ok) setView(outcome.data);
    setStatus(outcome.ok ? null : { message: outcome.message, tone: "error" });
  }, [result]);

  async function openPlans(url: string) {
    if (app === null) return;
    const { isError } = await app.openLink({ url }).catch(() => ({ isError: true }));
    setStatus(
      isError === true
        ? { message: `This app didn't open the page. Open it in your browser: ${url}`, tone: "error" }
        : { message: "The plans page is open in your browser. Come back and press Check again.", tone: "info" },
    );
  }

  async function checkAgain() {
    if (app === null || loading) return;
    setLoading(true);
    const outcome = await callTool<MyPlanView>(app, "get_my_plan", {});
    setLoading(false);
    // A refusal keeps what is shown and says why, in the tool's words.
    if (!outcome.ok) return setStatus({ message: readFailure(outcome), tone: "error" });
    setView(outcome.data);
    setStatus({ message: "This is the plan and the usage now.", tone: "info" });
  }

  if (view === undefined) {
    const message =
      error !== null
        ? "This screen couldn't connect. The answer in the chat has the same numbers."
        : cancelled
          ? STOPPED
          : (status?.message ?? "Loading the plan…");
    return (
      <main className="screen">
        <Status message={message} tone={error === null ? (status?.tone ?? "info") : "error"} />
      </main>
    );
  }
  const { plans_page } = view;
  return (
    <PlanUsage
      view={view}
      loading={loading}
      status={status}
      onOpen={() => plans_page !== undefined && void openPlans(plans_page)}
      onCheck={() => void checkAgain()}
    />
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(<PlanUsageScreen />);
