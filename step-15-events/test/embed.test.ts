import { describe, expect, it } from "vitest";
import { EmbeddingError, embed } from "../src/retrieval/embed";

// embed(): bge-m3 through the AI binding, or the test embedder, and a loud failure unless every
// vector has 1,024 numbers (research R3 and R4).

const vector = (length = 1024, value = 0.01) => Array.from({ length }, () => value);

/** A stand-in for the AI binding that answers with `answer` and records each call's texts. */
function fakeAi(answer: (texts: string[]) => unknown) {
  const calls: string[][] = [];
  const ai = {
    run: async (_model: string, input: { text: string[] }) => {
      calls.push(input.text);
      return answer(input.text);
    },
  } as unknown as Ai;
  return { ai, calls };
}

describe("embed()", () => {
  it("uses the test embedder when EMBEDDINGS is test, with one 1,024 vector per text", async () => {
    const vectors = await embed({ EMBEDDINGS: "test" }, ["first text", "second text"]);
    expect(vectors).toHaveLength(2);
    for (const v of vectors) expect(v).toHaveLength(1024);
  });

  it("sends more than 16 texts to bge-m3 in batches of 16", async () => {
    const { ai, calls } = fakeAi((texts) => ({ shape: [texts.length, 1024], data: texts.map(() => vector()) }));
    const vectors = await embed({ AI: ai }, Array.from({ length: 20 }, (_, i) => `text ${i}`));
    expect(vectors).toHaveLength(20);
    expect(calls.map((texts) => texts.length)).toEqual([16, 4]);
  });

  it("fails loudly on a vector of the wrong length", async () => {
    const { ai } = fakeAi((texts) => ({ data: texts.map(() => vector(1023)) }));
    await expect(embed({ AI: ai }, ["one"])).rejects.toThrow(EmbeddingError);
  });

  it("fails on the wrong number of vectors, or a number that isn't finite", async () => {
    const tooFew = fakeAi(() => ({ data: [vector()] }));
    await expect(embed({ AI: tooFew.ai }, ["one", "two"])).rejects.toThrow(EmbeddingError);
    const notFinite = fakeAi(() => ({ data: [[Number.NaN, ...vector(1023)]] }));
    await expect(embed({ AI: notFinite.ai }, ["one"])).rejects.toThrow(EmbeddingError);
  });

  // Found in the end-of-step review (T053): a vector of zeros has no direction, so its cosine
  // distances are NaN, which Postgres ranks above any threshold.
  it("fails on a vector of zeros", async () => {
    const zeros = fakeAi(() => ({ data: [vector(1024, 0)] }));
    await expect(embed({ AI: zeros.ai }, ["one"])).rejects.toThrow(EmbeddingError);
  });

  it("turns an error from Workers AI into an EmbeddingError", async () => {
    const { ai } = fakeAi(() => {
      throw new Error("3040: Capacity temporarily exceeded");
    });
    await expect(embed({ AI: ai }, ["one"])).rejects.toThrow(EmbeddingError);
  });

  it("embeds nothing for no texts, without calling Workers AI", async () => {
    const { ai, calls } = fakeAi(() => ({ data: [] }));
    expect(await embed({ AI: ai }, [])).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});
