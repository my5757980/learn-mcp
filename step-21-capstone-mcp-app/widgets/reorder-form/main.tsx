import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { OrderCard } from "../../src/screens/order-card";
import type { ReorderForm } from "../../src/screens/reorder-form";
import { callTool } from "../shared/call-tool";
import { say, tellModel } from "../shared/chat";
import type { Line } from "../shared/Status";
import { Waiting, useScreen } from "../shared/use-screen";
import { type Progress, ReorderFormView } from "./ReorderFormView";
import { type Draft, type Group, readGroup, startDraft } from "./draft";
import "../shared/styles.css";

/**
 * The reorder form, opened by open_reorder_form. Each press makes one supplier's order with one call of
 * create_purchase_order, as the signed-in person, and the server checks everything on it again.
 */
function ReorderFormScreen() {
  const { app, view: form, waiting } = useScreen<ReorderForm>("Stockroom reorder form", "Loading what to order…");
  const [typed, setTyped] = useState<Draft>();
  const [progress, setProgress] = useState<Record<number, Progress>>({});
  const [line, setLine] = useState<Line>();
  // The suppliers whose order is on its way: a second press arrives before React has locked the button.
  const sending = useRef(new Set<number>());
  if (app === null || form === undefined) return <Waiting line={waiting} />;
  const draft = typed ?? startDraft(form);

  async function order(group: Group) {
    const { number: supplier } = group.supplier;
    if (app === null || sending.current.has(supplier)) return;
    sending.current.add(supplier);
    const move = (next: Progress) => setProgress((current) => ({ ...current, [supplier]: next }));
    move({ kind: "sending" });
    const { lines } = readGroup(group, draft);
    const outcome = await callTool<OrderCard>(app, "create_purchase_order", { supplier: String(supplier), lines });
    if (!outcome.ok && !outcome.answered) {
      // The button stays locked: pressing it again could make the same order twice.
      return move({ kind: "unsure", message: `${outcome.message} The order may have been made: look at the orders in the chat first.` });
    }
    sending.current.delete(supplier);
    if (!outcome.ok) return move({ kind: "refused", message: outcome.message });
    const { number, status, total, notices } = outcome.data;
    move({ kind: "made", number, status, total });
    await tellModel(app, `On the reorder form, the person made purchase order ${number}. ${notices.join(" ")}`);
  }

  return (
    <ReorderFormView
      form={form}
      draft={draft}
      progress={progress}
      line={line}
      onDraft={setTyped}
      onOrder={(group) => void order(group)}
      onShow={(orderNumber) => void say(app, `Show purchase order ${orderNumber}.`).then(setLine)}
    />
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(<ReorderFormScreen />);
