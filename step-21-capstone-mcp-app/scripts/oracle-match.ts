// The business oracle's match rule (specs/step-21-capstone-mcp-app/spec.md US12, FR-040): how verification/oracle.md is
// read, and when the server's answer is the learner's. The cases are in scripts/oracle-cases.ts. Everything here is pure,
// and test/build/oracle-match.test.ts tests it.
import type { LiveRole, mcpClient } from "./live-sign-in.ts";

/** How oracle.md names who asks. Gulf Star is the other company, which must never see anything of Al-Noor's. */
export const ASKED_AS: Record<LiveRole, string> = {
  manager: "Al-Noor's manager",
  staff: "Al-Noor's staff",
  other: "Gulf Star's manager",
};

/**
 * What kind of answer it is, which says how it is written and when two of them match:
 * - money: "1,234.50", equal to the cent;
 * - quantity: "71.5", exactly equal;
 * - names: "One; Two", the same names in any order;
 * - amounts: "One: 12; Two: 3.5", the same names in any order, each with its quantity;
 * - ranking: "First: 1,234.50; Second: 1,200.00", the same names in the same order, each with its money.
 * Any of them can be "none", when the right answer is that there is nothing, or "refused", when the app must say no.
 */
export type Kind = "money" | "quantity" | "names" | "amounts" | "ranking";

export interface OracleCase {
  id: string;
  kind: Kind;
  asker: LiveRole;
  /** The tools it calls, for the report. */
  tools: string;
  /** Asks the server as that person, and writes its answer the way oracle.md writes one. */
  ask: (client: ReturnType<typeof mcpClient>) => Promise<string>;
  /** A case that must not match, to show that the comparison catches a wrong answer. */
  mustDiffer?: true;
}

/** One row of oracle.md's tables. An empty answer means that the learner hasn't worked it out yet. */
export interface OracleRow {
  id: string;
  askedAs: string;
  question: string;
  answer: string;
}

/** The rows of oracle.md's tables: | ID | Asked as | Question | The client's test | Answer | How it was worked out |. */
export function parseOracle(markdown: string, cases: readonly Pick<OracleCase, "id" | "asker">[]): Map<string, OracleRow> {
  const rows = new Map<string, OracleRow>();
  for (const line of markdown.split(/\r?\n/)) {
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    const [id, askedAs, question, , answer] = cells;
    if (cells.length !== 6 || id === undefined || !/^[A-Z]\d\d$/.test(id)) continue;
    if (askedAs === undefined || question === undefined || answer === undefined) continue;
    if (rows.has(id)) throw new Error(`oracle.md has ${id} twice.`);
    rows.set(id, { id, askedAs, question, answer });
  }
  // A question without a case, or a case without its question, would go unchecked without anyone noticing.
  for (const { id, asker } of cases) {
    const row = rows.get(id);
    if (row === undefined) throw new Error(`oracle.md has no row for ${id}.`);
    if (row.askedAs !== ASKED_AS[asker]) throw new Error(`oracle.md asks ${id} as ${row.askedAs}, and the case as ${ASKED_AS[asker]}.`);
  }
  for (const id of rows.keys()) {
    if (!cases.some((one) => one.id === id)) throw new Error(`oracle.md has ${id}, which has no case.`);
  }
  return rows;
}

/** A number without commas and without zeros at its end, as text, so that no rounding can hide a difference. */
function plainNumber(text: string, decimals: number, example: string): string {
  const [whole, after = "", ...rest] = text.replaceAll(",", "").trim().split(".");
  if (rest.length > 0 || whole === undefined || !/^\d+$/.test(whole) || !/^\d*$/.test(after) || after.length > decimals) {
    throw new Error(`"${text.trim()}" isn't written like ${example}.`);
  }
  const kept = after.replace(/0+$/, "");
  return kept === "" ? String(BigInt(whole)) : `${BigInt(whole)}.${kept}`;
}
const money = (text: string) => plainNumber(text, 2, "1,234.50");
const quantity = (text: string) => plainNumber(text, 3, "71.5");

/** "Name: number" with its number in one form. The name may have a colon of its own. */
function named(part: string, number: (text: string) => string): string {
  const colon = part.lastIndexOf(":");
  if (colon < 1) throw new Error(`"${part}" isn't a name with its number, such as Name: 12.`);
  return `${part.slice(0, colon).trim()}: ${number(part.slice(colon + 1))}`;
}

/** An answer in one form, so that capitals, extra spaces and commas in numbers can't cause a mismatch. */
export function inOneForm(kind: Kind, answer: string): string {
  const parts = answer
    .split(";")
    .map((part) => part.trim().replace(/\s+/g, " ").toLowerCase())
    .filter((part) => part !== "");
  const [first] = parts;
  if (first === undefined) throw new Error("The answer is empty.");
  if (parts.length === 1 && (first === "none" || first === "refused")) return first;
  if (parts.length > 1 && (kind === "money" || kind === "quantity")) throw new Error(`"${answer}" is more than one number.`);
  switch (kind) {
    case "money":
      return money(first);
    case "quantity":
      return quantity(first);
    case "names":
      return parts.toSorted().join("; ");
    case "amounts":
      return parts.map((part) => named(part, quantity)).toSorted().join("; ");
    case "ranking":
      return parts.map((part) => named(part, money)).join("; ");
  }
}

/** Whether the server's answer is the oracle's, and whether that is what this case wants. */
export function compare(one: Pick<OracleCase, "kind" | "mustDiffer">, oracle: string, server: string): { match: boolean; passed: boolean } {
  const match = inOneForm(one.kind, oracle) === inOneForm(one.kind, server);
  return { match, passed: one.mustDiffer === true ? !match : match };
}
