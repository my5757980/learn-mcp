// The lowest similarity a search accepts, one setting per model (research R5; spec amendment to
// FR-013). bge-m3 and the test embedder score on different scales, so one number can't serve both.
// The bge-m3 values are tuned with `npm run eval:retrieval`; NOTES.md records the runs.

import type { EmbedderName } from "./embed.ts";

/**
 * A policy rule must reach this similarity to be returned. With bge-m3 every expected rule of the
 * question set scored 0.620 to 0.847, and the off-topic questions' best rules 0.369 to 0.382: 0.55
 * stays clear of both (NOTES.md, README prompt 7).
 */
export const POLICY_THRESHOLD: Record<EmbedderName, number> = { "bge-m3": 0.55, test: 0.2 };

/**
 * A product's description must reach this similarity to be returned. With bge-m3 the products a need
 * asked for scored 0.65 to 0.70 and the weak, unrelated ones 0.46 to 0.53 (NOTES.md, README prompt 7).
 */
export const PRODUCT_THRESHOLD: Record<EmbedderName, number> = { "bge-m3": 0.6, test: 0.2 };
