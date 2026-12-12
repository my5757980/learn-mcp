import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedCompany } from "../db/seed.ts";
import { searchPolicies, searchProducts } from "../src/retrieval/search";
import { replaceDocument, setProductEmbedding } from "../src/retrieval/store";
import { DIMENSIONS } from "../src/retrieval/test-embedder";
import { asCompany } from "./fixtures/policies";
import { ownerClient, uniqueOrgId } from "./helpers/pg";

// The threshold and the order use the true similarity; only the number returned is rounded to three
// decimals (found by the second review, Codex, T054). Before, a rule at 0.5496 rounded to 0.550 and
// passed a threshold of 0.55, and two rules 0.0008 apart tied at 0.650 and came back in document
// order instead of nearest first.

/** A unit vector at exactly `similarity` from QUESTION, turned towards `axis`. */
function at(similarity: number, axis: number): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0);
  vector[0] = similarity;
  vector[axis] = Math.sqrt(1 - similarity * similarity);
  return vector;
}

/** The question points along the first axis, so a vector's first number is its similarity to it. */
const QUESTION = at(1, 1);

let owner: pg.Client;
beforeAll(async () => {
  owner = await ownerClient();
});
afterAll(async () => {
  await owner.end();
});

describe("the threshold and the order of a search by meaning", () => {
  it("leaves out a rule just below the threshold, and puts the nearer of two close rules first", async () => {
    const orgId = uniqueOrgId("boundary-rules");
    const rule = (content: string) => [{ line: 2, content }];
    await asCompany(owner, orgId, async (db) => {
      await replaceDocument(db, "a-first", "A", rule("1. Further by 0.0008."), [at(0.6496, 1)]);
      await replaceDocument(db, "b-second", "B", rule("1. Nearer by 0.0008."), [at(0.6504, 2)]);
      await replaceDocument(db, "c-below", "C", rule("1. Just below the threshold."), [at(0.5496, 3)]);
    });

    const found = await asCompany(owner, orgId, (db) => searchPolicies(db, QUESTION, 0.55));

    expect(found.map((match) => [match.document, match.similarity])).toEqual([
      ["b-second", 0.65],
      ["a-first", 0.65],
    ]);
  });

  it("does the same for products: none just below the threshold, and the nearer first", async () => {
    const orgId = uniqueOrgId("boundary-products");
    await seedCompany(owner, orgId);
    // The company's first three codes in the database's own order, the order a tie used to fall back to.
    const { rows } = await owner.query<{ code: string }>(
      "SELECT product_code AS code FROM public.products WHERE org_id = $1 ORDER BY product_code LIMIT 3",
      [orgId],
    );
    const [first, second, third] = rows.map((row) => row.code);
    if (!first || !second || !third) throw new Error("The seeded company has fewer than three products.");
    await asCompany(owner, orgId, async (db) => {
      await setProductEmbedding(db, first, at(0.5996, 1));
      await setProductEmbedding(db, second, at(0.6996, 2));
      await setProductEmbedding(db, third, at(0.7004, 3));
    });

    const found = await asCompany(owner, orgId, (db) => searchProducts(db, QUESTION, 0.6));

    expect(found.map((match) => [match.code, match.similarity])).toEqual([
      [third, 0.7],
      [second, 0.7],
    ]);
  });
});
