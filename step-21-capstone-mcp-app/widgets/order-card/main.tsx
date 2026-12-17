import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { OrderCard } from "../../src/screens/order-card";
import { callTool } from "../shared/call-tool";
import { openLink, say, tellModel } from "../shared/chat";
import type { Line } from "../shared/Status";
import { Waiting, useScreen } from "../shared/use-screen";
import { type OpenForm, OrderCardView } from "./OrderCardView";
import "../shared/styles.css";

/**
 * The order card, opened by every tool that makes, shows or moves a purchase order. What the person does with their
 * own hands, sending the order and receiving the goods, it records itself. What needs a confirmation it asks the chat
 * for, because the confirmation is asked there.
 */
function OrderCardScreen() {
  const { app, view: order, setView, waiting } = useScreen<OrderCard>("Stockroom purchase order", "Loading the order…");
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<Line>();
  const [open, setOpen] = useState<OpenForm>(null);
  if (app === null || order === undefined) return <Waiting line={waiting} />;

  async function record(tool: string, args: Record<string, unknown>, done: string) {
    if (app === null || order === undefined || busy) return;
    setBusy(true);
    setLine({ message: "Saving…", tone: "info" });
    const outcome = await callTool<OrderCard>(app, tool, { order_number: order.number, ...args });
    setBusy(false);
    if (!outcome.ok) {
      const hint = outcome.answered ? "" : ` It may have been saved: ask for purchase order ${order.number} in the chat before you try again.`;
      return setLine({ message: outcome.message + hint, tone: "error" });
    }
    // The new card says what happened in its notices.
    setView(outcome.data);
    setLine(undefined);
    setOpen(null);
    await tellModel(app, `On the order card, the person ${done} purchase order ${order.number}. ${outcome.data.notices.join(" ")}`);
  }

  return (
    <OrderCardView
      order={order}
      busy={busy}
      line={line}
      open={open}
      onOpen={(form) => {
        setOpen(form);
        setLine(undefined);
      }}
      onSent={(expectedOn) => void record("mark_order_sent", expectedOn === undefined ? {} : { expected_on: expectedOn }, "marked as sent")}
      onDelivery={(lines) => void record("receive_delivery", { delivery_number: order.next_delivery, lines }, "received goods for")}
      onAsk={(text) => void say(app, text).then(setLine)}
      onLink={(url) =>
        void openLink(app, url).then((opened) =>
          setLine(opened ? undefined : { message: "The link didn't open here. Copy the message below it and send it yourself.", tone: "error" }),
        )
      }
    />
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(<OrderCardScreen />);
