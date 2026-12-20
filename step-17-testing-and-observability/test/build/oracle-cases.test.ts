// The oracle's reading and its match rule (scripts/oracle-cases.ts; spec.md US7, FR-012 and FR-013), in Node.
// The made-up figures here have nothing to do with the seed data, so this file gives no answer away.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ASKED_AS, CASES, type OracleCase, compare, inOneForm, parseOracle } from "../../scripts/oracle-cases.ts";

const caseOf = (id: string): OracleCase => {
  const found = CASES.find((one) => one.id === id);
  if (found === undefined) throw new Error(`There is no case ${id}.`);
  return found;
};

/** An oracle.md with one row for each case. */
function oracleWith(changes: { drop?: string; askedAs?: Record<string, string>; extra?: string } = {}): string {
  const rows = CASES.filter((one) => one.id !== changes.drop).map(
    (one) => `| ${one.id} | ${changes.askedAs?.[one.id] ?? ASKED_AS[one.asker]} | A question? | A check | 12 | By hand |`,
  );
  return ["# An oracle", "", "| ID | Asked as | Question | What it checks | Answer | How |", "| --- | --- | --- | --- | --- | --- |", ...rows, changes.extra ?? ""].join("\n");
}

describe("verification/oracle.md", () => {
  const rows = parseOracle(readFileSync("verification/oracle.md", "utf8"));

  it("has a row for every case, asked as the same person", () => {
    expect([...rows.keys()].toSorted()).toEqual(CASES.map((one) => one.id).toSorted());
  });

  it("has at least ten questions besides the one that must not match", () => {
    expect(CASES.filter((one) => one.mustDiffer !== true).length).toBeGreaterThanOrEqual(10);
    expect(CASES.filter((one) => one.mustDiffer === true).length).toBeGreaterThanOrEqual(1);
  });

  it("holds only answers that can be compared", () => {
    for (const one of CASES) {
      const answer = rows.get(one.id)?.answer ?? "";
      if (answer !== "") expect(() => inOneForm(one.kind, answer)).not.toThrow();
    }
  });
});

describe("parseOracle", () => {
  it("reads the answer and leaves everything else in the file alone", () => {
    expect(parseOracle(oracleWith()).get("O01")).toEqual({ id: "O01", askedAs: "Company A's manager", question: "A question?", answer: "12" });
  });

  it("refuses a question without a case, a case without its question, and a question written twice", () => {
    expect(() => parseOracle(oracleWith({ extra: "| O99 | Company A's manager | New? | A check |  |  |" }))).toThrow("O99, which has no case");
    expect(() => parseOracle(oracleWith({ drop: "O04" }))).toThrow("no row for O04");
    expect(() => parseOracle(oracleWith({ extra: "| O01 | Company A's manager | Again? | A check |  |  |" }))).toThrow("O01 twice");
  });

  it("refuses a question asked as someone else than the case asks it", () => {
    expect(() => parseOracle(oracleWith({ askedAs: { O10: "Company A's manager" } }))).toThrow("O10");
  });
});

describe("the match rule", () => {
  const matches = (kind: OracleCase["kind"], oracle: string, server: string) => inOneForm(kind, oracle) === inOneForm(kind, server);

  it("compares money to the cent, and not its commas or missing zeros", () => {
    expect(matches("money", "48,215.5", "48215.50")).toBe(true);
    expect(matches("money", "48215", "48,215.00")).toBe(true);
    expect(matches("money", "48,215.50", "48215.51")).toBe(false);
  });

  it("compares a ranking by its names, their order and their money", () => {
    const ranking = "First Shop: 300.00; Second Shop: 200.00";
    expect(matches("ranking", "first  shop: 300; Second Shop: 200", ranking)).toBe(true);
    expect(matches("ranking", "Second Shop: 200.00; First Shop: 300.00", ranking)).toBe(false);
    expect(matches("ranking", "First Shop: 300.00; Second Shop: 200.01", ranking)).toBe(false);
    expect(matches("ranking", "First Shop: 300.00", ranking)).toBe(false);
  });

  it("compares a list of names in any order, and a count as a number", () => {
    expect(matches("names", "Pears; Apples", "Apples; Pears")).toBe(true);
    expect(matches("names", "Apples", "Apples; Pears")).toBe(false);
    expect(matches("count", "12", "12")).toBe(true);
    expect(matches("count", "12", "13")).toBe(false);
  });

  it("matches none only with none", () => {
    expect(matches("money", "None", "none")).toBe(true);
    expect(matches("money", "none", "0.00")).toBe(false);
    expect(matches("count", "none", "2")).toBe(false);
  });

  it("stops at an answer it can't read, instead of calling it a mismatch", () => {
    expect(() => inOneForm("money", "about 48,000")).toThrow("isn't an amount");
    expect(() => inOneForm("money", "48215.505")).toThrow("isn't an amount");
    expect(() => inOneForm("ranking", "First Shop")).toThrow("isn't a name with its amount");
    expect(() => inOneForm("count", "a dozen")).toThrow("isn't a count");
  });

  it("passes the case that must not match only when it differs", () => {
    expect(compare(caseOf("X01"), "118.00", "100.00")).toEqual({ match: false, passed: true });
    expect(compare(caseOf("X01"), "100.00", "100.00")).toEqual({ match: true, passed: false });
    expect(compare(caseOf("O01"), "118.00", "100.00")).toEqual({ match: false, passed: false });
  });
});

describe("reading the tools' structured results", () => {
  const summary = {
    groups: [
      { product_code: "P-07", product: "Tea", customer: "First Shop", revenue: "300.00" },
      { product_code: "P-01", product: "Rice", customer: "Second Shop", revenue: "200.50" },
    ],
    total: { revenue: "500.50" },
  };
  const nothing = { groups: [], total: { revenue: "0.00" } };

  it("reads a total, one product's money and a ranking from get_sales_summary", () => {
    expect(caseOf("O01").read(summary)).toBe("500.50");
    expect(caseOf("O08").read(nothing)).toBe("none");
    expect(caseOf("O03").read(summary)).toBe("300.00");
    expect(caseOf("O03").read(nothing)).toBe("none");
    expect(caseOf("O05").read(summary)).toBe("First Shop: 300.00; Second Shop: 200.50");
    expect(caseOf("O06").read(summary)).toBe("Tea: 300.00; Rice: 200.50");
  });

  it("reads one city's money and the unsold products from answer_business_question", () => {
    expect(caseOf("O04").read({ rows: [{ city: "Lahore", revenue: "1.00" }, { city: "Karachi", revenue: "2.00" }] })).toBe("2.00");
    expect(caseOf("O04").read({ rows: [] })).toBe("none");
    expect(caseOf("O09").read({ rows: [{ product: "Honey" }, { product: "Salt" }] })).toBe("Honey; Salt");
    expect(caseOf("O09").read({ rows: [] })).toBe("none");
  });

  it("counts the orders of list_orders, and stops when they don't fit on one page", () => {
    expect(caseOf("O07").read({ orders: [{}, {}], has_more: false })).toBe("2");
    expect(caseOf("O10").read({ orders: [], has_more: false })).toBe("none");
    expect(() => caseOf("O07").read({ orders: [{}], has_more: true })).toThrow("more orders than one page");
  });
});
