import { describe, expect, it } from "vitest";
import type { ReorderForm } from "../../src/screens/reorder-form";
import { type Progress, ReorderFormView } from "../../widgets/reorder-form/ReorderFormView";
import { type Draft, type FormLine, type Group, isReady, readGroup, remarks, startDraft } from "../../widgets/reorder-form/draft";
import { draw, unused } from "./render";

const line = (code: string, changes: Partial<FormLine> = {}): FormLine => ({
  code,
  name: `Product ${code}`,
  unit: "bag",
  status: "low",
  on_hand: 2,
  on_order: 0,
  reorder_level: 5,
  target_level: 20,
  days_left: 3,
  suggested: 18,
  unit_price: "6500.00",
  ...changes,
});

const karim: Group = {
  supplier: { number: 1, name: "Karim Traders", minimum_order: "5000.00", delivery_days: 2 },
  lines: [line("RICE"), line("OIL", { unit: "tin", status: "out", on_hand: 0, suggested: 30, unit_price: null, days_left: 0 })],
};
const sohail: Group = { supplier: { number: 2, name: "Sohail Wholesale", minimum_order: "0.00", delivery_days: null }, lines: [line("SUGAR", { unit: "kg", suggested: 19.5, unit_price: "150.10" })] };

const form = (changes: Partial<ReorderForm> = {}): ReorderForm => ({
  currency: "PKR",
  approval_limit: "20000.00",
  groups: [karim, sohail],
  without_supplier: [],
  more: false,
  ...changes,
});

const typed = (quantities: Record<string, string>, prices: Record<string, string> = {}): Draft => ({ quantities, prices });

const drawn = (view: ReorderForm, draft = startDraft(view), progress: Record<number, Progress> = {}) =>
  draw(<ReorderFormView form={view} draft={draft} progress={progress} line={undefined} onDraft={unused} onOrder={unused} onShow={unused} />);

describe("what the reorder form sends", () => {
  it("starts with the suggested quantities, and nothing where there is no suggestion", () => {
    const start = startDraft(form({ groups: [{ ...karim, lines: [line("RICE"), line("TEA", { suggested: null }), line("SALT", { suggested: 0 })] }] }));
    expect(start).toEqual({ quantities: { RICE: "18", TEA: "", SALT: "" }, prices: {} });
  });

  it("is what create_purchase_order takes: no price where one is saved, and only the products with a quantity", () => {
    const read = readGroup(karim, typed({ RICE: "1,000", OIL: "" }));
    expect(read.lines).toEqual([{ product: "RICE", quantity: 1000 }]);
    expect([read.total, isReady(read)]).toEqual(["6500000.00", true]);
    const priced = readGroup(karim, typed({ RICE: "", OIL: "3" }, { OIL: "1,250.5" }));
    expect(priced.lines).toEqual([{ product: "OIL", quantity: 3, unit_price: "1250.5" }]);
    expect(priced.total).toBe("3751.50");
  });

  it("has the same total as the order will have, to the last paisa", () => {
    // 19.5 x 150.10 = 2926.95, and 0.333 x 150.10 = 49.9833, which the server rounds to 49.98.
    expect(readGroup(sohail, typed({ SUGAR: "19.5" })).total).toBe("2926.95");
    expect(readGroup(sohail, typed({ SUGAR: "0.333" })).total).toBe("49.98");
  });

  it("isn't sent with a mistake on it, or empty", () => {
    const wrong = readGroup(karim, typed({ RICE: "2.5", OIL: "3" }));
    expect(wrong.quantityErrors).toEqual({ RICE: "Whole bags only." });
    expect(wrong.priceErrors).toEqual({ OIL: "Type the price for one, such as 1250.50." });
    expect(isReady(wrong)).toBe(false);
    expect(readGroup(karim, typed({ RICE: "1", OIL: "1" }, { OIL: "0" })).priceErrors).toHaveProperty("OIL");
    expect(isReady(readGroup(karim, typed({ RICE: "0" })))).toBe(false);
  });

  it("comes with what the person should know first", () => {
    const about = (draft: Draft, group = karim) => remarks(form(), group, readGroup(group, draft));
    expect(about(typed({}))).toEqual(["Nothing is ordered yet."]);
    expect(about(typed({ RICE: "1" }))).toEqual([]);
    expect(about(typed({ RICE: "4" }))).toEqual(["Above the approval limit of 20,000.00 PKR, so a manager approves it first."]);
    expect(about(typed({ OIL: "1" }, { OIL: "560" }))).toEqual([
      "Below the smallest order they accept, 5,000.00 PKR.",
      "It has a price that isn't saved, so a manager approves it first.",
    ]);
  });
});

describe("the reorder form", () => {
  it("has a frame for each supplier, with what is left, what is suggested and what it costs", () => {
    const { words, html, buttons } = drawn(form());
    for (const said of [
      "Karim Traders",
      "Their terms: smallest order 5,000.00 PKR, delivers in about 2 days.",
      "low : 2 bags left, about 3 days, target 20",
      "out of stock : 0 tins left, target 20",
      "117,000.00 PKR",
      "Price for one, PKR",
      "Sohail Wholesale",
      "Total: 2,926.95 PKR",
      "Nothing goes to a supplier until you send it.",
    ]) {
      expect(words).toContain(said);
    }
    expect(html).toContain('value="18"');
    // The oil has no saved price, so that order can't be made before somebody types it.
    expect(buttons).toEqual(["Make this order"]);
  });

  it("shows how each order got on, and can't make one twice", () => {
    const made = drawn(form(), undefined, {
      1: { kind: "made", number: 12, status: "waiting_for_approval", total: "117000.00" },
      2: { kind: "unsure", message: "No answer came back. Look at the orders first." },
    });
    expect(made.words).toContain("Purchase order 12 is made: 117,000.00 PKR, waiting for approval.");
    expect(made.words).toContain("No answer came back. Look at the orders first.");
    expect(made.buttons).toEqual(["Show order 12"]);
    const refused = drawn(form({ groups: [sohail] }), undefined, { 2: { kind: "refused", message: "Too many changes." } });
    expect(refused.words).toContain("Too many changes.");
    expect(refused.buttons).toEqual(["Make this order"]);
    expect(drawn(form({ groups: [sohail] }), undefined, { 2: { kind: "sending" } }).buttons).toEqual([]);
  });

  it("names the products that nobody is saved for, and says when there are more", () => {
    const { words } = drawn(form({ groups: [], without_supplier: [line("TEA", { target_level: null })], more: true }));
    for (const said of ["No supplier yet", "Product TEA", "More products need an order"]) expect(words).toContain(said);
  });

  it("says so when nothing needs an order", () => {
    expect(drawn(form({ groups: [] })).words).toBe("Nothing needs an order Nothing is low that isn't on its way already.");
  });
});
