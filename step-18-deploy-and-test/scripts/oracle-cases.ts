// The business oracle's cases (specs/step-18-deploy-and-test/spec.md US7, level 4 of
// docs/agentic-app-verification.md): which tool answers each question of verification/oracle.md, as
// whom, and where the answer is in its structured result. They are step 17's cases, unchanged.
//
// No right answer is in this file. The learner works those out in a spreadsheet from the seed rows
// (npm run oracle:rows:staging) and writes them in oracle.md; parseOracle reads them from there, and
// scripts/oracle.ts asks the server and compares. Everything here is pure, and
// test/build/oracle-cases.test.ts tests it.

/** Who asks, by the role in scripts/live-sign-in.ts: "other" is company B's manager. */
export type Asker = "manager" | "staff" | "other";

/** How oracle.md names who asks. */
export const ASKED_AS: Record<Asker, string> = {
  manager: "Company A's manager",
  staff: "Company A's staff",
  other: "Company B's manager",
};

/**
 * What kind of answer it is, which says how it is written and when two of them match:
 * - money: "1,234.50", equal to the cent;
 * - count: "12";
 * - ranking: "First: 1,234.50; Second: 1,200.00", the same names in the same order, each with its money;
 * - names: "One; Two", the same names in any order.
 * Any of them can be "none", when the right answer is that there is nothing.
 */
export type Kind = "money" | "count" | "ranking" | "names";

export interface OracleCase {
  id: string;
  kind: Kind;
  asker: Asker;
  tool: string;
  args: Record<string, unknown>;
  /** The server's answer, from the tool's structured result, written the way oracle.md writes one. */
  read: (structured: unknown) => string;
  /** A case that must not match, to show that the comparison catches a wrong answer. */
  mustDiffer?: true;
}

/** The parts of the tools' structured results that the cases read. */
interface SalesSummary {
  groups: { customer?: string; product?: string; product_code?: string; revenue: string }[];
  total: { revenue: string };
}
interface BusinessAnswer {
  rows: { city?: string; product?: string; revenue?: string }[];
}
interface OrderList {
  orders: unknown[];
  has_more: boolean;
}

/** The whole period's revenue, or none when no group had a sale. */
function total(structured: unknown): string {
  const { groups, total } = structured as SalesSummary;
  return groups.length === 0 ? "none" : total.revenue;
}

/** The groups in the order the server ranked them, each with its revenue. */
function ranking(field: "customer" | "product") {
  return (structured: unknown): string =>
    (structured as SalesSummary).groups.map((group) => `${group[field]}: ${group.revenue}`).join("; ") || "none";
}

/** How many orders the list holds. A second page would make the count wrong, so it stops the run. */
function orderCount(structured: unknown): string {
  const { orders, has_more } = structured as OrderList;
  if (has_more) throw new Error("There are more orders than one page holds, so they can't be counted.");
  return orders.length === 0 ? "none" : String(orders.length);
}

const OCTOBER = { group_by: "month", from_month: "2026-10", to_month: "2026-10" };
/** The year the seed covers. Orders that the live checks add are dated later, so they change no answer. */
const WHOLE_YEAR = { from_month: "2025-12", to_month: "2026-11" };

