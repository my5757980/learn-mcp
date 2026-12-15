import type { DraftLine } from "../state/draft";
import { type TenantDb, sql } from "./db";
import { ANY_CUSTOMER, FIND_CUSTOMER, NotFoundError } from "./orders";

// Step 11: a draft as it looks in the caller's own company (specs/step-11-durable-objects/research.md
// R9). The draft stores only a customer number and product codes with quantities. The names and
// today's catalog prices are read here, in the company's own database, under its row-level
// security. The prices are an estimate: create_order fixes them when the draft becomes an order.

/**
 * $2 the product codes and $3 the quantities, as two arrays in the draft's order: each line's name,
 * today's catalog price and line total, and the estimated total of the lines the catalog has. A
 * code the catalog doesn't have comes back with nulls, so the person sees which line it is.
 */
export const DESCRIBE_DRAFT_LINES = sql`
  WITH given AS (
    SELECT g.product_code, g.quantity, g.position
    FROM unnest($2::text[], $3::int[]) WITH ORDINALITY AS g (product_code, quantity, position)
  )
  SELECT given.product_code, p.name AS product, given.quantity,
         p.list_price::text AS unit_price,
         (given.quantity * p.list_price)::numeric(14, 2)::text AS line_total,
         (coalesce(sum(given.quantity * p.list_price) OVER (), 0))::numeric(14, 2)::text AS total
  FROM given
  LEFT JOIN public.products AS p ON p.org_id = $1 AND p.product_code = given.product_code
  ORDER BY given.position`;

/** One line as the tools show it. The name and prices are null for a code the catalog doesn't have. */
export type DescribedLine = {
  product_code: string;
  product: string | null;
  quantity: number;
  unit_price: string | null;
  line_total: string | null;
};

/** A draft as the tools show it, before the company's currency and the time are added. */
export type DescribedDraft = {
  /** The customer, with a null name and city when the company has no customer with that number. */
  customer: { customer_id: number; customer: string | null; city: string | null } | null;
  lines: DescribedLine[];
  /** The total of the lines the catalog has, at today's prices, with two decimals. */
  estimated_total: string;
};

/** Reads the names and today's prices of a draft's customer and lines, in one company. */
export async function describeDraft(
  db: TenantDb,
  draft: { customer_id: number | null; lines: DraftLine[] },
): Promise<DescribedDraft> {
  let customer: DescribedDraft["customer"] = null;
  if (draft.customer_id !== null) {
    const [row] = await db.query<{ customer_id: number; customer: string; city: string }>(FIND_CUSTOMER, draft.customer_id);
    customer = row ?? { customer_id: draft.customer_id, customer: null, city: null };
  }
  if (draft.lines.length === 0) return { customer, lines: [], estimated_total: "0.00" };

  const rows = await db.query<DescribedLine & { total: string }>(
    DESCRIBE_DRAFT_LINES,
    draft.lines.map((line) => line.product_code),
    draft.lines.map((line) => line.quantity),
  );
  return {
    customer,
    lines: rows.map(({ total: _total, ...line }) => line),
    estimated_total: rows[0]?.total ?? "0.00",
  };
}

/**
 * create_order's own refusal for the customer and products of `described` that the company doesn't
 * have, or undefined when it has them all. add_to_draft checks its additions with it before the
 * draft changes, so the person learns at once that a code is wrong.
 */
export async function missingFromCompany(db: TenantDb, described: DescribedDraft): Promise<NotFoundError | undefined> {
  const missingCustomer = described.customer !== null && described.customer.customer === null ? described.customer.customer_id : undefined;
  const productCodes = described.lines.filter((line) => line.product === null).map((line) => line.product_code);
  if (missingCustomer === undefined && productCodes.length === 0) return undefined;
  const noCustomers = missingCustomer !== undefined && !(await db.query<{ found: boolean }>(ANY_CUSTOMER))[0].found;
  return new NotFoundError({ customerId: missingCustomer, noCustomers, productCodes });
}
