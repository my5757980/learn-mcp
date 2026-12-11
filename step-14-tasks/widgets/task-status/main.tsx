import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { callTool, readFailure, textOf } from "../shared/call-tool";
import { Status, type Tone } from "../shared/status";
import { STOPPED, useScreen } from "../shared/use-screen";
import { TaskStatus } from "./TaskStatus";
import { ASK_EVERY_MS, type ReportStatusView, type TaskView, askingAbout, viewOf, viewOfResult } from "./view";
import "../shared/styles.css";

type StatusLine = { message: string; tone: Tone };

/**
 * The TaskStatus screen, linked to generate_sales_report and get_report_status (step 14). It draws
 * the model's call's result and, while the run is on its way, asks get_report_status about it every
 * 3 seconds through the host, as the signed-in person, until the report is saved or the run has ended.
 */
function TaskStatusScreen() {
  const { app, result, error, cancelled } = useScreen("Stockroom report status");
  const [view, setView] = useState<TaskView>();
  const [status, setStatus] = useState<StatusLine | null>(null);
  // Counts the answers, so each one sets off the next ask, even when nothing it shows has changed.
  const [answers, setAnswers] = useState(0);

  // Each result of the model's own call replaces what is shown. A task that has just started gives
  // only its handle, beside the result's fields.
  useEffect(() => {
    if (result === undefined) return;
    const taskId = (result as { taskId?: unknown }).taskId;
    setView(viewOfResult({ isError: result.isError, text: textOf(result), structuredContent: result.structuredContent, taskId }));
    setStatus(null);
  }, [result]);

  const runId = view === undefined ? null : askingAbout(view);
  useEffect(() => {
    if (app === null || runId === null) return;
    const timer = setTimeout(async () => {
      const outcome = await callTool<ReportStatusView>(app, "get_report_status", { run_id: runId });
      if (!outcome.ok) {
        // A refusal or no answer: the screen stops asking and says why. Asking in the chat starts again.
        setStatus({ message: readFailure(outcome), tone: "error" });
        return;
      }
      setView(viewOf(outcome.data));
      setStatus(null);
      setAnswers((count) => count + 1);
    }, ASK_EVERY_MS);
    return () => clearTimeout(timer);
  }, [app, runId, answers]);

  if (view === undefined) {
    const message =
      error !== null ? "This screen couldn't connect. The answer in the chat says how the report is going." : cancelled ? STOPPED : "Loading the report...";
    return (
      <main className="screen">
        <Status message={message} tone={error === null ? "info" : "error"} />
      </main>
    );
  }
  return <TaskStatus view={view} status={status} />;
}

createRoot(document.getElementById("root") as HTMLElement).render(<TaskStatusScreen />);
