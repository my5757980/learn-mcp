import { describe, expect, it } from "vitest";
import { parseOrdersCsv } from "../../src/imports/csv";

// The CSV parser (specs/step-12-queues/research.md R4; contracts/mcp-tools.md): one row per line,
// row numbers as a spreadsheet shows them, and the refusals' exact texts.

const HEADER = "order_date,customer_id,product_code,quantity";

/** The rows of a CSV the parser accepts; fails the test if it refuses it. */
function rowsOf(csv: string) {
  const parsed = parseOrdersCsv(csv);
  if (!parsed.ok) throw new Error(`refused: ${parsed.refusal}`);
  return parsed.rows;
}

/** The refusal for a CSV the parser refuses; fails the test if it accepts it. */
function refusalOf(csv: string): string {
  const parsed = parseOrdersCsv(csv);
  if (parsed.ok) throw new Error("accepted");
  return parsed.refusal;
}

const row = (n: number, order_date: string, customer_id: string, product_code: string, quantity: string) => ({
  row: n,
  order_date,
  customer_id,
  product_code,
  quantity,
});

describe("the header", () => {
  it("names the four columns in any order, any case, with spaces around them", () => {
    expect(rowsOf(" Quantity , PRODUCT_CODE,customer_id ,Order_Date\n3,P-1,7,2026-11-02")).toEqual([
      row(2, "2026-11-02", "7", "P-1", "3"),
    ]);
  });

  it("may be quoted, as a spreadsheet sometimes saves it", () => {
    expect(rowsOf('"order_date","customer_id","product_code","quantity"\n2026-11-02,7,P-1,3')).toEqual([
      row(2, "2026-11-02", "7", "P-1", "3"),
    ]);
  });

  it.each([
    ["a missing column", "order_date,customer_id,product_code", "order_date,customer_id,product_code"],
    ["a repeated column", "order_date,customer_id,product_code,quantity,quantity", "order_date,customer_id,product_code,quantity,quantity"],
    ["an extra column", `${HEADER},unit_price`, `${HEADER},unit_price`],
    ["a data row in its place", "2026-11-02,7,P-1,3", "2026-11-02,7,P-1,3"],
    ["an unclosed quote", '"order_date,customer_id,product_code,quantity', '"order_date,customer_id,product_code,quantity'],
  ])("refuses %s, quoting the first line", (_name, header, shown) => {
    expect(refusalOf(`${header}\n2026-11-02,7,P-1,3`)).toBe(
      "The CSV's first line must name the four columns order_date, customer_id, product_code and quantity, once " +
        `each, in any order. Its first line is: \`${shown}\``,
    );
  });

  it("quotes at most the first 100 characters of a long first line, without its control characters", () => {
    const long = `order_date,\tcustomer_id,${"x".repeat(200)}`;
    const shown = `order_date,customer_id,${"x".repeat(200)}`.slice(0, 100);
    expect(refusalOf(long)).toBe(
      "The CSV's first line must name the four columns order_date, customer_id, product_code and quantity, once " +
        `each, in any order. Its first line is: \`${shown}\``,
    );
  });
});

describe("lines and row numbers", () => {
  it("removes a byte-order mark", () => {
    expect(rowsOf(`\uFEFF${HEADER}\n2026-11-02,7,P-1,3`)).toEqual([row(2, "2026-11-02", "7", "P-1", "3")]);
  });

  it.each([
    ["\\r\\n", "\r\n"],
    ["\\n", "\n"],
    ["\\r", "\r"],
  ])("reads lines that end with %s", (_name, end) => {
    expect(rowsOf([HEADER, "2026-11-02,7,P-1,3", "2026-11-03,8,P-2,4", ""].join(end))).toEqual([
      row(2, "2026-11-02", "7", "P-1", "3"),
      row(3, "2026-11-03", "8", "P-2", "4"),
    ]);
  });

  it("skips blank lines, and numbers each row by its line in the file", () => {
    const csv = ["", HEADER, "2026-11-02,7,P-1,3", "", "   ", "2026-11-03,8,P-2,4", "", ""].join("\n");
    expect(rowsOf(csv)).toEqual([row(3, "2026-11-02", "7", "P-1", "3"), row(6, "2026-11-03", "8", "P-2", "4")]);
  });

  it("keeps the values in the header's column order, whatever order the file uses", () => {
    expect(rowsOf("product_code,quantity,order_date,customer_id\nP-1,3,2026-11-02,7")).toEqual([
      row(2, "2026-11-02", "7", "P-1", "3"),
    ]);
  });
});

