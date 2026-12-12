// Storing a company's policy documents (data-model.md): one row per document, one per rule. A
// document is always replaced whole, inside the caller's transaction with the company set, so a
// search never sees half of one version and half of another. add_policy_document runs it through
// withTenant, and `npm run embed` and the test setup through a transaction of their own; both give
// it a TenantDb, which sends the company as $1.

import { type TenantDb, sql } from "../sales/db.ts";
import { vectorLiteral } from "./embed.ts";
import type { Passage } from "./split.ts";

const COUNT_PASSAGES = sql`
  SELECT count(*)::int AS n FROM public.policy_passages WHERE org_id = $1 AND document_id = $2`;

const DELETE_PASSAGES = sql`
  DELETE FROM public.policy_passages WHERE org_id = $1 AND document_id = $2`;

const UPSERT_DOCUMENT = sql`
  INSERT INTO public.policy_documents (org_id, document_id, title) VALUES ($1, $2, $3)
  ON CONFLICT (org_id, document_id) DO UPDATE SET title = EXCLUDED.title, updated_at = now()`;

// One statement for every rule: the lines, texts and vectors arrive as three arrays.
const INSERT_PASSAGES = sql`
  INSERT INTO public.policy_passages (org_id, document_id, line, content, embedding)
  SELECT $1, $2, rule.line, rule.content, rule.embedding::vector
    FROM unnest($3::int[], $4::text[], $5::text[]) AS rule(line, content, embedding)`;

export interface ReplaceResult {
  passages: number;
  /** True when the company already had a document with this ID. */
  replaced: boolean;
  previousPassages: number;
}

/** Replaces one document for the transaction's company. `vectors[i]` is `passages[i]`'s embedding. */
export async function replaceDocument(
  db: TenantDb,
  documentId: string,
  title: string,
  passages: Passage[],
  vectors: number[][],
): Promise<ReplaceResult> {
  if (passages.length !== vectors.length) throw new Error("Each passage needs exactly one vector.");
  // The document row first: writing it locks it, so a second replace of the same document waits
  // here until this one commits, and then counts and deletes this version's rules, not the older
  // ones (found in the end-of-step review, T053; test/store.test.ts).
  await db.query(UPSERT_DOCUMENT, documentId, title);
  const [counted] = await db.query<{ n: number }>(COUNT_PASSAGES, documentId);
  const previousPassages = counted?.n ?? 0;
  await db.query(DELETE_PASSAGES, documentId);
  await db.query(
    INSERT_PASSAGES,
    documentId,
    passages.map((p) => p.line),
    passages.map((p) => p.content),
    vectors.map(vectorLiteral),
  );
  return { passages: passages.length, replaced: previousPassages > 0, previousPassages };
}

const PRODUCTS_WITHOUT_EMBEDDING = sql`
  SELECT product_code, description FROM public.products
   WHERE org_id = $1 AND description IS NOT NULL AND description_embedding IS NULL
   ORDER BY product_code`;

const SET_PRODUCT_EMBEDDING = sql`
  UPDATE public.products SET description_embedding = $3::vector WHERE org_id = $1 AND product_code = $2`;

/** The company's products that have a description but no embedding yet. */
export function productsToEmbed(db: TenantDb): Promise<{ product_code: string; description: string }[]> {
  return db.query<{ product_code: string; description: string }>(PRODUCTS_WITHOUT_EMBEDDING);
}

/** Stores a product description's embedding. Only the owner's scripts may: the Worker can't. */
export async function setProductEmbedding(db: TenantDb, productCode: string, vector: number[]): Promise<void> {
  await db.query(SET_PRODUCT_EMBEDDING, productCode, vectorLiteral(vector));
}
