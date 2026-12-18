// Fills a sample company's tables, or puts them back as they were.

import { type CompanyClient, setCompany } from "../tenant.ts";
import type { SampleRows } from "./history.ts";

/** Every table a sample fills, each after the ones it points to. */
const TABLES = [
  "company_settings",
  "playbook_lines",
  "categories",
  "suppliers",
  "products",
  "product_names",
  "supplier_prices",
  "purchase_orders",
  "purchase_order_lines",
  "purchase_order_events",
  "stock_movements",
] as const satisfies readonly (keyof SampleRows)[];

/** Tables that no sample fills but that it empties, each after the ones it points to: a company's own imports. */
const EMPTIED = ["imports", "import_rows"] as const;

/**
 * Replaces everything in one company's tables with the sample's rows, in one transaction: either the company is as the
 * sample says, or nothing changed. Only for a made-up company, because it removes history that nobody may remove
 * otherwise. It needs the owner's connection: the server's own role can't delete an order or set a date.
 *
 * The owner may be able to look past row-level security, so each statement names the company as well.
 */
export async function fillCompany(client: CompanyClient, orgId: string, rows: SampleRows): Promise<void> {
  await client.query("BEGIN");
  try {
    await setCompany(client, orgId);
    // Last to first, so that nothing is removed while another row still points to it. An import's rows point to the
    // products it counted or priced, so the imports go first.
    for (const table of [...TABLES, ...EMPTIED].reverse()) await client.query(`DELETE FROM public.${table} WHERE org_id = $1`, [orgId]);
    for (const table of TABLES) {
      const first = rows[table][0];
      if (first === undefined) continue;
      // The names come from the code above and from sampleRows, never from anybody's input.
      const columns = Object.keys(first).join(", ");
      await client.query(
        `INSERT INTO public.${table} (org_id, ${columns}) SELECT $1, ${columns} FROM jsonb_populate_recordset(NULL::public.${table}, $2::jsonb)`,
        [orgId, JSON.stringify(rows[table])],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
