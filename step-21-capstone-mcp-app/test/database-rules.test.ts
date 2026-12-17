import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IMPORT_KINDS } from "../src/imports/kinds";
import { CURRENCIES } from "../src/shared/money";
import { ORDER_STATUSES } from "../src/shared/order-rules";
import { MOVEMENT_REASONS, REASONS_IN } from "../src/shared/stock-rules";
import { UNITS } from "../src/shared/units";
import { sql, withTenant } from "../src/tenancy/db";
import { PLAYBOOK_KINDS, PLAYBOOK_LINES } from "../src/tenancy/playbook";
import { appClient, asOwner, inRolledBackTransaction, matrixClient, ownerClient, uniqueId } from "./helpers/pg";

// The rules that the database itself keeps, whatever the server's code does: a company sees and writes its own rows
// only, history is only added to, and a row that makes no sense is refused. Most of these tests write as matrix_writer,
// who may change every table, so only the rules can stop them.

/** A row for each table, for the company in $1, each after the ones it points at. */
const ROWS: readonly [table: string, insert: string][] = [
  ["company_settings", "(org_id, approval_limit) VALUES ($1, 500)"],
  ["playbook_lines", "(org_id, kind, position, line) VALUES ($1, 'reorder_rules', 1, 'Order rice on Mondays')"],
  ["used_confirmations", "(org_id, confirmation_id, expires_at) VALUES ($1, gen_random_uuid(), now() - interval '1 minute')"],
  ["audit_log", "(org_id, user_id, tool, outcome, request_id, duration_ms) VALUES ($1, 'user_1', 'show_stock', 'ok', 'req-1', 5)"],
  ["categories", "(org_id, category_number, name) VALUES ($1, 1, 'Grocery')"],
  ["suppliers", "(org_id, supplier_number, name) VALUES ($1, 1, 'Karim Traders')"],
  ["products", "(org_id, product_code, name, category_number, unit, usual_supplier) VALUES ($1, 'RICE', 'Basmati rice', 1, 'bag', 1)"],
  ["product_names", "(org_id, product_code, name) VALUES ($1, 'RICE', 'chawal')"],
  ["supplier_prices", "(org_id, supplier_number, product_code, unit_price) VALUES ($1, 1, 'RICE', 6500)"],
  ["purchase_orders", "(org_id, order_number, supplier_number) VALUES ($1, 1, 1)"],
  ["purchase_order_lines", "(org_id, order_number, product_code, quantity, unit_price) VALUES ($1, 1, 'RICE', 2, 6500)"],
  ["purchase_order_events", "(org_id, order_number, event_number, status, done_by) VALUES ($1, 1, 1, 'approved', 'user_1')"],
  ["stock_movements", "(org_id, product_code, recorded_by, reason, quantity) VALUES ($1, 'RICE', 'user_1', 'opening', 5)"],
  ["imports", "(org_id, import_number, kind, header, started_by) VALUES ($1, 1, 'stock_count', 'product,counted', 'user_1')"],
  ["import_rows", "(org_id, import_number, line, given) VALUES ($1, 1, 2, 'RICE,5')"],
];
const TABLES = ROWS.map(([table]) => table);
const VIEWS = ["purchase_order_progress", "purchase_order_states", "stock_levels"];

/** Ours and theirs have a row in every table. Nobody's has none. */
const [ours, theirs, nobodys] = [uniqueId("rules"), uniqueId("rules"), uniqueId("rules")];

let matrix: pg.Client;
beforeAll(async () => {
  await asOwner(async (owner) => {
    for (const company of [ours, theirs]) {
      for (const [table, insert] of ROWS) await owner.query(`INSERT INTO public.${table} ${insert}`, [company]);
    }
  });
  matrix = await matrixClient();
});
afterAll(() => matrix.end());

/**
 * What one statement does in a transaction of its own, with this company set, or none. It gives the number of rows, or
 * the code of the error, and nothing it does stays.
 */
