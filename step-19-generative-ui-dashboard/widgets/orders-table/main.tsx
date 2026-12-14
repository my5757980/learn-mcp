import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { callTool, readFailure, readResult } from "../shared/call-tool";
import { Status, type Tone } from "../shared/status";
import { STOPPED, useScreen } from "../shared/use-screen";
import { OrdersTable } from "./OrdersTable";
import { type OrdersOutput, addPage, nextPageArguments, shownMessage } from "./paging";
import "../shared/styles.css";

type StatusLine = { message: string; tone: Tone };

/**
 * The orders table, linked to list_orders. It draws the model's call's result, and "Show more
 * orders" calls list_orders again through the host, as the signed-in person, with the next cursor.
 */
function OrdersTableScreen() {
  const { app, result, error, cancelled } = useScreen("Stockroom orders table");
  const [view, setView] = useState<OrdersOutput>();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<StatusLine>({ message: "Loading the orders…", tone: "info" });

  // Each result of the model's own call replaces what is shown.
  useEffect(() => {
    if (result === undefined) return;
    const outcome = readResult<OrdersOutput>(result);
    if (outcome.ok) {
      setView(outcome.data);
      setStatus({ message: shownMessage(outcome.data), tone: "info" });
    } else {
      setStatus({ message: outcome.message, tone: "error" });
    }
  }, [result]);

  async function showMore() {
    if (app === null || view === undefined) return;
    setLoading(true);
    setStatus({ message: "Loading more orders…", tone: "info" });
    const outcome = await callTool<OrdersOutput>(app, "list_orders", nextPageArguments(view));
    setLoading(false);
    // A refusal keeps the orders already shown and says why, in the tool's own words.
    if (!outcome.ok) return setStatus({ message: readFailure(outcome), tone: "error" });
    const joined = addPage(view, outcome.data);
    if (!joined.ok) return setStatus({ message: joined.message, tone: "error" });
    setView(joined.view);
    setStatus({ message: shownMessage(joined.view), tone: "info" });
  }

  if (view === undefined) {
    const message =
      error !== null ? "This screen couldn't connect. The answer in the chat has the same orders." : cancelled ? STOPPED : status.message;
    return (
      <main className="screen">
        <Status message={message} tone={error === null ? status.tone : "error"} />
      </main>
    );
  }
  return <OrdersTable view={view} loading={loading} status={status} onMore={() => void showMore()} />;
}

createRoot(document.getElementById("root") as HTMLElement).render(<OrdersTableScreen />);
