import { ownerClient } from "../helpers/pg";

// Step 16: reading a company's rows as the owner, for the security tests. Row-level security is forced
// on the owner too, so each read sets the company first, as the server does.

/** Runs `query` as the owner with the company set, in a transaction of its own. */
async function asCompany<R>(orgId: string, query: string, values: unknown[]): Promise<R[]> {
  const owner = await ownerClient();
  try {
    await owner.query("BEGIN");
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
    const { rows } = await owner.query(query, values);
    await owner.query("COMMIT");
    return rows as R[];
  } finally {
    await owner.end();
  }
}

/** How many rows of `table` the company has. */
export async function countRows(orgId: string, table: "orders" | "customers" | "audit_log"): Promise<number> {
  const [row] = await asCompany<{ n: number }>(orgId, `SELECT count(*)::int AS n FROM public.${table} WHERE org_id = $1`, [orgId]);
  return row?.n ?? 0;
}

/** One audit row, as the tests read it. */
export interface AuditRow {
  user_id: string;
  tool: string;
  outcome: string;
  request_id: string;
  duration_ms: number;
  /** Step 20: what the call cost the company in the end. */
  credits: number;
}

/** The person's audit rows in the company, oldest first. */
export function auditRows(orgId: string, userId: string): Promise<AuditRow[]> {
  return asCompany<AuditRow>(
    orgId,
    "SELECT user_id, tool, outcome, request_id, duration_ms, credits FROM public.audit_log WHERE org_id = $1 AND user_id = $2 ORDER BY id",
    [orgId, userId],
  );
}

/** Sets a customer's name, as an outside system that feeds the company's records could. */
export async function renameCustomer(orgId: string, customerId: number, name: string): Promise<void> {
  await asCompany(orgId, "UPDATE public.customers SET name = $2 WHERE org_id = $1 AND customer_id = $3", [orgId, name, customerId]);
}

/** The customer of the company's newest order, whose name list_orders shows first. */
export async function newestOrderCustomer(orgId: string): Promise<number> {
  const [row] = await asCompany<{ customer_id: number }>(
    orgId,
    "SELECT customer_id FROM public.orders WHERE org_id = $1 ORDER BY order_date DESC, order_id DESC LIMIT 1",
    [orgId],
  );
  if (row === undefined) throw new Error("The company has no orders.");
  return row.customer_id;
}
