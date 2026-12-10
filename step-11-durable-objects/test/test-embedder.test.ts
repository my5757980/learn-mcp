import { describe, expect, it } from "vitest";
import { DIMENSIONS, testEmbedding } from "../src/retrieval/test-embedder";

// The deterministic test embedder (research R4): no network, the same vector every time, and words
// shared between a question and a rule pull them together.

const cosine = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * (b[i] ?? 0), 0);

describe("the test embedder", () => {
  it("gives the same vector for the same text", () => {
    expect(testEmbedding("Can I give a new customer 15% off?")).toEqual(testEmbedding("Can I give a new customer 15% off?"));
  });

  it("gives 1,024 finite numbers of length 1, even for empty text", () => {
    for (const text of ["Returns within 30 days.", "", "!!!"]) {
      const vector = testEmbedding(text);
      expect(vector).toHaveLength(DIMENSIONS);
      expect(vector.every(Number.isFinite)).toBe(true);
      expect(Math.sqrt(cosine(vector, vector))).toBeCloseTo(1, 6);
    }
  });

  it("puts a question closer to a rule that shares its words than to an unrelated rule", () => {
    const question = testEmbedding("Can I give a discount to a new customer?");
    const rule = testEmbedding("1. A new customer's first order may get a discount of at most 10% off the list price.");
    const other = testEmbedding("4. An invoice still unpaid after 45 days puts the account on hold.");
    expect(cosine(question, rule)).toBeGreaterThan(cosine(question, other));
  });
});
