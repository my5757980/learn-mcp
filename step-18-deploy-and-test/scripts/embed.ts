// npm run embed -- --company <company id> --policies <standard|saffron> [--embedder test] [--all-products]
// (the step-18-dev branch), and npm run embed:staging -- … or embed:production -- … (the
// step-18-staging or step-18 branch).
//
// Loads one company's policies (contracts/scripts-and-ci.md): splits each document in
// policies/<set>/ into one passage per rule, embeds the rules with bge-m3 (or the test embedder), and
// replaces each document for the company in one transaction with the company set, so running it
// again is safe. Then it embeds the company's product descriptions that have no embedding yet, or
// all of them with --all-products, as after a change of model, and stores them in one transaction
// only once all are embedded.
// The company's tier record (in the shared database) says which tenant database it lives in, as the
// Worker's router does. A company with no products there is refused, so a mistyped ID loads nothing.
// Node 26 runs this file directly; it prints counts and names only.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { maskSecrets } from "../db/mask.ts";
import { SEED_ID_PATTERN } from "../db/seed.ts";
import { setCompany } from "../db/tenant.ts";
import { type EmbedTexts, embed } from "../src/retrieval/embed.ts";
import { splitRules } from "../src/retrieval/split.ts";
import { productsToEmbed, replaceDocument, setProductEmbedding } from "../src/retrieval/store.ts";
import { type FixedSql, type TenantDb, sql } from "../src/sales/db.ts";
import { connectAsOwner } from "./owner-url.ts";
import { embedRemotely } from "./workers-ai.ts";

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const orgId = option("company") ?? "";
const set = option("policies") ?? "";
const embedder = option("embedder") ?? "bge-m3";
if (!SEED_ID_PATTERN.test(orgId) || (set !== "standard" && set !== "saffron") || (embedder !== "bge-m3" && embedder !== "test")) {
  console.error("Use: npm run embed -- --company <company id> --policies <standard|saffron> [--embedder test]");
  process.exit(1);
}
const allProducts = args.includes("--all-products");
const TIER_RECORD = sql`SELECT database_binding FROM public.tenants WHERE org_id = $1`;
const PRODUCT_COUNT = sql`SELECT count(*)::int AS n FROM public.products WHERE org_id = $1`;
const ALL_DESCRIBED_PRODUCTS = sql`
  SELECT product_code, description FROM public.products
   WHERE org_id = $1 AND description IS NOT NULL
   ORDER BY product_code`;
const embedTexts: EmbedTexts = embedder === "test" ? (texts) => embed({ EMBEDDINGS: "test" }, texts) : embedRemotely;

/** Runs `work` in one transaction with the company set, as a TenantDb, on an owner's client. */
async function asCompany<T>(client: pg.Client, work: (db: TenantDb) => Promise<T>): Promise<T> {
  await client.query("BEGIN");
  try {
    await setCompany(client, orgId);
    const db: TenantDb = {
      query: async <R extends Record<string, unknown>>(text: FixedSql, ...rest: unknown[]) =>
        (await client.query(text.text, [orgId, ...rest])).rows as R[],
      catalog: async <R extends Record<string, unknown>>(text: FixedSql) => (await client.query(text.text)).rows as R[],
    };
    const result = await work(db);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

/** The owner's connection to the database the company lives in, from its tier record. */
async function companyDatabase(): Promise<pg.Client> {
  const shared = await connectAsOwner();
  try {
    // Read with the company set, so the answer doesn't depend on the owner bypassing the rules.
    const rows = await asCompany(shared, (db) => db.query<{ database_binding: string | null }>(TIER_RECORD));
    const binding = rows[0]?.database_binding ?? null;
    if (binding === null) return shared;
    if (binding !== "HYPERDRIVE_SAFFRON") throw new Error(`${orgId}'s tier record names ${binding}, which this script doesn't know.`);
  } catch (error) {
    await shared.end().catch(() => {});
    throw error;
  }
  await shared.end().catch(() => {});
  return connectAsOwner("SAFFRON_DATABASE_OWNER_URL");
}

let client: pg.Client | undefined;
try {
  client = await companyDatabase();
  // Found in the end-of-step review (T053): a mistyped company ID loaded policies for a company that
  // doesn't exist. Every real company has products (npm run db:seed), so check that first.
  const [products] = await asCompany(client, (db) => db.query<{ n: number }>(PRODUCT_COUNT));
  if ((products?.n ?? 0) === 0) {
    throw new Error(
      `The company ${orgId} has no products in its database, so nothing was loaded. Check the company ID, ` +
        "or load its sales first with npm run db:seed.",
    );
  }
  const folder = join(import.meta.dirname, "..", "policies", set);
  for (const name of readdirSync(folder).filter((n) => n.endsWith(".md")).sort()) {
    const documentId = name.slice(0, -3);
    const { title, passages } = splitRules(readFileSync(join(folder, name), "utf8"));
    const vectors = await embedTexts(passages.map((p) => p.content));
    const result = await asCompany(client, (db) => replaceDocument(db, documentId, title ?? documentId, passages, vectors));
    console.log(`${documentId}: ${result.passages} passages${result.replaced ? ` (replaced ${result.previousPassages})` : ""}`);
  }
  // Every description is embedded before anything is written, so a failed embedding leaves the
  // stored embeddings as they were (found in the end-of-step review, T053).
  const described = await asCompany(client, (db) =>
    allProducts ? db.query<{ product_code: string; description: string }>(ALL_DESCRIBED_PRODUCTS) : productsToEmbed(db),
  );
  const vectors = await embedTexts(described.map((p) => p.description));
  await asCompany(client, async (db) => {
    for (const [i, product] of described.entries()) {
      const vector = vectors[i];
      if (vector) await setProductEmbedding(db, product.product_code, vector);
    }
  });
  console.log(`products: ${described.length} descriptions embedded with ${embedder}`);
} catch (error) {
  console.error(maskSecrets(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
