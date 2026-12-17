import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { StockTable } from "../../src/screens/stock-table";
import { callTool, readFailure } from "../shared/call-tool";
import { say } from "../shared/chat";
import type { Line } from "../shared/Status";
import { Waiting, useScreen } from "../shared/use-screen";
import { StockTableView } from "./StockTableView";
import { type Level, atLevel, nextPage, withNextPage } from "./paging";
import "../shared/styles.css";

/** The stock table, opened by show_stock. It calls the same tool again for another level or the next page. */
function StockTableScreen() {
  const { app, view, setView, waiting } = useScreen<StockTable>("Stockroom stock table", "Loading the stock…");
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<Line>();
  if (app === null || view === undefined) return <Waiting line={waiting} />;

  async function load(args: Record<string, unknown>, show: (next: StockTable) => StockTable) {
    if (app === null) return;
    setBusy(true);
    setLine({ message: "Loading…", tone: "info" });
    const outcome = await callTool<StockTable>(app, "show_stock", args);
    setBusy(false);
    // A refusal keeps what is shown and says why, in the tool's own words.
    if (!outcome.ok) return setLine({ message: readFailure(outcome), tone: "error" });
    setView(show(outcome.data));
    setLine(undefined);
  }

  return (
    <StockTableView
      view={view}
      busy={busy}
      line={line}
      onLevel={(level: Level) => void load(atLevel(view, level), (next) => next)}
      onMore={() => void load(nextPage(view), (next) => withNextPage(view, next))}
      onReorder={() => void say(app, "Open the reorder form with what is low.").then(setLine)}
    />
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(<StockTableScreen />);
