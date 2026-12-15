// Embeddings for passages, product descriptions and questions (research R3 and R4): bge-m3 through
// the Worker's AI binding, or the deterministic test embedder when the binding EMBEDDINGS is "test".
// The question and the passages must come from the same model, or their similarities mean nothing.
// Every vector is checked: one per text, each with exactly 1,024 finite numbers, or EmbeddingError.
//
// This file imports nothing Worker-only, so the Node scripts check their vectors with it too.

import { DIMENSIONS, testEmbedding } from "./test-embedder.ts";

export const EMBEDDING_MODEL = "@cf/baai/bge-m3";
export type EmbedderName = "bge-m3" | "test";

/** The bindings embed() reads. */
export interface EmbedEnv {
  AI?: Ai;
  EMBEDDINGS?: string;
}

/** Embedding failed, or gave a vector that can't be used. The message names what went wrong. */
export class EmbeddingError extends Error {
  override name = "EmbeddingError";
}

/** Embeds texts, for code that takes its embedder as an argument: the tools' work functions. */
export type EmbedTexts = (texts: string[]) => Promise<number[][]>;

/** How many texts go to Workers AI in one call. */
export const BATCH_SIZE = 16;

export function embedderName(env: EmbedEnv): EmbedderName {
  return env.EMBEDDINGS === "test" ? "test" : "bge-m3";
}

export async function embed(env: EmbedEnv, texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  if (embedderName(env) === "test") return texts.map(testEmbedding);
  if (env.AI === undefined) throw new EmbeddingError("The AI binding is missing, so nothing can be embedded.");
  const vectors: number[][] = [];
  for (let start = 0; start < texts.length; start += BATCH_SIZE) {
    const batch = texts.slice(start, start + BATCH_SIZE);
    let output: unknown;
    try {
      output = await env.AI.run(EMBEDDING_MODEL, { text: batch });
    } catch (error) {
      throw new EmbeddingError(`Workers AI couldn't embed the text: ${error instanceof Error ? error.message : String(error)}`);
    }
    vectors.push(...checkVectors((output as { data?: unknown } | null)?.data, batch.length));
  }
  return vectors;
}

/** One vector per text, each with exactly 1,024 finite numbers, or EmbeddingError. */
export function checkVectors(data: unknown, expected: number): number[][] {
  if (!Array.isArray(data) || data.length !== expected) {
    const got = Array.isArray(data) ? data.length : 0;
    throw new EmbeddingError(`Expected ${expected} vectors from ${EMBEDDING_MODEL}, and got ${got}.`);
  }
  for (const vector of data) {
    if (!Array.isArray(vector) || vector.length !== DIMENSIONS) {
      const length = Array.isArray(vector) ? vector.length : 0;
      throw new EmbeddingError(`A vector has ${length} numbers instead of ${DIMENSIONS}.`);
    }
    if (!vector.every((x) => typeof x === "number" && Number.isFinite(x))) {
      throw new EmbeddingError("A vector has a number that isn't finite.");
    }
    // A vector of zeros has no direction: its cosine distances are NaN, which Postgres ranks above
    // any threshold (found in the end-of-step review, T053).
    if (vector.every((x) => x === 0)) throw new EmbeddingError("A vector is all zeros.");
  }
  return data as number[][];
}

/** A vector as pgvector's text form, for a query parameter cast to vector. */
export function vectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}
