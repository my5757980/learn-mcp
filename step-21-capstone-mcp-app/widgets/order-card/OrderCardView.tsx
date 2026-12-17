import { useState } from "react";
import type { OrderCard } from "../../src/screens/order-card";
import { formatMoney } from "../../src/shared/money";
import { ORDER_STATUS_WORDS } from "../../src/shared/order-rules";
import { formatQuantity, quantityOf, unitWord } from "../../src/shared/units";
import { type Column, DataTable } from "../shared/DataTable";
import { Field, errorAttributes } from "../shared/Field";
import { Panel } from "../shared/Panel";
import { type Line, Status } from "../shared/Status";
import { Marked } from "../shared/ToneMark";
import { type OrderLine, type ReadDelivery, everythingCame, expectedLines, readDelivery } from "./delivery";

/** The form that is open under the order, if any. */
export type OpenForm = "sent" | "delivery" | null;

export interface OrderCardViewProps {
  order: OrderCard;
  /** True while a call is on its way. */
  busy: boolean;
  line: Line | undefined;
  open: OpenForm;
  onOpen: (form: OpenForm) => void;
  /** The order was sent to the supplier, or they gave a new day: YYYY-MM-DD, or nothing for their usual time. */
  onSent: (expectedOn: string | undefined) => void;
  onDelivery: (lines: ReadDelivery["lines"]) => void;
  /** Asks in the chat, where an approval and a cancellation are confirmed. */
  onAsk: (text: string) => void;
  onLink: (url: string) => void;
}