async function attempt(client: pg.Client, company: string | undefined, statement: string, values: unknown[] = []): Promise<number | string> {
  return inRolledBackTransaction(client, async () => {
    if (company !== undefined) await client.query("SELECT set_config('app.tenant_id', $1, true)", [company]);
    try {
      return (await client.query(statement, values)).rowCount ?? 0;
    } catch (error) {
      return (error as { code?: string }).code ?? String(error);
    }
  });
}

const REFUSED_BY_POLICY = "42501";

describe("every table", () => {
  it("is in this test, has the company first in its key, and forces row-level security on its owner too", async () => {
    const { rows } = await asOwner((owner) =>
      owner.query<{ name: string; first_key: string; secured: boolean; forced: boolean; owner_may_truncate: boolean; described: boolean }>(
        `SELECT c.relname AS name, a.attname AS first_key, c.relrowsecurity AS secured, c.relforcerowsecurity AS forced,
                has_table_privilege(c.relowner, c.oid, 'TRUNCATE') AS owner_may_truncate,
                coalesce(obj_description(c.oid, 'pg_class'), '') <> '' AS described
         FROM pg_class c
         JOIN pg_index i ON i.indrelid = c.oid AND i.indisprimary
         JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = i.indkey[0]
         WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' ORDER BY c.relname`,
      ),
    );
    expect(rows.map((row) => row.name)).toEqual(TABLES.toSorted());
    for (const { name, ...rules } of rows) {
      expect(rules, name).toEqual({ first_key: "org_id", secured: true, forced: true, owner_may_truncate: false, described: true });
    }
  });

  it("points at other tables through the company, so a row can't belong to two", async () => {
    const { rows } = await asOwner((owner) =>
      owner.query<{ name: string; here: string; there: string }>(
        `SELECT k.conrelid::regclass::text || '.' || k.conname AS name, here.attname AS here, there.attname AS there
         FROM pg_constraint k
         JOIN pg_attribute here ON here.attrelid = k.conrelid AND here.attnum = k.conkey[1]
         JOIN pg_attribute there ON there.attrelid = k.confrelid AND there.attnum = k.confkey[1]
         WHERE k.contype = 'f' AND k.connamespace = 'public'::regnamespace`,
      ),
    );
    expect(rows.length).toBeGreaterThanOrEqual(11);
    for (const { name, here, there } of rows) expect([here, there], name).toEqual(["org_id", "org_id"]);
    // And so it is: our product can't have a supplier that only they have.
    await asOwner((owner) => owner.query("INSERT INTO public.suppliers (org_id, supplier_number, name) VALUES ($1, 7, 'Only theirs')", [theirs]));
    expect(await attempt(matrix, ours, "UPDATE public.products SET usual_supplier = 7 WHERE org_id = $1", [ours])).toBe("23503");
  });

  it("has one rule for reading and writing, the same everywhere, and no other policy", async () => {
    type Policy = { table: string; policy: string; command: string; roles: string; reads: string | null; writes: string | null };
    const { rows } = await asOwner((owner) =>
      owner.query<Policy>(
        `SELECT tablename AS table, policyname AS policy, cmd AS command, roles::text AS roles, qual AS reads, with_check AS writes
         FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname`,
      ),
    );
    const OWN = "(org_id = current_setting('app.tenant_id'::text, true))";
    const expected = TABLES.toSorted().flatMap((table): Policy[] =>
      table === "used_confirmations"
        ? [
            { table, policy: "company_rows", command: "SELECT", roles: "{public}", reads: OWN, writes: null },
            { table, policy: "company_rows_added", command: "INSERT", roles: "{public}", reads: null, writes: OWN },
            // Only an expired confirmation may be forgotten.
            { table, policy: "company_rows_expired", command: "DELETE", roles: "{public}", reads: `(${OWN} AND (expires_at < now()))`, writes: null },
          ]
        : [{ table, policy: "company_rows", command: "ALL", roles: "{public}", reads: OWN, writes: OWN }],
    );
    expect(rows).toEqual(expected);
  });

  it("can't be emptied, not even by its owner", async () => {
    const owner = await ownerClient();
    try {
      for (const table of TABLES) expect(await attempt(owner, undefined, `TRUNCATE public.${table} CASCADE`), table).toBe(REFUSED_BY_POLICY);
    } finally {
      await owner.end();
    }
  });
});

