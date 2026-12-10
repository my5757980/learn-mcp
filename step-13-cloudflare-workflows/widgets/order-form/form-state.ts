import { MAX_LINES, MAX_QUANTITY, PRODUCT_CODE_PATTERN, isRealDate } from "../../src/shared/order-rules";
import { counted, groupDigits, money } from "../shared/format";
import type { Tone } from "../shared/tone";

// The order form's state (FR-010; contracts/screens-and-ci.md, "Order form"; data-model.md, "What
// each screen keeps while open"). Pure functions, so test/widgets/form-state.test.ts checks them
// in Node. The limits come from src/shared/order-rules.ts, which create_order's input schema uses
// too, so the form can't accept what the tool would refuse. create_order checks everything again.

export interface FormCustomer {
  customer_id: number;
  name: string;
  city: string;
}

export interface FormProduct {
  product_code: string;
  name: string;
  category: string;
  unit_price: string;
}

/** open_order_form's structured result (test/helpers/screen-types.ts checks it). */
export interface FormData {
  currency: string;
  today: string;
  customers: FormCustomer[];
  customers_left_out: number;
  products: FormProduct[];
  products_left_out: number;
  message?: string;
}

/** create_order's structured result: the order the form recorded. */
export interface SavedOrder {
  order_id: number;
  order_date: string;
  customer_id: number;
  customer: string;
  city: string;
  currency: string;
  lines: { product_code: string; product: string; quantity: number; unit_price: string; line_total: string }[];
  total: string;
  created_at: string;
}

/** One line as typed: the key stays with the line when others are removed. */
export interface Line {
  key: number;
  product_code: string;
  quantity: string;
}

/** The form's fields, as the person left them. */
export interface Draft {
  customer_id: string;
  lines: Line[];
  order_date: string;
}

/**
 * idle → sending → saved (final), refused (editable again), or unknown (final: no answer came back,
 * so the order may or may not have been recorded, and sending it again could record it twice).
 */
export type Phase = "idle" | "sending" | "saved" | "refused" | "unknown";

export interface FormState {
  today: string;
  draft: Draft;
  phase: Phase;
  /** True once a send was tried: from then on, each field shows its error. */
  checked: boolean;
  nextKey: number;
  /** Why the send failed: the tool's own words when it refused, or why no answer came back. */
  refusal?: string;
  saved?: SavedOrder;
}

export type Edit =
  | { kind: "customer"; value: string }
  | { kind: "date"; value: string }
  | { kind: "product"; key: number; value: string }
  | { kind: "quantity"; key: number; value: string }
  | { kind: "add-line" }
  | { kind: "remove-line"; key: number };

/** Each field's error, if it has one; lines are keyed by their key. */
export interface FieldErrors {
  customer?: string;
  lines?: string;
  date?: string;
  product: Record<number, string>;
  quantity: Record<number, string>;
}

/** create_order's arguments. A type, not an interface, so it passes as a plain record. */
export type CreateOrderArguments = {
  customer_id: number;
  lines: { product_code: string; quantity: number }[];
  order_date: string;
};

export const NO_ERRORS: FieldErrors = { product: {}, quantity: {} };

const WHOLE_NUMBER = /^\d+$/;

function newLine(key: number): Line {
  return { key, product_code: "", quantity: "1" };
}

/** A fresh form: no customer, one line of quantity 1, and today's date. */
export function initialState(data: FormData): FormState {
  return {
    today: data.today,
    draft: { customer_id: "", lines: [newLine(0)], order_date: data.today },
    phase: "idle",
    checked: false,
    nextKey: 1,
  };
}

/** True while the order is sending, and for good once it is saved or its outcome is unknown. */
export function isLocked(phase: Phase): boolean {
  return phase === "sending" || phase === "saved" || phase === "unknown";
}

/** Applies one edit. Nothing changes while the form is locked. */
export function edit(state: FormState, change: Edit): FormState {
  if (isLocked(state.phase)) return state;
  const { draft } = state;
  const onLine = (key: number, update: Partial<Line>) =>
    draft.lines.map((line) => (line.key === key ? { ...line, ...update } : line));
  switch (change.kind) {
    case "customer":
      return { ...state, draft: { ...draft, customer_id: change.value } };
    case "date":
      return { ...state, draft: { ...draft, order_date: change.value } };
    case "product":
      return { ...state, draft: { ...draft, lines: onLine(change.key, { product_code: change.value }) } };
    case "quantity":
      return { ...state, draft: { ...draft, lines: onLine(change.key, { quantity: change.value }) } };
    case "add-line":
      if (draft.lines.length >= MAX_LINES) return state;
      return { ...state, nextKey: state.nextKey + 1, draft: { ...draft, lines: [...draft.lines, newLine(state.nextKey)] } };
    case "remove-line":
      return { ...state, draft: { ...draft, lines: draft.lines.filter((line) => line.key !== change.key) } };
  }
}

/**
 * Which line's product takes the focus after the lines changed, given their keys before and after:
 * a new line, where the person types next, or the line that took a removed line's place (the last
 * line, if the removed one was last), since the focused "Remove" button went with its line.
 */
export function lineToFocus(before: number[], after: number[]): number | undefined {
  if (after.length > before.length) return after[after.length - 1];
  if (after.length === before.length || after.length === 0) return undefined;
  const removedAt = before.findIndex((key) => !after.includes(key));
  return after[Math.min(removedAt, after.length - 1)];
}

