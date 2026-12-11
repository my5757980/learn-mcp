import { describe, expect, it } from "vitest";
import { type Draft, type DraftLine, addToDraft, clearFromDraft } from "../../src/state/draft";

// Step 11: the draft's rules, without an object (specs/step-11-durable-objects/data-model.md,
// research R8). The limits are create_order's: at most 20 lines, each product once.

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
const EARLIER = NOW - 60_000;

/** A draft from a customer and [code, quantity] pairs. */
function draft(customer_id: number | null, lines: [string, number][], updated_at = EARLIER): Draft {
  return { customer_id, lines: lines.map(([product_code, quantity]) => ({ product_code, quantity })), updated_at };
}

/** `count` lines P-<from> onwards, one of each. */
function someLines(count: number, from = 1): DraftLine[] {
  return Array.from({ length: count }, (_, index) => ({ product_code: `P-${from + index}`, quantity: 1 }));
}

describe("addToDraft", () => {
  it("starts a draft with a customer", () => {
    expect(addToDraft(null, { customer_id: 12 }, NOW)).toEqual({
      ok: true,
      draft: draft(12, [], NOW),
      changes: [{ kind: "customer", from: null, to: 12 }],
    });
  });

  it("starts a draft with lines and no customer", () => {
    expect(addToDraft(null, { lines: [{ product_code: "P-01", quantity: 5 }] }, NOW)).toEqual({
      ok: true,
      draft: draft(null, [["P-01", 5]], NOW),
      changes: [{ kind: "added", product_code: "P-01", quantity: 5 }],
    });
  });

  it("replaces the customer and gives the old one, so the change can be undone", () => {
    expect(addToDraft(draft(12, [["P-01", 5]]), { customer_id: 7 }, NOW)).toEqual({
      ok: true,
      draft: draft(7, [["P-01", 5]], NOW),
      changes: [{ kind: "customer", from: 12, to: 7 }],
    });
  });

  it("appends a new product, and gives a product already there the new quantity", () => {
    const result = addToDraft(
      draft(12, [["P-01", 10]]),
      { lines: [{ product_code: "P-01", quantity: 25 }, { product_code: "P-03", quantity: 40 }] },
      NOW,
    );
    expect(result).toEqual({
      ok: true,
      draft: draft(12, [["P-01", 25], ["P-03", 40]], NOW),
      changes: [
        { kind: "quantity", product_code: "P-01", from: 10, to: 25 },
        { kind: "added", product_code: "P-03", quantity: 40 },
      ],
    });
  });

  it("keeps the lines in the order they were first added", () => {
    const result = addToDraft(draft(null, [["P-02", 1], ["P-01", 1]]), { lines: [{ product_code: "P-02", quantity: 9 }] }, NOW);
    expect(result.ok && result.draft?.lines.map((line) => line.product_code)).toEqual(["P-02", "P-01"]);
  });

  it("changes nothing, not even the time, when everything given is already in the draft", () => {
    const before = draft(12, [["P-01", 10]]);
    expect(addToDraft(before, { customer_id: 12, lines: [{ product_code: "P-01", quantity: 10 }] }, NOW)).toEqual({
      ok: true,
      draft: before,
      changes: [],
    });
  });

  it("accepts a 20th line", () => {
    const result = addToDraft({ customer_id: 1, lines: someLines(19), updated_at: EARLIER }, { lines: someLines(1, 50) }, NOW);
    expect(result.ok && result.draft?.lines).toHaveLength(20);
  });

  it("refuses a change that would make more than 20 lines, giving the counts", () => {
    const before: Draft = { customer_id: 12, lines: someLines(18), updated_at: EARLIER };
    expect(addToDraft(before, { customer_id: 7, lines: someLines(3, 50) }, NOW)).toEqual({
      ok: false,
      reason: "too_many_lines",
      current: 18,
      adding: 3,
    });
  });

  it("counts only the new products against the 20", () => {
    const before: Draft = { customer_id: 12, lines: someLines(20), updated_at: EARLIER };
    const result = addToDraft(before, { lines: [{ product_code: "P-1", quantity: 9 }] }, NOW);
    expect(result).toMatchObject({ ok: true, changes: [{ kind: "quantity", product_code: "P-1", from: 1, to: 9 }] });
  });

  it("never changes the draft it is given", () => {
    const before = draft(12, [["P-01", 10]]);
    const copy = structuredClone(before);
    addToDraft(before, { customer_id: 7, lines: [{ product_code: "P-01", quantity: 2 }, { product_code: "P-02", quantity: 3 }] }, NOW);
    expect(before).toEqual(copy);
  });
});

describe("clearFromDraft", () => {
  it("removes the products named, and names those that weren't in the draft", () => {
    expect(clearFromDraft(draft(12, [["P-01", 10], ["P-02", 5]]), ["P-02", "P-07"], NOW)).toEqual({
      draft: draft(12, [["P-01", 10]], NOW),
      changes: [
        { kind: "removed", product_code: "P-02", quantity: 5 },
        { kind: "not_in_draft", product_code: "P-07" },
      ],
    });
  });

  it("keeps the draft and its time when none of the products named is in it", () => {
    const before = draft(12, [["P-01", 10]]);
    expect(clearFromDraft(before, ["P-07"], NOW)).toEqual({
      draft: before,
      changes: [{ kind: "not_in_draft", product_code: "P-07" }],
    });
  });

  it("clears the whole draft, listing the customer and every line", () => {
    expect(clearFromDraft(draft(12, [["P-01", 10], ["P-02", 5]]), undefined, NOW)).toEqual({
      draft: null,
      changes: [
        { kind: "customer", from: 12, to: null },
        { kind: "removed", product_code: "P-01", quantity: 10 },
        { kind: "removed", product_code: "P-02", quantity: 5 },
      ],
    });
  });

  it("leaves no draft when the last line goes and no customer is set", () => {
    expect(clearFromDraft(draft(null, [["P-01", 10]]), ["P-01"], NOW)).toEqual({
      draft: null,
      changes: [{ kind: "removed", product_code: "P-01", quantity: 10 }],
    });
  });

  it("keeps a draft that still has its customer when the last line goes", () => {
    expect(clearFromDraft(draft(12, [["P-01", 10]]), ["P-01"], NOW)).toEqual({
      draft: draft(12, [], NOW),
      changes: [{ kind: "removed", product_code: "P-01", quantity: 10 }],
    });
  });

  it("has nothing to clear when there is no draft", () => {
    expect(clearFromDraft(null, undefined, NOW)).toEqual({ draft: null, changes: [] });
    expect(clearFromDraft(null, ["P-01"], NOW)).toEqual({ draft: null, changes: [] });
  });
});
