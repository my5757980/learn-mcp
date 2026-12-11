import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CUSTOMER_ERROR,
  DATE_ERROR,
  DATE_PATTERN,
  MAX_CUSTOMER_ID,
  MAX_LINES,
  MAX_QUANTITY,
  PRODUCT_CODE_PATTERN,
  PRODUCT_ERROR,
  QUANTITY_ERROR,
  isRealDate,
} from "../../src/shared/order-rules.ts";

// The rules for a new order are shared by create_order and the order form (research R4), so the
// form can't accept what the tool would refuse. The module must import nothing: the form's bundle
// would otherwise pull in server code.

describe("the shared order rules", () => {
  it("imports nothing", () => {
    const source = readFileSync(new URL("../../src/shared/order-rules.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/^\s*(import|export\s+\*|export\s+\{[^}]*\}\s+from)\b/m);
  });

  it("keeps step 08's limits", () => {
    expect(MAX_LINES).toBe(20);
    expect(MAX_QUANTITY).toBe(1_000);
    expect(MAX_CUSTOMER_ID).toBe(2_147_483_647);
  });

  it("accepts the product codes the catalog uses and refuses the rest", () => {
    for (const code of ["P-01", "P_1", "ABC123", "x".repeat(32)]) expect(PRODUCT_CODE_PATTERN.test(code)).toBe(true);
    for (const code of ["", "P 01", "P-01;", "x".repeat(33), "P/01"]) expect(PRODUCT_CODE_PATTERN.test(code)).toBe(false);
  });

  it("accepts only real calendar dates written YYYY-MM-DD", () => {
    for (const date of ["2026-12-07", "2024-02-29", "0001-01-01", "9999-12-31"]) expect(isRealDate(date)).toBe(true);
    for (const date of ["2026-02-30", "2026-13-01", "2025-02-29", "0000-01-01", "2026-1-01", "07-12-2026", ""]) {
      expect(isRealDate(date)).toBe(false);
    }
    expect(DATE_PATTERN.test("2026-12-07")).toBe(true);
  });

  it("words each refusal as create_order does", () => {
    expect(CUSTOMER_ERROR).toBe("customer_id must be a customer number, a whole number from 1 to 2147483647");
    expect(PRODUCT_ERROR).toBe("product_code must be a product code of 1 to 32 letters, digits, - or _, such as P-01");
    expect(QUANTITY_ERROR).toBe("quantity must be a whole number from 1 to 1,000");
    expect(DATE_ERROR).toBe("order_date must be a real date written YYYY-MM-DD, such as 2026-12-01");
  });
});
