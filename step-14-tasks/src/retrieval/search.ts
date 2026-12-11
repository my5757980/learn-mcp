// The two searches by meaning (research R8): nearest first by cosine distance (`<=>`), with the
// model's threshold applied in the same query, for the transaction's company only. The company is
// set by withTenant, and the queries also filter on org_id like every step 06 query, so the rules
// are a second guard. Similarity is 1 minus the distance. The threshold and the order use it
// exactly, and only the number returned is rounded to three decimals: rounding first let 0.5496
// pass a threshold of 0.55 and put tied rules in document order (found by the second review, T054;
// test/search-boundary.test.ts).

import { type TenantDb, sql } from "../sales/db.ts";
import { vectorLiteral } from "./embed.ts";

// The nearest rows come first, from a plain ORDER BY distance LIMIT, the one shape an HNSW index
// (migration 0014) can serve: a tie-breaker or a join in that ORDER BY keeps the planner from using
// it (found with EXPLAIN in T042). The threshold is applied to those nearest rows, which gives the
// same answer as filtering first: a row above the threshold is nearer than every row below it.
export const POLICY_SEARCH = sql`
  SELECT n.document_id AS document, d.title, n.line, n.content AS text,
         round((1 - n.distance)::numeric, 3)::float8 AS similarity
    FROM (
      SELECT document_id, line, content, embedding <=> $2::vector AS distance
        FROM public.policy_passages
       WHERE org_id = $1
       ORDER BY embedding <=> $2::vector
       LIMIT 3
    ) AS n
    JOIN public.policy_documents AS d ON d.org_id = $1 AND d.document_id = n.document_id
   WHERE 1 - n.distance >= $3
   ORDER BY n.distance, n.document_id, n.line`;

export const PRODUCT_SEARCH = sql`
  SELECT code, name, description, round((1 - distance)::numeric, 3)::float8 AS similarity
    FROM (
      SELECT product_code AS code, name, description, description_embedding <=> $2::vector AS distance
        FROM public.products
       WHERE org_id = $1 AND description_embedding IS NOT NULL
       ORDER BY description_embedding <=> $2::vector
       LIMIT 5
    ) AS n
   WHERE 1 - distance >= $3
   ORDER BY distance, code`;

// Search by words, for product codes (research R9): bge-m3 found 0 of 3 code questions by meaning,
// and this found 3 of 3. The codes are taken from the need with a fixed pattern and compared for
// equality, so nothing from the need or the table is ever read as a pattern.
export const PRODUCTS_BY_CODE = sql`
  SELECT product_code AS code, name, coalesce(description, '') AS description, 1::float8 AS similarity
    FROM public.products
   WHERE org_id = $1 AND product_code = ANY($2::text[])
   ORDER BY product_code
   LIMIT 5`;

/** The product codes written in a text, such as P-05, upper-cased: at most five. */
export function productCodesIn(text: string): string[] {
  const codes = text.toUpperCase().match(/\b[A-Z]{1,4}-\d{1,4}\b/g) ?? [];
  return [...new Set(codes)].slice(0, 5);
}

export interface PolicyMatch {
  document: string;
  title: string;
  line: number;
  text: string;
  similarity: number;
}

export interface ProductMatch {
  code: string;
  name: string;
  description: string;
  similarity: number;
}

export function searchPolicies(db: TenantDb, question: number[], threshold: number): Promise<PolicyMatch[]> {
  return db.query<PolicyMatch & Record<string, unknown>>(POLICY_SEARCH, vectorLiteral(question), threshold);
}

export function productsByCode(db: TenantDb, codes: string[]): Promise<ProductMatch[]> {
  return db.query<ProductMatch & Record<string, unknown>>(PRODUCTS_BY_CODE, codes);
}

export function searchProducts(db: TenantDb, need: number[], threshold: number): Promise<ProductMatch[]> {
  return db.query<ProductMatch & Record<string, unknown>>(PRODUCT_SEARCH, vectorLiteral(need), threshold);
}