describe.each(ROWS)("%s", (table, insert) => {
  it("shows a company its own rows only, and nothing without a company", async () => {
    const { rows } = await inRolledBackTransaction(matrix, async () => {
      await matrix.query("SELECT set_config('app.tenant_id', $1, true)", [ours]);
      return matrix.query<{ org_id: string }>(`SELECT DISTINCT org_id FROM public.${table}`);
    });
    expect(rows).toEqual([{ org_id: ours }]);
    expect(await attempt(matrix, undefined, `SELECT 1 FROM public.${table}`)).toBe(0);
    expect(await attempt(matrix, "", `SELECT 1 FROM public.${table}`)).toBe(0);
    expect(await attempt(matrix, ours, `SELECT 1 FROM public.${table} WHERE org_id = $1`, [theirs])).toBe(0);
  });

  it("takes no row for another company, and none without a company", async () => {
    expect(await attempt(matrix, ours, `INSERT INTO public.${table} ${insert}`, [nobodys])).toBe(REFUSED_BY_POLICY);
    expect(await attempt(matrix, undefined, `INSERT INTO public.${table} ${insert}`, [ours])).toBe(REFUSED_BY_POLICY);
  });

  it("lets nobody change or delete another company's rows, or give a row away", async () => {
    expect(await attempt(matrix, ours, `UPDATE public.${table} SET org_id = org_id WHERE org_id = $1`, [theirs])).toBe(0);
    expect(await attempt(matrix, ours, `DELETE FROM public.${table} WHERE org_id = $1`, [theirs])).toBe(0);
    // A used confirmation can't be changed at all, so there the row isn't even found.
    expect(await attempt(matrix, ours, `UPDATE public.${table} SET org_id = $2 WHERE org_id = $1`, [ours, nobodys])).toBe(
      table === "used_confirmations" ? 0 : REFUSED_BY_POLICY,
    );
  });
});

