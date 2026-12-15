import { MAX_LINES } from "../shared/order-rules";

// Step 11: a person's draft order and its rules (specs/step-11-durable-objects/data-model.md,
// research R8). Pure: the object passes in its stored draft and its clock and stores what comes
// back, so the rules are tested without an object. The limits are create_order's own
// (src/shared/order-rules.ts), so a draft can always become an order: at most 20 lines, each
// product once. The tools' input schemas check each code and quantity before anything gets here.

/** One line: a product code and a quantity from 1 to 1,000. */
export type DraftLine = { product_code: string; quantity: number };

/**
 * A draft holds no prices and no names: those are read from the company's own catalog whenever
 * the draft is shown, and the prices are fixed only when it becomes an order.
 */
export type Draft = {
  /** The customer's number, or null until one is set. */
  customer_id: number | null;
  /** In the order first added, each product once, at most MAX_LINES. */
  lines: DraftLine[];
  /** When it last changed, in milliseconds since the epoch. The 24 hours start here. */
  updated_at: number;
};

/** One change, with the old value where there was one, so the person can undo a mistake. */
export type DraftChange =
  | { kind: "customer"; from: number | null; to: number | null }
  | { kind: "added"; product_code: string; quantity: number }
  | { kind: "quantity"; product_code: string; from: number; to: number }
  | { kind: "removed"; product_code: string; quantity: number }
  | { kind: "not_in_draft"; product_code: string };

/** What add_to_draft asks for: a customer, lines, or both. */
export type DraftAddition = { customer_id?: number; lines?: DraftLine[] };

/** The draft after an addition (null only when there was none and nothing was given), or why not. */
export type AddOutcome =
  | { ok: true; draft: Draft | null; changes: DraftChange[] }
  | { ok: false; reason: "too_many_lines"; current: number; adding: number };

/** The draft after a clear: null when nothing is left. */
export type ClearOutcome = { draft: Draft | null; changes: DraftChange[] };

/**
 * Sets the customer and adds the lines. A product already in the draft gets the new quantity, and a
 * new one goes at the end. A change that would leave more than MAX_LINES lines changes nothing.
 * When nothing changes, the draft comes back as it was, with its time, because only a change starts
 * the 24 hours again.
 */
export function addToDraft(draft: Draft | null, addition: DraftAddition, now: number): AddOutcome {
  const lines = (draft?.lines ?? []).map((line) => ({ ...line }));
  const given = addition.lines ?? [];
  const adding = given.filter((line) => !lines.some((old) => old.product_code === line.product_code)).length;
  if (lines.length + adding > MAX_LINES) return { ok: false, reason: "too_many_lines", current: lines.length, adding };

  const changes: DraftChange[] = [];
  let customer = draft?.customer_id ?? null;
  if (addition.customer_id !== undefined && addition.customer_id !== customer) {
    changes.push({ kind: "customer", from: customer, to: addition.customer_id });
    customer = addition.customer_id;
  }
  for (const line of given) {
    const old = lines.find((existing) => existing.product_code === line.product_code);
    if (old === undefined) {
      lines.push({ product_code: line.product_code, quantity: line.quantity });
      changes.push({ kind: "added", product_code: line.product_code, quantity: line.quantity });
    } else if (old.quantity !== line.quantity) {
      changes.push({ kind: "quantity", product_code: line.product_code, from: old.quantity, to: line.quantity });
      old.quantity = line.quantity;
    }
  }
  if (changes.length === 0) return { ok: true, draft, changes };
  return { ok: true, draft: { customer_id: customer, lines, updated_at: now }, changes };
}

/**
 * Removes the products named, or with no codes the whole draft. A code that isn't in the draft is
 * reported, not refused. A draft left with no lines and no customer is no draft at all.
 */
export function clearFromDraft(draft: Draft | null, codes: readonly string[] | undefined, now: number): ClearOutcome {
  if (draft === null) return { draft: null, changes: [] };

  if (codes === undefined) {
    const changes: DraftChange[] = draft.customer_id === null ? [] : [{ kind: "customer", from: draft.customer_id, to: null }];
    for (const line of draft.lines) changes.push({ kind: "removed", product_code: line.product_code, quantity: line.quantity });
    return { draft: null, changes };
  }

  const changes: DraftChange[] = [];
  const kept: DraftLine[] = [];
  for (const line of draft.lines) {
    if (codes.includes(line.product_code)) {
      changes.push({ kind: "removed", product_code: line.product_code, quantity: line.quantity });
    } else {
      kept.push({ ...line });
    }
  }
  for (const code of codes) {
    if (!draft.lines.some((line) => line.product_code === code)) changes.push({ kind: "not_in_draft", product_code: code });
  }
  if (kept.length === draft.lines.length) return { draft, changes };
  if (kept.length === 0 && draft.customer_id === null) return { draft: null, changes };
  return { draft: { customer_id: draft.customer_id, lines: kept, updated_at: now }, changes };
}
