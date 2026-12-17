import { describe, expect, it } from "vitest";
import { MAX_ROWS, readCells, readHeader, readList } from "../../src/imports/csv";
import type { ImportKind } from "../../src/imports/kinds";

// Cutting a list into rows and values. What the values mean is in rows.test.ts.

const read = (csv: string, kind: ImportKind = "stock_count") => readList(kind, csv);
/** The list's rows as cells, by line. */
const cells = (csv: string, kind: ImportKind = "stock_count") => {
  const { layout, rows } = read(csv, kind);
  return Object.fromEntries(rows.map(({ line, given }) => [line, readCells(layout, given).cells ?? readCells(layout, given).problem]));
};

describe("a list", () => {
  it("has its rows under the line numbers that a spreadsheet shows, and empty lines count", () => {
    expect(cells("product,counted\nRICE,12\n\nTEA,3\n   \nSUGAR,40.5\n\n")).toEqual({
      2: { product: "RICE", counted: "12" },
      4: { product: "TEA", counted: "3" },
      6: { product: "SUGAR", counted: "40.5" },
    });
  });

  it("may come from Windows, from an old Mac, or with a byte-order mark", () => {
    const expected = { 2: { product: "RICE", counted: "12" }, 3: { product: "TEA", counted: "3" } };
    for (const csv of ["product,counted\r\nRICE,12\r\nTEA,3\r\n", "product,counted\rRICE,12\rTEA,3", "\uFEFFproduct,counted\nRICE,12\nTEA,3"]) {
      expect(cells(csv)).toEqual(expected);
    }
  });

  it("may be cells pasted from a spreadsheet, or have semicolons", () => {
    const expected = { 2: { product: "Rice, broken", counted: "12" } };
    for (const csv of ["product\tcounted\nRice, broken\t12", "product;counted\nRice, broken;12"]) expect(cells(csv)).toEqual(expected);
  });

  it("may name its columns in any order, with capitals and spaces", () => {
    expect(readHeader("supplier_prices", " Unit Price , PRODUCT ")).toEqual({ separator: ",", columns: ["unit_price", "product"] });
    expect(readHeader("products", "name,unit,Reorder-Level,,").columns).toEqual(["name", "unit", "reorder_level"]);
  });

  it.each([
    ["a column nobody knows", "product,counted,shelf\nRICE,1,A"],
    ["a column that is missing", "product\nRICE"],
    ["the same column twice", "product,counted,counted\nRICE,1,2"],
    ["no column names at all", "RICE,12\nTEA,3"],
    ["nothing in it", " \n \n"],
  ])("is refused with %s, and the refusal names the right columns", (_, csv) => {
    expect(() => read(csv)).toThrow("A list of stock_count needs product and counted. The first line here is ");
  });

  it("is refused without rows, with too many, and with characters that aren't text", () => {
    expect(() => read("product,counted\n\n")).toThrow("The list has column names and no rows.");
    const rows = (count: number) => `product,counted\n${"RICE,1\n".repeat(count)}`;
    expect(read(rows(MAX_ROWS)).rows).toHaveLength(1_000);
    expect(() => read(rows(MAX_ROWS + 1))).toThrow("The list has 1,001 rows, and one import takes at most 1,000.");
    expect(() => read("product,counted\nRI\u0000CE,1")).toThrow("The list holds control characters.");
  });
});

describe("a row", () => {
  const layout = readHeader("products", "name,unit,category");
  const row = (given: string) => readCells(layout, given).cells ?? readCells(layout, given).problem;

  it("has its values without the spaces around them, and without the empty ones", () => {
    expect(row("  Basmati rice ,bag,  ")).toEqual({ name: "Basmati rice", unit: "bag" });
  });

  it("may have a comma or a quote inside double quotes", () => {
    expect(row('"Rice, broken 25%",bag,"Rice ""and"" flour"')).toEqual({ name: "Rice, broken 25%", unit: "bag", category: 'Rice "and" flour' });
  });

  it("may have empty cells after its last column, as spreadsheets add them", () => {
    expect(row("Salt,pack,Grocery,,,")).toEqual({ name: "Salt", unit: "pack", category: "Grocery" });
  });

  it("is told apart from its neighbours: each problem stays in its own line", () => {
    expect(row("Salt,pack")).toBe("The row has 2 values for 3 columns. A value that holds the separator needs double quotes around it.");
    expect(row("Salt, iodised,pack,Grocery")).toBe("The row has 4 values for 3 columns. A value that holds the separator needs double quotes around it.");
    expect(row('"Salt,pack,Grocery')).toBe("The row has a quote that isn't closed.");
    expect(row(`Salt,pack,${"x".repeat(2_000)}`)).toBe("The row is longer than 2,000 characters.");
    expect(cells('product,counted\n"RICE,12\nTEA,3')).toEqual({ 2: "The row has a quote that isn't closed.", 3: { product: "TEA", counted: "3" } });
  });
});