describe("the Worker's role", () => {
  let app: pg.Client;
  beforeAll(async () => {
    app = await appClient();
  });
  afterAll(() => app.end());

  it("is what the HYPERDRIVE binding connects as, with a limit of five seconds on every statement", async () => {
    const [row] = await withTenant({ orgId: ours, requestId: "rules" }, "read", (db) =>
      db.query(sql`SELECT current_user::text AS role, current_setting('statement_timeout') AS timeout, $1::text AS company`),
    );
    expect(row).toEqual({ role: "stockroom_app", timeout: "5s", company: ours });
    expect(env.HYPERDRIVE.connectionString).not.toContain("owner");
  });

  it("can't get around the rules: it is no superuser, belongs to no other role, and can't make anything", async () => {
    const { rows } = await asOwner((owner) =>
      owner.query(
        `SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication,
                (SELECT count(*)::integer FROM pg_auth_members m WHERE m.member = r.oid) AS member_of,
                (SELECT count(*)::integer FROM pg_class c WHERE c.relowner = r.oid) AS owns
         FROM pg_roles r WHERE rolname = 'stockroom_app'`,
      ),
    );
    expect(rows).toEqual([{ rolsuper: false, rolbypassrls: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, member_of: 0, owns: 0 }]);
    expect(await attempt(app, ours, "CREATE TABLE public.mine (x integer)")).toBe(REFUSED_BY_POLICY);
    expect(await attempt(app, ours, "SELECT 1 FROM meta.schema_migrations")).toBe(REFUSED_BY_POLICY);
    expect(await attempt(app, ours, "ALTER TABLE public.products DISABLE ROW LEVEL SECURITY")).toBe(REFUSED_BY_POLICY);
  });

  it("has exactly the rights that the tools need", async () => {
    const { rows } = await asOwner((owner) =>
      owner.query<{ name: string; granted: string; columns: string[] | null }>(
        `SELECT c.relname AS name, a.privilege_type AS granted, NULL::text[] AS columns
         FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
         WHERE c.relnamespace = 'public'::regnamespace AND a.grantee = 'stockroom_app'::regrole
         UNION ALL
         SELECT c.relname, a.privilege_type, array_agg(t.attname::text ORDER BY t.attnum)
         FROM pg_class c JOIN pg_attribute t ON t.attrelid = c.oid CROSS JOIN LATERAL aclexplode(t.attacl) a
         WHERE c.relnamespace = 'public'::regnamespace AND a.grantee = 'stockroom_app'::regrole
         GROUP BY c.relname, a.privilege_type`,
      ),
    );
    const rights: Record<string, string[]> = {};
    for (const { name, granted, columns } of rows) {
      (rights[name] ??= []).push(columns === null ? granted : `${granted} (${columns.join(", ")})`);
    }
    for (const list of Object.values(rights)) list.sort();
    expect(rights).toEqual({
      company_settings: ["INSERT", "SELECT", "UPDATE (currency, approval_limit)"],
      playbook_lines: ["DELETE", "INSERT", "SELECT"],
      used_confirmations: ["DELETE", "INSERT", "SELECT"],
      // Not `at`: the database says when something happened, never the server. The same for the two ledgers below.
      audit_log: ["INSERT (org_id, user_id, tool, outcome, request_id, duration_ms)", "SELECT"],
      categories: ["INSERT", "SELECT"],
      suppliers: ["INSERT", "SELECT", "UPDATE (name, phone, delivery_days, minimum_order, payment_days, note, active)"],
      products: ["INSERT", "SELECT", "UPDATE (name, category_number, reorder_level, target_level, usual_supplier, active)"],
      product_names: ["DELETE", "INSERT", "SELECT"],
      supplier_prices: ["DELETE", "INSERT", "SELECT", "UPDATE (unit_price, since)"],
      purchase_orders: ["INSERT", "SELECT"],
      purchase_order_lines: ["INSERT", "SELECT"],
      purchase_order_events: ["INSERT (org_id, order_number, event_number, status, done_by, note, delivery_number, expected_on)", "SELECT"],
      stock_movements: ["INSERT (org_id, product_code, recorded_by, reason, quantity, note, order_number, delivery_number)", "SELECT"],
      imports: ["INSERT (org_id, import_number, kind, header, supplier_number, started_by)", "SELECT"],
      import_rows: ["INSERT", "SELECT", "UPDATE (product_code, reason)"],
      ...Object.fromEntries(VIEWS.map((view) => [view, ["SELECT"]])),
    });
  });

  it("can't rewrite history, or delete what others point at", async () => {
    for (const table of ["audit_log", "purchase_orders", "purchase_order_lines", "purchase_order_events", "stock_movements", "imports", "import_rows"]) {
      expect(await attempt(app, ours, `UPDATE public.${table} SET org_id = org_id`), table).toBe(REFUSED_BY_POLICY);
    }
    for (const table of TABLES.filter((name) => !["playbook_lines", "product_names", "supplier_prices", "used_confirmations"].includes(name))) {
      expect(await attempt(app, ours, `DELETE FROM public.${table}`), table).toBe(REFUSED_BY_POLICY);
    }
    const backdated = "INSERT INTO public.stock_movements (org_id, product_code, recorded_by, reason, quantity, recorded_at) VALUES ($1, 'RICE', 'user_1', 'sold', -1, '2020-01-01')";
    expect(await attempt(app, ours, backdated, [ours])).toBe(REFUSED_BY_POLICY);
  });

  it("sees a new table only after somebody decided so", async () => {
    const may = await asOwner((owner) =>
      inRolledBackTransaction(owner, async () => {
        await owner.query("CREATE TABLE public.something_new (org_id text PRIMARY KEY)");
        return owner.query("SELECT has_table_privilege('stockroom_app', 'public.something_new', 'SELECT, INSERT, UPDATE, DELETE') AS may");
      }),
    );
    expect(may.rows).toEqual([{ may: false }]);
  });

  it("sees its own company only through the views too", async () => {
    for (const view of VIEWS) {
      const { rows } = await inRolledBackTransaction(app, async () => {
        await app.query("SELECT set_config('app.tenant_id', $1, true)", [ours]);
        return app.query(`SELECT DISTINCT org_id FROM public.${view}`);
      });
      expect(rows, view).toEqual([{ org_id: ours }]);
      expect(await attempt(app, undefined, `SELECT 1 FROM public.${view}`), view).toBe(0);
    }
  });
});

