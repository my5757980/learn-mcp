import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inRolledBackTransaction, ownerClient, saffronOwnerClient } from "./helpers/pg";

// Migration 0013 (data-model.md): the vector extension, the policy tables with the company in every
// key, and a sentence and an embedding column for products, in every tenant database. The rules on
// the new tables are checked with every company table in row-level-security.test.ts and
// data-matrix.test.ts, and stockroom_app's rights in connector-role.test.ts.

let shared: pg.Client;
let saffron: pg.Client;
beforeAll(async () => {
  shared = await ownerClient();
  saffron = await saffronOwnerClient();
});
afterAll(async () => {
  await shared.end();
  await saffron.end();
});

const databases = () => [
  ["the shared database", shared],
  ["Saffron's database", saffron],
] as const;

describe("migration 0013, in every tenant database", () => {
  it("installs the vector extension", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query("SELECT extversion FROM pg_extension WHERE extname = 'vector'");
      expect(rows, name).toHaveLength(1);
    }
  });

  it("keys both policy tables by company, and removes a document's rules with it", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ name: string; type: string; columns: string; on_delete: string }>(
        `SELECT c.conrelid::regclass::text AS name, c.contype AS type,
                (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY AS k(num, ord)
                   JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num) AS columns,
                c.confdeltype AS on_delete
           FROM pg_constraint c
          WHERE c.conrelid IN ('public.policy_documents'::regclass, 'public.policy_passages'::regclass)
            AND c.contype IN ('p', 'f')
          ORDER BY 1, 2`,
      );
      expect(rows, name).toEqual([
        { name: "policy_documents", type: "p", columns: "org_id,document_id", on_delete: " " },
        { name: "policy_passages", type: "f", columns: "org_id,document_id", on_delete: "c" },
        { name: "policy_passages", type: "p", columns: "org_id,document_id,line", on_delete: " " },
      ]);
    }
  });

  it("gives every embedding column 1,024 numbers, and refuses another length", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ item: string }>(
        `SELECT a.attrelid::regclass::text || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) AS item
           FROM pg_attribute a
          WHERE a.attrelid IN ('public.policy_passages'::regclass, 'public.products'::regclass)
            AND a.attname IN ('embedding', 'description', 'description_embedding') AND NOT a.attisdropped
          ORDER BY 1`,
      );
      expect(rows.map((row) => row.item), name).toEqual([
        "policy_passages.embedding vector(1024)",
        "products.description text",
        "products.description_embedding vector(1024)",
      ]);
    }
    const error = await inRolledBackTransaction(shared, () =>
      shared.query("SELECT '[1,2,3]'::vector(1024)").then(
        () => null,
        (e: { code?: string }) => e,
      ),
    );
    expect(error?.code).toBe("22000");
  });

  it("describes both tables and the product columns for describe_schema", async () => {
    const { rows } = await shared.query<{ item: string }>(
      `SELECT coalesce(obj_description('public.policy_documents'::regclass, 'pg_class'), '') AS item
       UNION ALL SELECT coalesce(obj_description('public.policy_passages'::regclass, 'pg_class'), '')
       UNION ALL SELECT coalesce(col_description('public.products'::regclass, (SELECT attnum FROM pg_attribute
         WHERE attrelid = 'public.products'::regclass AND attname = 'description')), '')`,
    );
    for (const row of rows) expect(row.item.length).toBeGreaterThan(20);
  });

  // Migration 0014 (research R10): an HNSW index for cosine distance on both embedding columns.
  it("indexes both embedding columns with HNSW for cosine distance, in every tenant database", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ indexname: string; indexdef: string }>(
        `SELECT indexname, indexdef FROM pg_indexes
          WHERE schemaname = 'public' AND indexdef LIKE '%USING hnsw%' ORDER BY indexname`,
      );
      expect(rows.map((row) => row.indexname), name).toEqual(["policy_passages_embedding_hnsw", "products_description_embedding_hnsw"]);
      for (const row of rows) expect(row.indexdef, name).toContain("vector_cosine_ops");
    }
  });

  it("writes a sentence for every product of the demo catalog", async () => {
    const { rows } = await shared.query<{ products: number; missing: number }>(
      `SELECT count(*)::int AS products, count(*) FILTER (WHERE description IS NULL)::int AS missing
         FROM public.products WHERE org_id = 'stockroom-demo'`,
    );
    expect(rows[0]).toEqual({ products: 27, missing: 0 });
  });
});