describe("values", () => {
  it("removes spaces around values, and reads quoted values with commas and doubled quotes inside", () => {
    expect(rowsOf(`${HEADER}\n 2026-11-02 , "7" ,"P,1"  , "3"`)).toEqual([row(2, "2026-11-02", "7", "P,1", "3")]);
    expect(rowsOf(`${HEADER}\n2026-11-02,7,"P-""1""",3`)).toEqual([row(2, "2026-11-02", "7", 'P-"1"', "3")]);
  });

  it("keeps empty values, for the row rules to report", () => {
    expect(rowsOf(`${HEADER}\n,,,`)).toEqual([row(2, "", "", "", "")]);
  });

  it("keeps a quote inside an unquoted value as it is", () => {
    expect(rowsOf(`${HEADER}\n2026-11-02,7,P"1,3`)).toEqual([row(2, "2026-11-02", "7", 'P"1', "3")]);
  });
});

describe("problem rows", () => {
  it("reports a row with 3 or 5 values, or just 1", () => {
    expect(rowsOf(`${HEADER}\n2026-11-02,7,P-1\n2026-11-02,7,P-1,3,9\nhello`)).toEqual([
      { row: 2, problem: "values", detail: "has 3 values; a row needs 4: order_date, customer_id, product_code and quantity" },
      { row: 3, problem: "values", detail: "has 5 values; a row needs 4: order_date, customer_id, product_code and quantity" },
      { row: 4, problem: "values", detail: "has 1 value; a row needs 4: order_date, customer_id, product_code and quantity" },
    ]);
  });

  it("reports a quote that isn't closed on its line, and goes on with the next line", () => {
    expect(rowsOf(`${HEADER}\n2026-11-02,7,"P-1,3\n2026-11-03,8,P-2,4`)).toEqual([
      { row: 2, problem: "quote", detail: "has a quote that isn't closed" },
      row(3, "2026-11-03", "8", "P-2", "4"),
    ]);
  });

  it("reports a value over 100 characters by its length, never its text", () => {
    const long = "x".repeat(5321);
    expect(rowsOf(`${HEADER}\n2026-11-02,7,${long},3\n2026-11-02,7,${"y".repeat(100)},3`)).toEqual([
      { row: 2, problem: "long", detail: "has a value of 5,321 characters; no value can be longer than 32" },
      row(3, "2026-11-02", "7", "y".repeat(100), "3"),
    ]);
  });
});

describe("the number of rows", () => {
  it("refuses a header with no rows under it", () => {
    const text = "The CSV has a header but no rows. Add one row per order under it.";
    expect(refusalOf(HEADER)).toBe(text);
    expect(refusalOf(`${HEADER}\n\n  \n`)).toBe(text);
  });

  it("accepts 1,000 rows, and refuses 1,001 with the count", () => {
    const lines = (n: number) => [HEADER, ...Array.from({ length: n }, () => "2026-11-02,7,P-1,3")].join("\n");
    expect(rowsOf(lines(1000))).toHaveLength(1000);
    expect(refusalOf(lines(1001))).toBe(
      "The CSV has 1,001 rows; one import takes at most 1,000. Split the file and import each part.",
    );
  });

  it("counts problem rows as rows", () => {
    const csv = [HEADER, ...Array.from({ length: 1001 }, () => "bad")].join("\n");
    expect(refusalOf(csv)).toBe("The CSV has 1,001 rows; one import takes at most 1,000. Split the file and import each part.");
  });
});