describe("the migration that makes the Worker's role", () => {
  it("refuses a role that could get around the rules, by itself or through another one", async () => {
    const migration = env.TEST_PG_MIGRATIONS.find((file) => file.name === "0001_connector_role.sql")!;
    const owner = await ownerClient();
    try {
      for (const preparation of [
        "ALTER ROLE stockroom_app BYPASSRLS",
        "CREATE ROLE borrowed_power NOLOGIN BYPASSRLS; GRANT borrowed_power TO stockroom_app",
      ]) {
        await inRolledBackTransaction(owner, async () => {
          await owner.query(preparation);
          await expect(owner.query(migration.sql), preparation).rejects.toThrow("stockroom_app exists and can bypass row-level security");
        });
      }
      // With the role as it is, the same file is fine.
      await inRolledBackTransaction(owner, () => owner.query(migration.sql));
    } finally {
      await owner.end();
    }
  });
});

describe("a row that makes no sense", () => {
  const CHECK = "23514";
  const movement = (reason: string, quantity: number, delivery = "NULL, NULL") =>
    attempt(
      matrix,
      ours,
      `INSERT INTO public.stock_movements (org_id, product_code, recorded_by, reason, quantity, order_number, delivery_number)
       VALUES ($1, 'RICE', 'user_1', $2, $3, ${delivery})`,
      [ours, reason, quantity],
    );

  it("is refused in the ledger: goods that come in are above zero, goods that go out below", async () => {
    for (const reason of MOVEMENT_REASONS.filter((name) => name !== "count" && name !== "received")) {
      const comesIn = reason === "opening" || (REASONS_IN as readonly string[]).includes(reason);
      expect([await movement(reason, 2), await movement(reason, -2)], reason).toEqual(comesIn ? [1, CHECK] : [CHECK, 1]);
    }
    // A count holds the difference it found, also none.
    expect([await movement("count", 2), await movement("count", -2), await movement("count", 0)]).toEqual([1, 1, 1]);
    // Goods received always belong to a delivery, and nothing else does.
    expect([await movement("received", 2), await movement("sold", -2, "1, 1")]).toEqual([CHECK, CHECK]);
    // And the delivery must be one that happened.
    expect(await movement("received", 2, "1, 1")).toBe("23503");
  });

  it("is refused in an order's history", async () => {
    const event = (status: string, delivery: number | null, day: string | null, number = 2) =>
      attempt(
        matrix,
        ours,
        `INSERT INTO public.purchase_order_events (org_id, order_number, event_number, status, done_by, delivery_number, expected_on)
         VALUES ($1, 1, $2, $3, 'user_1', $4, $5)`,
        [ours, number, status, delivery, day],
      );
    const DAY = "2027-01-05";
    expect([await event("sent", null, null), await event("sent", null, DAY), await event("sent", 1, null)]).toEqual([1, 1, CHECK]);
    // Partly received: a delivery came, or the supplier named a new day for the rest. Never both, never neither.
    expect([await event("partly_received", 1, null), await event("partly_received", null, DAY)]).toEqual([1, 1]);
    expect([await event("partly_received", 1, DAY), await event("partly_received", null, null)]).toEqual([CHECK, CHECK]);
    expect([await event("received", 1, null), await event("received", null, null), await event("received", 1, DAY)]).toEqual([1, CHECK, CHECK]);
    expect([await event("cancelled", null, null), await event("cancelled", null, DAY)]).toEqual([1, CHECK]);
    // Every event has the next number, so two at the same moment can't both be the second one.
    expect(await event("sent", null, null, 1)).toBe(CHECK);
    expect(await event("approved", null, null, 1)).toBe("23505");
  });

  it("is refused in the catalog and the settings", async () => {
    const product = (changes: string) => attempt(matrix, ours, `UPDATE public.products SET ${changes} WHERE org_id = $1`, [ours]);
    for (const changes of ["product_code = 'rice'", "name = ' Rice'", "name = E'Ri\\nce'", "unit = 'sack'", "reorder_level = -1", "reorder_level = 10, target_level = 5"]) {
      expect(await product(changes), changes).toBe(CHECK);
    }
    expect(await attempt(matrix, ours, "UPDATE public.supplier_prices SET unit_price = 0")).toBe(CHECK);
    expect(await attempt(matrix, ours, "UPDATE public.suppliers SET phone = '0300 1234567'")).toBe(CHECK);
    expect(await attempt(matrix, ours, "UPDATE public.company_settings SET approval_limit = -1")).toBe(CHECK);
    // A playbook's line is one line, and a list holds no more lines than the server takes.
    for (const changes of ["line = ' Order'", "line = E'Order\\nrice'", "line = ''", "kind = 'targets'", `position = ${Math.max(...Object.values(PLAYBOOK_LINES)) + 1}`]) {
      expect(await attempt(matrix, ours, `UPDATE public.playbook_lines SET ${changes} WHERE org_id = $1`, [ours]), changes).toBe(CHECK);
    }
    // Prices in a list are one supplier's, and no other list has one.
    expect(await attempt(matrix, ours, "UPDATE public.imports SET kind = 'supplier_prices' WHERE org_id = $1", [ours])).toBe(CHECK);
    expect(await attempt(matrix, ours, "UPDATE public.imports SET supplier_number = 1 WHERE org_id = $1", [ours])).toBe(CHECK);
    // A row of it is done or it failed, never both, and the list's first line is no row.
    for (const changes of ["product_code = 'RICE', reason = 'No product'", "reason = ''", "line = 1"]) {
      expect(await attempt(matrix, ours, `UPDATE public.import_rows SET ${changes} WHERE org_id = $1`, [ours]), changes).toBe(CHECK);
    }
    // The same name twice, however it is written.
    expect(await attempt(matrix, ours, "INSERT INTO public.categories (org_id, category_number, name) VALUES ($1, 2, 'GROCERY')", [ours])).toBe("23505");
  });

  it("is never forgotten early: only an expired confirmation can be deleted", async () => {
    const added = "INSERT INTO public.used_confirmations (org_id, confirmation_id, expires_at) VALUES ($1, gen_random_uuid(), now() + interval '1 minute')";
    const deleted = await inRolledBackTransaction(matrix, async () => {
      await matrix.query("SELECT set_config('app.tenant_id', $1, true)", [ours]);
      await matrix.query(added, [ours]);
      return matrix.query("DELETE FROM public.used_confirmations");
    });
    // The expired one that beforeAll made goes, and the one that still counts stays.
    expect(deleted.rowCount).toBe(1);
  });
});

