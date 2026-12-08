import { useEffect, useRef } from "react";
import { MAX_LINES, MAX_QUANTITY } from "../../src/shared/order-rules";
import { groupDigits, money } from "../shared/format";
import { Status } from "../shared/status";
import {
  type Edit,
  type FormData,
  type FormState,
  NO_ERRORS,
  type SavedOrder,
  checkDraft,
  isLocked,
  lineToFocus,
  sendHint,
  statusOf,
} from "./form-state";

export interface OrderFormProps {
  data: FormData;
  state: FormState;
  onEdit: (change: Edit) => void;
  onSend: () => void;
  /** A line under the saved order: whether the chat was told its number. */
  note?: string;
}

/** The attributes that tie a field to its error, when it has one. */
function errorAttributes(id: string, error: string | undefined) {
  return error === undefined ? {} : { "aria-invalid": true, "aria-describedby": `${id}-error` };
}

function FieldError({ id, error }: { id: string; error: string | undefined }) {
  return error === undefined ? null : (
    <p id={`${id}-error`} className="field-error">
      {error}
    </p>
  );
}

/**
 * The order form (contracts/screens-and-ci.md, "Order form"). Every field has a label; each line's
 * labels name the line for screen readers; errors appear once a send was tried, each tied to its
 * field. The fields lock while the order is sending, and for good once it is saved or no answer
 * came back (it may have been saved). Names are React text,
 * so a name with markup in it stays text.
 */
