// Locks that last until the transaction ends, so that two people doing the same thing take turns.
//
// - An order is locked by its number while its state changes. Its rows are only ever added, so there is no row to
//   lock, and the connector role couldn't lock one: that needs the right to change it.
// - A name or a number that must be given once per company (an order's number, a product's code or name) is locked by
//   its kind while the next free one is found. So is the playbook, while its lists are replaced.
// - An import is locked by its number while a piece of it is worked through (src/imports/store.ts).
//
// The lock's key is the company and what is locked, so companies never wait for each other. (Two keys could share a
// hash; then one of them waits a moment for nothing.) Products are locked by their own rows (src/inventory/
// products.ts), and always after an order, so no two transactions can wait for each other.

import { type TenantDb, sql } from "../tenancy/db";

const LOCK = sql`SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2, 0))`;

/** Waits for, and takes, the company's lock on one order. */
export async function lockOrder(db: TenantDb, orderNumber: number): Promise<void> {
  await db.query(LOCK, `order:${orderNumber}`);
}

/** Waits for, and takes, the company's lock on one import. */
export async function lockImport(db: TenantDb, importNumber: number): Promise<void> {
  await db.query(LOCK, `import:${importNumber}`);
}

/** Waits for, and takes, the company's lock on giving out one kind of number or name. */
export async function lockNaming(db: TenantDb, kind: "orders" | "products" | "suppliers" | "playbook" | "imports"): Promise<void> {
  await db.query(LOCK, `naming:${kind}`);
}