describe("the words that the code and the database share", () => {
  /** The words that a column's CHECK allows. */
  async function wordsOf(table: string, column: string): Promise<string[]> {
    const { rows } = await asOwner((owner) =>
      owner.query<{ rule: string }>("SELECT pg_get_constraintdef(oid) AS rule FROM pg_constraint WHERE contype = 'c' AND conrelid = $1::regclass", [`public.${table}`]),
    );
    const list = rows.map(({ rule }) => new RegExp(`^CHECK \\(\\(${column} = ANY \\(ARRAY\\[(.*)\\]\\)\\)\\)$`).exec(rule)?.[1]).find((found) => found !== undefined);
    return [...(list ?? "").matchAll(/'([^']+)'/g)].map((word) => word[1]!).toSorted();
  }

  it.each([
    ["products", "unit", UNITS],
    ["purchase_order_events", "status", ORDER_STATUSES],
    ["stock_movements", "reason", MOVEMENT_REASONS],
    ["company_settings", "currency", CURRENCIES],
    ["playbook_lines", "kind", PLAYBOOK_KINDS],
    ["imports", "kind", IMPORT_KINDS],
  ] as const)("are the same for %s.%s", async (table, column, words) => {
    expect(await wordsOf(table, column)).toEqual([...words].toSorted());
  });
});