/** The rules of src/shared/order-rules.ts, each as the error beside its field. */
export function checkDraft(draft: Draft, today: string): FieldErrors {
  const errors: FieldErrors = { product: {}, quantity: {} };
  if (draft.customer_id === "") errors.customer = "Choose a customer.";
  if (draft.lines.length === 0) errors.lines = "Add at least one line.";
  else if (draft.lines.length > MAX_LINES) {
    errors.lines = `An order can have at most ${MAX_LINES} lines. Put the rest in another order.`;
  }
  const firstLine = new Map<string, number>();
  draft.lines.forEach((line, index) => {
    const earlier = firstLine.get(line.product_code);
    if (line.product_code === "") errors.product[line.key] = "Choose a product.";
    else if (!PRODUCT_CODE_PATTERN.test(line.product_code)) {
      errors.product[line.key] = `Product code ${JSON.stringify(line.product_code)} can't be ordered: codes are 1 to 32 letters, digits, - or _.`;
    } else if (earlier !== undefined) errors.product[line.key] = `${line.product_code} is already on line ${earlier + 1}.`;
    else firstLine.set(line.product_code, index);
    const quantity = Number(line.quantity);
    if (!WHOLE_NUMBER.test(line.quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      errors.quantity[line.key] = `Enter a whole number from 1 to ${groupDigits(String(MAX_QUANTITY))}.`;
    }
  });
  if (!isRealDate(draft.order_date)) errors.date = "Enter a real date, written YYYY-MM-DD.";
  else if (draft.order_date > today) errors.date = `The date can't be after today, ${today}.`;
  return errors;
}

export function countErrors(errors: FieldErrors): number {
  const fields = [errors.customer, errors.lines, errors.date].filter((error) => error !== undefined).length;
  return fields + Object.keys(errors.product).length + Object.keys(errors.quantity).length;
}

/** What the send button's description says is missing, in the fields' order; nothing when all is right. */
export function sendHint(errors: FieldErrors, draft: Draft): string | undefined {
  const parts: string[] = [];
  if (errors.customer !== undefined) parts.push("choose a customer");
  if (errors.lines !== undefined) parts.push(draft.lines.length === 0 ? "add a line" : `remove lines down to ${MAX_LINES}`);
  draft.lines.forEach((line, index) => {
    if (errors.product[line.key] !== undefined) parts.push(`fix line ${index + 1}'s product`);
    if (errors.quantity[line.key] !== undefined) parts.push(`fix line ${index + 1}'s quantity`);
  });
  if (errors.date !== undefined) parts.push("fix the date");
  return parts.length === 0 ? undefined : `Before recording: ${parts.join(", ")}.`;
}

/**
 * create_order's arguments for a checked draft. The date is always sent, today's included: left out,
 * create_order would use its own today, which is a day later for a form left open past midnight (UTC).
 */
export function createOrderArguments(draft: Draft): CreateOrderArguments {
  return {
    customer_id: Number(draft.customer_id),
    lines: draft.lines.map((line) => ({ product_code: line.product_code, quantity: Number(line.quantity) })),
    order_date: draft.order_date,
  };
}

/**
 * A send: from idle or refused, a draft with no errors moves to sending and gives the one
 * create_order call to make. While the form is locked, or with errors, there is no call.
 */
export function startSending(state: FormState): { state: FormState; call?: CreateOrderArguments } {
  if (isLocked(state.phase)) return { state };
  if (countErrors(checkDraft(state.draft, state.today)) > 0) return { state: { ...state, checked: true } };
  return {
    state: { ...state, checked: true, phase: "sending", refusal: undefined },
    call: createOrderArguments(state.draft),
  };
}

/**
 * The end of the one call: saved, which is final; refused, which leaves the form editable; or no
 * answer, which is final too, since the order may have been saved and a second send would repeat it.
 */
export function finishSending(
  state: FormState,
  outcome: { ok: true; order: SavedOrder } | { ok: false; message: string; answered: boolean },
): FormState {
  if (state.phase !== "sending") return state;
  if (outcome.ok) return { ...state, phase: "saved", saved: outcome.order };
  return { ...state, phase: outcome.answered ? "refused" : "unknown", refusal: outcome.message };
}

/** The status line for each state. */
export function statusOf(state: FormState): { message: string; tone: Tone } {
  if (state.phase === "saved" && state.saved !== undefined) {
    const order = state.saved;
    return {
      message: `Order ${order.order_id} recorded: ${counted(order.lines.length, "line", "lines")}, total ${money(order.total, order.currency)}.`,
      tone: "success",
    };
  }
  if (state.phase === "sending") return { message: "Recording the order…", tone: "info" };
  if (state.phase === "unknown") {
    return {
      message: `${state.refusal ?? ""} This order may or may not have been recorded: before recording it again, ask in the chat for the newest orders.`.trimStart(),
      tone: "error",
    };
  }
  if (state.checked && countErrors(checkDraft(state.draft, state.today)) > 0) {
    return { message: "The order wasn't sent: fix the fields marked below.", tone: "error" };
  }
  if (state.phase === "refused" && state.refusal !== undefined) return { message: state.refusal, tone: "error" };
  return { message: "Pick a customer and products, then record the order.", tone: "info" };
}

/** The one line the model is told about the new order (research R9), with stored names quoted as data. */
export function savedLine(order: SavedOrder): string {
  return (
    `The person recorded order ${order.order_id} in the order form: ${JSON.stringify(order.customer)}, ` +
    `${JSON.stringify(order.city)}, dated ${order.order_date}, ${counted(order.lines.length, "line", "lines")}, ` +
    `total ${money(order.total, order.currency)}.`
  );
}
