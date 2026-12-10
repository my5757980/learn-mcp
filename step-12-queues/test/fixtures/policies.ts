// The test companies' policies and product sentences (step 08), loaded by the test setup in Node,
// after the sales fixtures, with the test embedder, so no test calls Workers AI.
//
// - fixture-a (shared tier) gets policies/standard, and fixture-b (shared tier) and saffron-retail
//   (dedicated tier) get policies/saffron, so a search that crosses companies would show it.
// - The fixtures' products get one sentence each. Fixture B's chilli powder and turmeric have no
//   match in fixture A's catalog, so a spicy question asked as A must never find them.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { setCompany } from "../../db/tenant.ts";
import { type FixedSql, type TenantDb, sql } from "../../src/sales/db.ts";
import { embed } from "../../src/retrieval/embed.ts";
import { splitRules } from "../../src/retrieval/split.ts";
import { productsToEmbed, replaceDocument, setProductEmbedding } from "../../src/retrieval/store.ts";

export type PolicySet = "standard" | "saffron";

const POLICIES = join(import.meta.dirname, "..", "..", "policies");

const SET_DESCRIPTION = sql`
  UPDATE public.products SET description = $3 WHERE org_id = $1 AND product_code = $2`;

/** One sentence per fixture product, by the fixture's letter (test/fixtures/sales.ts). */
const PRODUCT_SENTENCES: Record<"A" | "B", Record<string, string>> = {
  A: {
    "P-1": "Green tea in tea bags, a light drink without milk, often taken after meals.",
    "P-2": "Long-grain aromatic basmati rice for biryani, pulao and everyday meals.",
    "P-3": "Strong black tea for breakfast chai with milk.",
    "P-4": "Moisturising bath soap for daily bathing.",
  },
  B: {
    "P-2": "Hot red chilli powder that makes curries spicy.",
    "P-9": "Ground turmeric that gives curries their yellow colour.",
  },
};

/** The documents of a policy set, read from policies/<set>/. */
export function policyFiles(set: PolicySet): { documentId: string; text: string }[] {
  const folder = join(POLICIES, set);
  return readdirSync(folder)
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => ({ documentId: name.slice(0, -3), text: readFileSync(join(folder, name), "utf8") }));
}

/** Runs `work` in one transaction with the company set, as a TenantDb, on an owner's client. */
export async function asCompany<T>(client: pg.Client, orgId: string, work: (db: TenantDb) => Promise<T>): Promise<T> {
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
    await client.query("ROLLBACK");
    throw error;
  }
}

/** Loads a policy set for a company, and its fixture products' sentences and embeddings. */
export async function loadFixturePolicies(client: pg.Client, orgId: string, set: PolicySet, fixture: "A" | "B"): Promise<void> {
  const env = { EMBEDDINGS: "test" };
  for (const { documentId, text } of policyFiles(set)) {
    const { title, passages } = splitRules(text);
    const vectors = await embed(env, passages.map((p) => p.content));
    await asCompany(client, orgId, (db) => replaceDocument(db, documentId, title ?? documentId, passages, vectors));
  }
  await asCompany(client, orgId, async (db) => {
    for (const [code, sentence] of Object.entries(PRODUCT_SENTENCES[fixture])) {
      await db.query(SET_DESCRIPTION, code, sentence);
    }
    for (const product of await productsToEmbed(db)) {
      const [vector] = await embed(env, [product.description]);
      if (vector) await setProductEmbedding(db, product.product_code, vector);
    }
  });
}