export function OrderForm({ data, state, onEdit, onSend, note }: OrderFormProps) {
  const { draft, phase } = state;
  const errors = state.checked ? checkDraft(draft, state.today) : NO_ERRORS;
  const hint = state.checked ? sendHint(errors, draft) : undefined;
  const locked = isLocked(phase);
  const status = statusOf(state);

  // Keeping a keyboard user's place when the focused control goes away. A new line, or the line
  // that took a removed one's place, takes the focus (lineToFocus). Locking the form while it sends
  // drops the focus, so when the call ends the focus goes to the saved order's heading, or back to
  // the record button after a refusal. With no answer the form stays locked, so nothing takes the
  // focus and the status line says why. Nothing moves while the person is outside the screen.
  const keys = draft.lines.map((line) => line.key);
  const keysBefore = useRef(keys);
  const phaseBefore = useRef(phase);
  useEffect(() => {
    const line = lineToFocus(keysBefore.current, keys);
    const sent = phaseBefore.current === "sending" && phase !== "sending";
    keysBefore.current = keys;
    phaseBefore.current = phase;
    if (!document.hasFocus()) return;
    if (line !== undefined) document.getElementById(`product-${line}`)?.focus();
    if (sent && phase === "saved") document.getElementById("saved-heading")?.focus();
    if (sent && phase === "refused") document.getElementById("record")?.focus();
  });

  return (
    <main className="screen">
      {phase === "saved" && state.saved !== undefined && <SavedOrderView order={state.saved} />}
      {phase === "saved" && note !== undefined && <p className="muted">{note}</p>}
      {data.message !== undefined && <p className="muted">{data.message}</p>}
      <form
        className="order-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSend();
        }}
      >
        <fieldset className="form-body" disabled={locked}>
          <legend className="visually-hidden">New order</legend>
          <div className="field">
            <label htmlFor="customer">Customer</label>
            <select
              id="customer"
              value={draft.customer_id}
              {...errorAttributes("customer", errors.customer)}
              onChange={(event) => onEdit({ kind: "customer", value: event.target.value })}
            >
              <option value="">Choose a customer</option>
              {data.customers.map((customer) => (
                <option key={customer.customer_id} value={String(customer.customer_id)}>
                  {`${customer.name}, ${customer.city} (${customer.customer_id})`}
                </option>
              ))}
            </select>
            <FieldError id="customer" error={errors.customer} />
          </div>
          <fieldset>
            <legend>Lines</legend>
            {draft.lines.map((line, index) => {
              const productId = `product-${line.key}`;
              const quantityId = `quantity-${line.key}`;
              return (
                <div className="row" key={line.key}>
                  <div className="field">
                    <label htmlFor={productId}>
                      Product<span className="visually-hidden">{` on line ${index + 1}`}</span>
                    </label>
                    <select
                      id={productId}
                      value={line.product_code}
                      {...errorAttributes(productId, errors.product[line.key])}
                      onChange={(event) => onEdit({ kind: "product", key: line.key, value: event.target.value })}
                    >
                      <option value="">Choose a product</option>
                      {data.products.map((product) => (
                        <option key={product.product_code} value={product.product_code}>
                          {`${product.name} (${product.product_code}), ${money(product.unit_price, data.currency)}`}
                        </option>
                      ))}
                    </select>
                    <FieldError id={productId} error={errors.product[line.key]} />
                  </div>
                  <div className="field narrow">
                    <label htmlFor={quantityId}>
                      Quantity<span className="visually-hidden">{` on line ${index + 1}`}</span>
                    </label>
                    <input
                      id={quantityId}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={MAX_QUANTITY}
                      step={1}
                      value={line.quantity}
                      {...errorAttributes(quantityId, errors.quantity[line.key])}
                      onChange={(event) => onEdit({ kind: "quantity", key: line.key, value: event.target.value })}
                    />
                    <FieldError id={quantityId} error={errors.quantity[line.key]} />
                  </div>
                  {draft.lines.length > 1 && (
                    <button type="button" onClick={() => onEdit({ kind: "remove-line", key: line.key })}>
                      Remove<span className="visually-hidden">{` line ${index + 1}`}</span>
                    </button>
                  )}
                </div>
              );
            })}
            <FieldError id="lines" error={errors.lines} />
            {draft.lines.length < MAX_LINES ? (
              <button type="button" onClick={() => onEdit({ kind: "add-line" })}>
                Add a line
              </button>
            ) : (
              <p className="muted">{`${MAX_LINES} lines is the most one order can have.`}</p>
            )}
          </fieldset>
          <div className="field">
            <label htmlFor="order-date">Order date</label>
            <input
              id="order-date"
              type="date"
              max={state.today}
              value={draft.order_date}
              {...errorAttributes("order-date", errors.date)}
              onChange={(event) => onEdit({ kind: "date", value: event.target.value })}
            />
            <FieldError id="order-date" error={errors.date} />
          </div>
        </fieldset>
        <button id="record" type="submit" disabled={locked} aria-describedby={hint === undefined ? undefined : "send-hint"}>
          {phase === "sending" ? "Recording…" : phase === "saved" ? "Recorded" : "Record the order"}
        </button>
        {hint !== undefined && (
          <p id="send-hint" className="field-error">
            {hint}
          </p>
        )}
      </form>
      <Status message={status.message} tone={status.tone} />
    </main>
  );
}

/** The saved order: its number, customer, date, lines and total. */
function SavedOrderView({ order }: { order: SavedOrder }) {
  return (
    <section className="saved" aria-labelledby="saved-heading">
      {/* tabIndex -1: the form moves the focus here once the order is saved, but Tab skips it. */}
      <h2 id="saved-heading" tabIndex={-1}>{`Order ${order.order_id} recorded`}</h2>
      <p>{`${order.customer}, ${order.city}, dated ${order.order_date}.`}</p>
      <div className="table-wrap" role="region" aria-label="Order lines" tabIndex={0}>
        <table>
          <caption>{`The lines of order ${order.order_id}, in ${order.currency}.`}</caption>
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col" className="num">
                Quantity
              </th>
              <th scope="col" className="num">
                Price
              </th>
              <th scope="col" className="num">
                Line total
              </th>
            </tr>
          </thead>
          <tbody>
            {order.lines.map((line) => (
              <tr key={line.product_code}>
                <th scope="row">{`${line.product} (${line.product_code})`}</th>
                <td className="num">{groupDigits(String(line.quantity))}</td>
                <td className="num">{money(line.unit_price, order.currency)}</td>
                <td className="num">{money(line.line_total, order.currency)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td className="num" />
              <td className="num" />
              <td className="num">{money(order.total, order.currency)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
