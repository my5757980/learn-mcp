// The business oracle's cases (specs/step-21-capstone-mcp-app/spec.md US12, FR-040): which tools answer each question of
// verification/oracle.md, and as whom. They come from the client's acceptance tests in CLIENT.md: one for each test that
// has a right answer, and one that must not match.
//
// No right answer is in this file. The learner works those out from verification/rows/ (npm run oracle:rows) and writes
// them in oracle.md.
import type { OracleCase } from "./oracle-match.ts";

/** None yet: the client's tests come first (tasks.md T030 and T039). */
export const CASES: OracleCase[] = [];
