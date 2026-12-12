// A deterministic stand-in for bge-m3 (research R4), for the tests and CI: no network, no login,
// and the same vector every time. It hashes each word, and each pair of neighbouring words, into one
// of 1,024 buckets with a sign, then scales the vector to length 1. Words that a question shares
// with a rule pull them together; it knows nothing about meaning, so its similarities are on a
// different scale from bge-m3's (src/retrieval/thresholds.ts keeps one threshold for each).

export const DIMENSIONS = 1024;

const STOP_WORDS = new Set(
  "a an the and or of to in on for is are be can i we our you your it its with do does did what how any at by as from that this if may".split(" "),
);

/** FNV-1a, 32-bit: a fixed hash, so the vectors never change between runs or machines. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A crude stem, so that "discounts" and "discount" count as one word. */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/** The words of a text, lower-cased and stemmed, without the commonest ones. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
    .map(stem);
}

export function testEmbedding(text: string): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0);
  const add = (feature: string, weight: number) => {
    const h = hash(feature);
    vector[h % DIMENSIONS] = (vector[h % DIMENSIONS] ?? 0) + ((h >>> 16) & 1 ? weight : -weight);
  };
  const list = words(text);
  list.forEach((word, i) => {
    add(`w:${word}`, 1);
    if (i > 0) add(`b:${list[i - 1]} ${word}`, 0.5);
  });
  let length = 0;
  for (const x of vector) length += x * x;
  length = Math.sqrt(length);
  // A text with no words still gets a vector of length 1, so cosine distance stays defined.
  if (length === 0) {
    vector[0] = 1;
    return vector;
  }
  return vector.map((x) => x / length);
}