export const CASES: OracleCase[] = [
  { id: "O01", kind: "money", asker: "manager", tool: "get_sales_summary", args: OCTOBER, read: total },
  { id: "O02", kind: "money", asker: "manager", tool: "get_sales_summary", args: { group_by: "month", ...WHOLE_YEAR }, read: total },
  {
    id: "O03",
    kind: "money",
    asker: "manager",
    tool: "get_sales_summary",
    args: { group_by: "product", from_month: "2026-01", to_month: "2026-06", limit: 50 },
    read: (structured) => (structured as SalesSummary).groups.find((group) => group.product_code === "P-07")?.revenue ?? "none",
  },
  {
    id: "O04",
    kind: "money",
    asker: "manager",
    tool: "answer_business_question",
    args: { question: "revenue_by_city", from_month: "2026-01", to_month: "2026-03" },
    read: (structured) => (structured as BusinessAnswer).rows.find((row) => row.city === "Karachi")?.revenue ?? "none",
  },
  {
    id: "O05",
    kind: "ranking",
    asker: "manager",
    tool: "get_sales_summary",
    args: { group_by: "customer", from_month: "2026-01", to_month: "2026-06", limit: 3 },
    read: ranking("customer"),
  },
  {
    id: "O06",
    kind: "ranking",
    asker: "manager",
    tool: "get_sales_summary",
    args: { group_by: "product", ...WHOLE_YEAR, limit: 3 },
    read: ranking("product"),
  },
  {
    id: "O07",
    kind: "count",
    asker: "staff",
    tool: "list_orders",
    args: { from_date: "2026-10-31", to_date: "2026-10-31", page_size: 50 },
    read: orderCount,
  },
  {
    id: "O08",
    kind: "money",
    asker: "manager",
    tool: "get_sales_summary",
    args: { group_by: "month", from_month: "2025-11", to_month: "2025-11" },
    read: total,
  },
  {
    id: "O09",
    kind: "names",
    asker: "manager",
    tool: "answer_business_question",
    args: { question: "unsold_products", ...WHOLE_YEAR },
    read: (structured) => (structured as BusinessAnswer).rows.map((row) => row.product).join("; ") || "none",
  },
  // Company A has orders in this time (scripts/oracle.ts makes sure of one), and company B has none.
  { id: "O10", kind: "count", asker: "other", tool: "list_orders", args: { from_date: "2026-12-01", page_size: 50 }, read: orderCount },
  // The server knows nothing of tax, so a total with tax in it must not match its answer.
  { id: "X01", kind: "money", asker: "manager", tool: "get_sales_summary", args: OCTOBER, read: total, mustDiffer: true },
];

/** One row of oracle.md's tables. An empty answer means that the learner hasn't worked it out yet. */
export interface OracleRow {
  id: string;
  askedAs: string;
  question: string;
  answer: string;
}

/** The rows of oracle.md's tables: | ID | Asked as | Question | What it checks | Answer | How |. */
export function parseOracle(markdown: string): Map<string, OracleRow> {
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
  for (const { id, asker } of CASES) {
    const row = rows.get(id);
    if (row === undefined) throw new Error(`oracle.md has no row for ${id}.`);
    if (row.askedAs !== ASKED_AS[asker]) throw new Error(`oracle.md asks ${id} as ${row.askedAs}, and the case as ${ASKED_AS[asker]}.`);
  }
  for (const id of rows.keys()) {
    if (!CASES.some((one) => one.id === id)) throw new Error(`oracle.md has ${id}, which has no case.`);
  }
  return rows;
}

/** An amount with two decimals and no commas, as text, so no rounding can hide a cent. */
function plainMoney(text: string): string {
  const [whole, cents = "", ...rest] = text.replaceAll(",", "").trim().split(".");
  if (rest.length > 0 || whole === undefined || !/^\d+$/.test(whole) || !/^\d{0,2}$/.test(cents)) {
    throw new Error(`"${text.trim()}" isn't an amount such as 1,234.50.`);
  }
  return `${BigInt(whole)}.${cents.padEnd(2, "0")}`;
}

/** An answer in one form, so that capitals, extra spaces and commas in numbers can't cause a mismatch. */
export function inOneForm(kind: Kind, answer: string): string {
  const parts = answer
    .split(";")
    .map((part) => part.trim().replace(/\s+/g, " ").toLowerCase())
    .filter((part) => part !== "");
  if (parts.length === 1 && parts[0] === "none") return "none";
  if (parts.length === 0) throw new Error("The answer is empty.");
  switch (kind) {
    case "money":
      return parts.map(plainMoney).join("; ");
    case "count":
      if (parts.length !== 1 || !/^\d+$/.test(parts[0] ?? "")) throw new Error(`"${answer}" isn't a count such as 12.`);
      return String(Number(parts[0]));
    case "ranking":
      return parts
        .map((part) => {
          const colon = part.lastIndexOf(":");
          if (colon < 1) throw new Error(`"${part}" isn't a name with its amount, such as Name: 1,234.50.`);
          return `${part.slice(0, colon).trim()}: ${plainMoney(part.slice(colon + 1))}`;
        })
        .join("; ");
    case "names":
      return parts.toSorted().join("; ");
  }
}

/** Whether the server's answer is the oracle's, and whether that is what this case wants. */
export function compare(one: OracleCase, oracle: string, server: string): { match: boolean; passed: boolean } {
  const match = inOneForm(one.kind, oracle) === inOneForm(one.kind, server);
  return { match, passed: one.mustDiffer === true ? !match : match };
}
