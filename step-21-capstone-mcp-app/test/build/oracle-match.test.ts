// The oracle's reading and its match rule (scripts/oracle-match.ts; spec.md US12, FR-040), in Node. The figures here are
// made up and have nothing to do with the samples, so this file gives no answer away.
import { describe, expect, it } from "vitest";
import { CASES } from "../../scripts/oracle-cases.ts";
import { type Kind, compare, inOneForm, parseOracle } from "../../scripts/oracle-match.ts";

const TWO = [
  { id: "C01", asker: "manager" },
  { id: "C02", asker: "other" },
] as const;
const HEAD = "# An oracle\n\n| ID | Asked as | Question | The client's test | Answer | How |\n| --- | --- | --- | --- | --- | --- |";
const FIRST = "| C01 | Al-Noor's manager | How much? | 1 | 12 | By hand |";
const SECOND = "| C02 | Gulf Star's manager | And theirs? | 2 |  |  |";

describe("parseOracle", () => {
  it("reads each answer and leaves the rest of the file alone", () => {
    const rows = parseOracle([HEAD, FIRST, SECOND, "", "Some more words."].join("\r\n"), TWO);
    expect(rows.get("C01")).toEqual({ id: "C01", askedAs: "Al-Noor's manager", question: "How much?", answer: "12" });
    expect(rows.get("C02")?.answer).toBe("");
  });

  it("refuses a question without a case, a case without its question, and a question written twice", () => {
    expect(() => parseOracle([HEAD, FIRST, SECOND, FIRST.replace("C01", "C03")].join("\n"), TWO)).toThrow("C03, which has no case");
    expect(() => parseOracle([HEAD, FIRST].join("\n"), TWO)).toThrow("no row for C02");
    expect(() => parseOracle([HEAD, FIRST, FIRST, SECOND].join("\n"), TWO)).toThrow("C01 twice");
  });

  it("refuses a question asked as someone else than the case asks it", () => {
    expect(() => parseOracle([HEAD, FIRST, SECOND.replace("Gulf Star's", "Al-Noor's")].join("\n"), TWO)).toThrow("C02");
  });
});

describe("the match rule", () => {
  const matches = (kind: Kind, oracle: string, server: string) => inOneForm(kind, oracle) === inOneForm(kind, server);

  it("compares money to the cent and quantities exactly, and not their commas or zeros", () => {
    expect(matches("money", "48,215.5", "48215.50")).toBe(true);
    expect(matches("money", "48215", "48,215.00")).toBe(true);
    expect(matches("money", "48,215.50", "48215.51")).toBe(false);
    expect(matches("quantity", "71.5", "71.500")).toBe(true);
    expect(matches("quantity", "10", "1")).toBe(false);
    expect(matches("quantity", "0", "0.0")).toBe(true);
  });

  it("compares names, and names with their quantities, in any order", () => {
    expect(matches("names", "Pears; apples", "Apples; Pears")).toBe(true);
    expect(matches("names", "Apples", "Apples; Pears")).toBe(false);
    expect(matches("amounts", "Pears: 3; Apples: 2.50", "Apples: 2.5; Pears: 3")).toBe(true);
    expect(matches("amounts", "Pears: 3; Apples: 2", "Apples: 3; Pears: 2")).toBe(false);
  });

  it("compares a ranking by its names, their order and their money", () => {
    const ranking = "First Shop: 300.00; Second Shop: 200.00";
    expect(matches("ranking", "first  shop: 300; Second Shop: 200", ranking)).toBe(true);
    expect(matches("ranking", "Second Shop: 200.00; First Shop: 300.00", ranking)).toBe(false);
    expect(matches("ranking", "First Shop: 300.00; Second Shop: 200.01", ranking)).toBe(false);
  });

  it("matches none only with none, and refused only with refused", () => {
    expect(matches("money", "None", "none")).toBe(true);
    expect(matches("quantity", "none", "0")).toBe(false);
    expect(matches("names", "refused", "Refused")).toBe(true);
    expect(matches("names", "refused", "none")).toBe(false);
  });

  it("stops at an answer it can't read, instead of calling it a mismatch", () => {
    expect(() => inOneForm("money", "about 48,000")).toThrow("isn't written like");
    expect(() => inOneForm("money", "48215.505")).toThrow("isn't written like");
    expect(() => inOneForm("money", "1; 2")).toThrow("more than one number");
    expect(() => inOneForm("quantity", "a dozen")).toThrow("isn't written like");
    expect(() => inOneForm("amounts", "Apples")).toThrow("isn't a name with its number");
    expect(() => inOneForm("names", " ; ")).toThrow("empty");
  });

  it("passes the case that must not match only when it differs", () => {
    expect(compare({ kind: "money", mustDiffer: true }, "118.00", "100.00")).toEqual({ match: false, passed: true });
    expect(compare({ kind: "money", mustDiffer: true }, "100.00", "100.00")).toEqual({ match: true, passed: false });
    expect(compare({ kind: "money" }, "118.00", "100.00")).toEqual({ match: false, passed: false });
  });
});

describe("the cases", () => {
  it("have an ID each, and one of them must not match", () => {
    expect(new Set(CASES.map((one) => one.id)).size).toBe(CASES.length);
    // There are none until the client's acceptance tests are written down.
    if (CASES.length > 0) expect(CASES.filter((one) => one.mustDiffer === true).length).toBeGreaterThanOrEqual(1);
  });
});
