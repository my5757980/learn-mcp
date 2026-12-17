import { describe, expect, it } from "vitest";
import { readHeader } from "../../src/imports/csv";
import { COLUMNS } from "../../src/imports/kinds";
import { problemWith, readCountRow, readPriceRow, readProductRow } from "../../src/imports/rows";
import { newProductInput } from "../../src/tools/inputs";

// What a row says, by the rules of the single tools.

const ALL = "name,unit,code,category,other_names,reorder_level,target_level,supplier,unit_price,opening_stock";
const product = (given: string, header = ALL) => readProductRow(readHeader("products", header), given);
const price = (given: string) => readPriceRow(readHeader("supplier_prices", "product,unit_price"), given);
const count = (given: string) => readCountRow(readHeader("stock_count", "product,counted"), given);

describe("a product's row", () => {
  it("comes to the same as a call of add_product", () => {
    expect(product('Basmati  rice 25 kg,Bag,rice25,Rice and flour,chawal; basmati | ,5,20,Karim Traders,"6,500.50",12')).toEqual({
      value: {
        name: "Basmati rice 25 kg",
        unit: "bag",
        code: "RICE25",
        category: "Rice and flour",
        other_names: ["chawal", "basmati"],
        reorder_level: 5,
        target_level: 20,
        supplier: "Karim Traders",
        unit_price: "6500.50",
        opening_stock: 12,
      },
    });
    expect(product("Salt,pack,,,,,,,,")).toEqual({ value: { name: "Salt", unit: "pack" } });
  });

  it("may have every column that add_product has an argument for, and no other", () => {
    const { needed, optional } = COLUMNS.products;
    expect([...needed, ...optional].toSorted()).toEqual(Object.keys(newProductInput.shape).toSorted());
  });

  it.each([
    ["no name", ",bag,,,,,,,,", "name must be text of 1 to 120 characters"],
    ["no unit", "Salt,,,,,,,,,", "unit must be one of piece, pair, dozen"],
    ["a unit nobody knows", "Salt,bori,,,,,,,,", "unit must be one of piece, pair, dozen"],
    ["words for a number", "Salt,pack,,,,five,,,,", "reorder_level must be a number from 0 to 1,000,000"],
    ["less than nothing", "Salt,pack,,,,,,,,-1", "opening_stock must be a number from 0 to 1,000,000"],
    ["a code with a space", "Salt,pack,SA LT,,,,,,,", "code must start with a letter or a digit"],
    ["a price with three decimals", "Salt,pack,,,,,,1,9.999,", "unit_price must be an amount"],
    ["a price and nobody who asks it", "Salt,pack,,,,,,,90,", "unit_price needs supplier"],
  ])("can't be used with %s", (_, given, words) => {
    expect(product(given).problem).toContain(words);
  });
});

describe("a number", () => {
  it.each([
    ["1250", 1250],
    ['"1,250"', 1250],
    ['"1,06,400"', 106400],
    ['"1,06,400.5"', 106400.5],
    ["0", 0],
    ["12.125", 12.125],
  ])("may be written %s", (text, value) => {
    expect(count(`RICE,${text}`)).toEqual({ value: { product: "RICE", counted: value } });
  });

  // "2,50" may be two and a half somewhere else. Here it could also be a slip, so nobody guesses.
  it.each(['"2,50"', '"1,2,3"', "12kg", "1e3", "0x10", "Infinity"])("isn't guessed from %s", (text) => {
    expect(count(`RICE,${text}`).problem).toBe("counted must be a number from 0 to 1,000,000");
  });

  it("keeps every digit of a price", () => {
    expect(price("RICE,0.10")).toEqual({ value: { product: "RICE", unit_price: "0.10" } });
    expect(price('RICE,"9,999,999,999.99"')).toEqual({ value: { product: "RICE", unit_price: "9999999999.99" } });
    expect(price("RICE,0").problem).toBe("unit_price must be above 0");
    expect(price("RICE,Rs 90").problem).toContain("unit_price must be an amount");
  });
});

it("says before anything is saved which rows can't be used", () => {
  const layout = readHeader("stock_count", "product,counted");
  expect(problemWith("stock_count", layout, "RICE,12")).toBeUndefined();
  expect(problemWith("stock_count", layout, ",12")).toContain("product must be the product's code");
  expect(problemWith("stock_count", layout, "RICE")).toContain("The row has 1 value for 2 columns.");
});