/** When something happened, in the person's own time. */
function when(at: string): string {
  return new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** The columns of the lines. What came is shown once something did. */
function columns(order: OrderCard): Column<OrderLine>[] {
  const started = order.lines.some((line) => line.received > 0);
  return [
    {
      label: "Product",
      cell: (line) => (
        <>
          {line.name}
          <br />
          <span className="muted">{line.code}</span>
        </>
      ),
    },
    { label: "Ordered", numeric: true, cell: (line) => quantityOf(line.ordered, line.unit) },
    ...(started
      ? [
          { label: "Came", numeric: true, cell: (line: OrderLine) => formatQuantity(line.received) },
          { label: "Still to come", numeric: true, cell: (line: OrderLine) => formatQuantity(line.expected) },
        ]
      : []),
    { label: "Price", numeric: true, cell: (line) => formatMoney(line.unit_price) },
    { label: "Total", numeric: true, cell: (line) => formatMoney(line.line_total) },
  ];
}

/**
 * One purchase order: where it stands, its lines, the message for the supplier, what this person can do next, and its
 * history. Only the buttons that would work are there, and the server checks each action again.
 */
export function OrderCardView(props: OrderCardViewProps) {
  const { order, busy, line, open, onOpen, onAsk } = props;
  const { can, number } = order;
  const isSent = order.status === "sent" || order.status === "partly_received";
  const columnsShown = columns(order);
  return (
    <main className="screen">
      <div className="card-head">
        <h1>{`Purchase order ${number}`}</h1>
        <Marked tone={order.late ? "bad" : order.status === "waiting_for_approval" ? "warning" : "plain"}>
          {ORDER_STATUS_WORDS[order.status]}
          {order.late && ", late"}
        </Marked>
      </div>
      {order.notices.map((notice) => (
        <p key={notice}>{notice}</p>
      ))}
      <dl className="facts">
        <div>
          <dt>Supplier</dt>
          <dd>{order.supplier.name}</dd>
          {order.supplier.phone !== null && <dd className="muted">{order.supplier.phone}</dd>}
        </div>
        <div>
          <dt>Total</dt>
          <dd className="total">{formatMoney(order.total, order.currency)}</dd>
        </div>
        <div>
          <dt>Made</dt>
          <dd>{`${when(order.ordered_at)}, by ${order.ordered_by}`}</dd>
        </div>
        {isSent && (
          <div>
            <dt>Expected</dt>
            <dd>{order.expected_on ?? "no day known"}</dd>
          </div>
        )}
        {order.note !== null && (
          <div>
            <dt>Note</dt>
            <dd>{order.note}</dd>
          </div>
        )}
      </dl>
      <DataTable
        caption={`The lines of purchase order ${number}`}
        columns={columnsShown}
        rows={order.lines}
        rowKey={(orderLine) => orderLine.code}
        footer={{ label: "Total", cells: [...columnsShown.slice(2).map(() => null), formatMoney(order.total)] }}
      />
      {order.whatsapp !== null && <Message whatsapp={order.whatsapp} onLink={props.onLink} sent={isSent} />}
      {order.status === "waiting_for_approval" && !can.approve && <p>A manager decides about this order.</p>}
      {open === null && (
        <div className="buttons">
          {can.approve && (
            <button type="button" className="main" disabled={busy} onClick={() => onAsk(`Approve purchase order ${number}.`)}>
              Approve
            </button>
          )}
          {can.send && (
            <button type="button" disabled={busy} onClick={() => onOpen("sent")}>
              {isSent ? "The supplier gave a new day" : "I have sent it"}
            </button>
          )}
          {can.receive && (
            <button type="button" disabled={busy} onClick={() => onOpen("delivery")}>
              Goods have come
            </button>
          )}
          {can.cancel && (
            <button type="button" disabled={busy} onClick={() => onAsk(`Cancel purchase order ${number}.`)}>
              {order.status === "waiting_for_approval" ? "Turn it down" : "Cancel the order"}
            </button>
          )}
        </div>
      )}
      {open === "sent" && <SentForm {...props} isSent={isSent} />}
      {open === "delivery" && <DeliveryForm {...props} />}
      <Status line={line} />
      <History order={order} />
    </main>
  );
}

/** The message that the person sends to the supplier: a button that opens it in WhatsApp, and the words to copy. */
function Message({ whatsapp, sent, onLink }: { whatsapp: NonNullable<OrderCard["whatsapp"]>; sent: boolean; onLink: (url: string) => void }) {
  const { link, message } = whatsapp;
  return (
    <Panel title="Message for the supplier" about={sent ? undefined : "The order goes nowhere until you send this yourself."}>
      {link !== null && (
        <div className="buttons">
          <button type="button" className={sent ? undefined : "main"} onClick={() => onLink(link)}>
            {sent ? "Open it in WhatsApp again" : "Open it in WhatsApp"}
          </button>
        </div>
      )}
      <details open={link === null}>
        <summary>{link === null ? "It is too long for a WhatsApp link, so copy it" : "Read or copy the message"}</summary>
        <textarea readOnly rows={Math.min(12, message.split("\n").length)} value={message} aria-label="The message" onFocus={(event) => event.target.select()} />
      </details>
    </Panel>
  );
}

/** Asks when the goods should come, and records that the order was sent. */
function SentForm({ busy, isSent, onSent, onOpen }: OrderCardViewProps & { isSent: boolean }) {
  const [day, setDay] = useState("");
  return (
    <Panel
      title={isSent ? "The new day" : "You have sent it to the supplier"}
      about={isSent ? undefined : "Without a day, it is the supplier's usual delivery time from today."}
    >
      <form
        className="line-entry"
        onSubmit={(event) => {
          event.preventDefault();
          onSent(day === "" ? undefined : day);
        }}
      >
        <Field id="expected-on" label="The goods should come on">
          <input id="expected-on" type="date" required={isSent} value={day} onChange={(event) => setDay(event.target.value)} />
        </Field>
        <button type="submit" className="main" disabled={busy}>
          {isSent ? "Save the day" : "Mark as sent"}
        </button>
        <button type="button" disabled={busy} onClick={() => onOpen(null)}>
          Back
        </button>
      </form>
    </Panel>
  );
}

/** Asks what came, starting from everything that should, and records it in stock. */
function DeliveryForm({ order, busy, onDelivery, onOpen }: OrderCardViewProps) {
  const [typed, setTyped] = useState(() => everythingCame(order));
  const { lines, errors } = readDelivery(order, typed);
  const ready = lines.length > 0 && Object.keys(errors).length === 0;
  return (
    <Panel title={`Delivery ${order.next_delivery}`} about="Type what really came. It is added to the stock.">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) onDelivery(lines);
        }}
      >
        <ul className="lines">
          {expectedLines(order).map((line) => {
            const id = `came-${line.code}`;
            return (
              <li className="line" key={line.code}>
                <span>{line.name}</span>
                <div className="line-entry">
                  <Field
                    id={id}
                    label={
                      <>
                        {unitWord(2, line.unit)} that came<span className="visually-hidden">{`, ${line.name}`}</span>
                      </>
                    }
                    error={errors[line.code]}
                  >
                    <input
                      id={id}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={typed[line.code] ?? ""}
                      {...errorAttributes(id, errors[line.code])}
                      onChange={(event) => setTyped({ ...typed, [line.code]: event.target.value })}
                    />
                  </Field>
                  <span className="line-total muted">{`of ${formatQuantity(line.expected)} expected`}</span>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="buttons">
          <button type="submit" className="main" disabled={busy || !ready}>
            Add it to the stock
          </button>
          <button type="button" disabled={busy} onClick={() => onOpen(null)}>
            Back
          </button>
        </div>
      </form>
    </Panel>
  );
}

/** Everything that happened to the order, the first thing first. */
function History({ order }: { order: OrderCard }) {
  return (
    <details>
      <summary>{`History (${order.history.length})`}</summary>
      <ol className="history">
        {order.history.map((event, index) => (
          <li key={index}>
            {ORDER_STATUS_WORDS[event.status]}
            {event.delivery_number !== null && `, delivery ${event.delivery_number}`}
            {event.expected_on !== null && `, expected on ${event.expected_on}`}
            <br />
            <span className="muted">{`${when(event.at)}, by ${event.by}`}</span>
            {event.note !== null && (
              <>
                <br />
                {event.note}
              </>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
