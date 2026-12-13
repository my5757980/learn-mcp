import { describe, expect, it } from "vitest";
import { checkRow, quoted, unknownCustomer, unknownProduct } from "../../src/imports/rows";
import { CUSTOMER_ERROR, DATE_ERROR, PRODUCT_ERROR, QUANTITY_ERROR } from "../../src/shared/order-rules";

// create_order's rules for one imported row (specs/step-12-queues/data-model.md, reason codes): the
// same limits and the same words as the tool, with today given, so the test never depends on the
// clock.

const TODAY = "2026-12-09";

const row = (values: Partial<Record<"order_date" | "customer_id" | "product_code" | "quantity", string>> = {}) => ({
  row: 2,
  order_date: "2026-11-02",
  customer_id: "7",
  product_code: "P-1",
  quantity: "3",
  ...values,
});

describe("checkRow", () => {
  it("turns a valid row into typed values", () => {
    expect(checkRow(row(), TODAY)).toEqual({
      ok: true,
      order: { order_date: "2026-11-02", customer_id: 7, product_code: "P-1", quantity: 3 },
    });
  });

  it("accepts today's date, the largest customer number and the largest quantity", () => {
    expect(checkRow(row({ order_date: TODAY, customer_id: "2147483647", quantity: "1000" }), TODAY)).toEqual({
      ok: true,
      order: { order_date: TODAY, customer_id: 2_147_483_647, product_code: "P-1", quantity: 1000 },
    });
  });

  it.each(["2026-02-30", "2026-13-01", "2026/11/02", "02-11-2026", "", "yesterday"])(
    "refuses the date %j with create_order's words",
    (order_date) => {
      expect(checkRow(row({ order_date }), TODAY)).toEqual({ ok: false, code: "order_date", reason: DATE_ERROR });
    },
  );

  it("refuses a date after today in UTC, naming both dates", () => {
    expect(checkRow(row({ order_date: "2027-01-05" }), TODAY)).toEqual({
      ok: false,
      code: "future_date",
      reason: "order_date 2027-01-05 is after today (2026-12-09, UTC)",
    });
  });

  it.each(["", "abc", "0", "-1", "1.5", "+7", "1e3", "2147483648"])("refuses the customer %j with create_order's words", (customer_id) => {
    expect(checkRow(row({ customer_id }), TODAY)).toEqual({ ok: false, code: "customer_id", reason: CUSTOMER_ERROR });
  });

  it.each(["", "P 1", "P/1", "x".repeat(33)])("refuses the product code %j with create_order's words", (product_code) => {
    expect(checkRow(row({ product_code }), TODAY)).toEqual({ ok: false, code: "product_code", reason: PRODUCT_ERROR });
  });

  it.each(["", "0", "1001", "2.5", "-3", "three"])("refuses the quantity %j with create_order's words", (quantity) => {
    expect(checkRow(row({ quantity }), TODAY)).toEqual({ ok: false, code: "quantity", reason: QUANTITY_ERROR });
  });

  it("reports the first rule a row breaks, in the columns' order", () => {
    expect(checkRow(row({ order_date: "soon", quantity: "0" }), TODAY)).toMatchObject({ code: "order_date" });
    expect(checkRow(row({ customer_id: "x", product_code: "P 1" }), TODAY)).toMatchObject({ code: "customer_id" });
    expect(checkRow(row({ product_code: "P 1", quantity: "0" }), TODAY)).toMatchObject({ code: "product_code" });
  });
});

describe("quoted", () => {
  // Every value a reason quotes has passed a rule that keeps it short and plain, so this is a second
  // guard (data-model.md): a quoted value is cut to 40 characters and loses its control characters.
  const control = (code: number) => String.fromCharCode(code);

  it("cuts a value to 40 characters", () => {
    expect(quoted("x".repeat(50))).toBe("x".repeat(40));
    expect(quoted("P-1")).toBe("P-1");
  });

  it("removes control characters", () => {
    expect(quoted(`P-1${control(9)}X${control(7)}Y${control(127)}`)).toBe("P-1XY");
  });

  it("is what the unknown customer and product reasons quote", () => {
    expect(unknownCustomer(2_147_483_647)).toBe("customer 2147483647 isn't one of this company's customers");
    expect(unknownProduct("y".repeat(50))).toBe(`product ${"y".repeat(40)} isn't in this company's catalog`);
  });
});
