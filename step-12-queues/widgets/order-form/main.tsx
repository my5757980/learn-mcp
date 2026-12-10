import type { App } from "@modelcontextprotocol/ext-apps";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { callTool, readResult } from "../shared/call-tool";
import { Status } from "../shared/status";
import { STOPPED, useScreen } from "../shared/use-screen";
import {
  type Edit,
  type FormData,
  type FormState,
  type SavedOrder,
  edit,
  finishSending,
  initialState,
  savedLine,
  startSending,
} from "./form-state";
import { OrderForm } from "./OrderForm";
import "../shared/styles.css";

/** How the chat heard about the new order (research R9), said under the saved order. */
const TOLD = {
  context: "The chat has been told this order's number.",
  message: "A message in the chat gives this order's number.",
  none: "The chat wasn't told about this order. Tell it the order's number if it should know.",
} as const;

/**
 * Tells the model about the order the form recorded (research R9): updateModelContext when the
 * host offers it, which adds no visible message, or else a chat message with the same line.
 */
async function tellModel(app: App, line: string): Promise<keyof typeof TOLD> {
  const host = app.getHostCapabilities();
  const content = [{ type: "text" as const, text: line }];
  try {
    if (host?.updateModelContext !== undefined) {
      await app.updateModelContext({ content });
      return "context";
    }
    if (host?.message !== undefined) {
      const sent = await app.sendMessage({ role: "user", content });
      return sent.isError === true ? "none" : "message";
    }
  } catch {
    // The order is saved either way; only the telling failed, and the note says so.
  }
  return "none";
}

/**
 * The order form, linked to open_order_form. It records the order with exactly one create_order
 * call per send, through the host as the signed-in person; create_order checks everything again.
 */
function OrderFormScreen() {
  const { app, result, error, cancelled } = useScreen("Stockroom order form");
  const [data, setData] = useState<FormData>();
  const [state, setState] = useState<FormState>();
  const [loadError, setLoadError] = useState<string>();
  const [told, setTold] = useState<keyof typeof TOLD>();
  // One call at a time, even if the button is pressed twice before React draws it disabled.
  const inFlight = useRef(false);

  useEffect(() => {
    if (result === undefined) return;
    const outcome = readResult<FormData>(result);
    if (!outcome.ok) return setLoadError(outcome.message);
    setData(outcome.data);
    // The form starts once; a later result never clears what the person typed or recorded.
    setState((current) => current ?? initialState(outcome.data));
  }, [result]);

  function change(next: Edit) {
    setState((current) => (current === undefined ? current : edit(current, next)));
  }

  async function send() {
    if (app === null || state === undefined || inFlight.current) return;
    const started = startSending(state);
    setState(started.state);
    if (started.call === undefined) return;
    inFlight.current = true;
    const outcome = await callTool<SavedOrder>(app, "create_order", started.call);
    inFlight.current = false;
    setState((current) =>
      current === undefined
        ? current
        : finishSending(current, outcome.ok ? { ok: true, order: outcome.data } : outcome),
    );
    if (outcome.ok) setTold(await tellModel(app, savedLine(outcome.data)));
  }

  if (data === undefined || state === undefined) {
    const failed = loadError !== undefined || error !== null;
    const message =
      loadError ??
      (error !== null ? "This screen couldn't connect. You can still give the order in the chat." : cancelled ? STOPPED : "Loading the order form…");
    return (
      <main className="screen">
        <Status message={message} tone={failed ? "error" : "info"} />
      </main>
    );
  }
  return (
    <OrderForm
      data={data}
      state={state}
      onEdit={change}
      onSend={() => void send()}
      note={told === undefined ? undefined : TOLD[told]}
    />
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(<OrderFormScreen />);
