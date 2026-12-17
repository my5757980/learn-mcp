// Sets the company for one transaction.
//
// This is the only place that writes set_config. Every transaction of the Worker (withTenant in
// src/tenancy/db.ts) and every script that touches a company's rows calls setCompany right after BEGIN, and
// the row-level security policies compare each row's org_id with current_setting('app.tenant_id', true). The
// third argument of set_config, true, makes the setting local: it ends with the transaction, at COMMIT or
// ROLLBACK. So a connection that is used again, as Hyperdrive's pooled connections are, never carries one
// company's setting into the next call.
//
// It uses no Node APIs, so that the Worker and the scripts in scripts/ can share it.

/** The same pattern as ID_PATTERN in src/tenant.ts; test/tenancy/context.test.ts checks that they match. */
export const COMPANY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** What setCompany needs from a database client. pg.Client has it. */
export interface CompanyClient {
  query(text: string, values?: unknown[]): Promise<unknown>;
}

/**
 * Throws unless `orgId` is a valid company ID. The ID came from a verified token, so this never fails in
 * practice; it is the last check before the ID reaches the database. The message leaves the ID out, because
 * nothing a caller sent belongs in an error.
 */
export function checkCompanyId(orgId: string): void {
  if (!COMPANY_ID_PATTERN.test(orgId)) {
    throw new Error("The company ID isn't valid, so no database work was done.");
  }
}

/**
 * Sets the company for the rest of the current transaction. Call it right after BEGIN: outside a transaction, a
 * local setting would end with this statement.
 */
export async function setCompany(client: CompanyClient, orgId: string): Promise<void> {
  checkCompanyId(orgId);
  // The company goes in as a value ($1), never as SQL text.
  await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
}
