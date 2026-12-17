import { describe, expect, it } from "vitest";
import { MONEY_PATTERN, amountText, compareAmounts, formatMoney, hundredths, lineTotal, orderTotal } from "../../src/shared/money";
import { UNITS, changeOf, formatQuantity, isCounted, quantityOf } from "../../src/shared/units";
import { asOwner } from "../helpers/pg";

// Amounts and quantities. The server and the screens share these functions, so one wrong rounding would show the same
// wrong total everywhere.

describe("amounts of money", () => {
  it("are read and written in whole hundredths", () => {
    expect([hundredths("10000.5"), hundredths("0.05"), hundredths("7")]).toEqual([1_000_050n, 5n, 700n]);
    expect([amountText(1_000_050n), amountText(5n), amountText(0n)]).toEqual(["10000.50", "0.05", "0.00"]);
  });

  it("multiply as the database does, so the total on the form is the total on the order", async () => {
    // Half a hundredth goes up, also where floating point would lose it: 1.005 times 100, 2.675 times 1.
    const lines: [number, string][] = [
      [0.1, "0.05"],
      [0.3, "0.05"],
      [1.005, "100"],
      [2.675, "1"],
      [0.001, "5"],
      [0.001, "4.99"],
      [333.333, "3.33"],
      [19.999, "0.25"],
      [1_000_000, "9999999999.99"],
    ];
    const { rows } = await asOwner((owner) =>
      owner.query<{ total: string }>(
        "SELECT round(line.quantity * line.price, 2)::text AS total FROM unnest($1::numeric[], $2::numeric[]) WITH ORDINALITY AS line(quantity, price, place) ORDER BY line.place",
        [lines.map(([quantity]) => quantity), lines.map(([, price]) => price)],
      ),
    );
    expect(lines.map(([quantity, price]) => amountText(lineTotal(quantity, price)))).toEqual(rows.map((row) => row.total));
  });

  it("add up without floating point, each line rounded first", () => {
    expect(orderTotal([])).toBe("0.00");
    expect(orderTotal([{ quantity: 1, unit_price: "0.1" }, { quantity: 1, unit_price: "0.2" }])).toBe("0.30");
    expect(orderTotal(Array.from({ length: 3 }, () => ({ quantity: 0.1, unit_price: "0.05" })))).toBe("0.03");
  });

  it("are compared by their value, not as text", () => {
    expect(compareAmounts("20000", "20000.00")).toBe(0);
    expect(compareAmounts("9", "10")).toBeLessThan(0);
    expect(compareAmounts("20000.01", "20000")).toBeGreaterThan(0);
  });

  it("are written for people with commas, two decimals and the currency", () => {
    expect(formatMoney("12450", "PKR")).toBe("12,450.00 PKR");
    expect(formatMoney("1234567.8")).toBe("1,234,567.80");
    expect(formatMoney("999.99")).toBe("999.99");
    expect(formatMoney("0.00", "AED")).toBe("0.00 AED");
  });

  it("are taken only as plain digits, with up to two decimals", () => {
    for (const amount of ["0", "1250", "99.5", "99.50", "9999999999.99"]) expect(amount).toMatch(MONEY_PATTERN);
    for (const amount of ["", "-1", "1,250", "1.234", "12345678901", ".5", "5.", "1e3", " 1", "1\n", "Rs 5", "١٢"]) expect(amount).not.toMatch(MONEY_PATTERN);
  });
});

describe("quantities", () => {
  it("are written with the unit's right word", () => {
    expect([quantityOf(1, "box"), quantityOf(12, "box"), quantityOf(0, "tin")]).toEqual(["1 box", "12 boxes", "0 tins"]);
    expect([quantityOf(1, "dozen"), quantityOf(3, "dozen"), quantityOf(2.5, "kg"), quantityOf(0.5, "litre")]).toEqual(["1 dozen", "3 dozen", "2.5 kg", "0.5 litres"]);
    expect([changeOf(12, "box"), changeOf(-3, "box"), changeOf(-1, "box"), changeOf(0, "box")]).toEqual(["+12 boxes", "-3 boxes", "-1 box", "0 boxes"]);
  });

  it("have commas, and no more than the three decimals that are stored", () => {
    expect([formatQuantity(1250), formatQuantity(0.1 + 0.2), formatQuantity(180.125)]).toEqual(["1,250", "0.3", "180.125"]);
  });

  it("are whole numbers, but for what is weighed or measured", () => {
    expect(UNITS.filter((unit) => !isCounted(unit))).toEqual(["kg", "litre", "metre", "yard"]);
  });
});
