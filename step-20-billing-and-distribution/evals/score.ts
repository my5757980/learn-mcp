// Scoring the retrieval question set (research R13): found-in-the-top-three for the questions the
// policies answer, and correct abstentions for the ones they don't. One module, so the measured run
// (`npm run eval:retrieval`) and the CI test (test/retrieval-eval.test.ts) count the same way.
// No Worker-only import: the Node script uses it too.

export type Company = "standard" | "saffron";

export interface Question {
  id: string;
  company: Company;
  question: string;
  expect: { document: string; line: number } | "abstain";
}

/** What a search answered for one question. */
export interface Answer {
  abstained: boolean;
  passages: { document: string; line: number; similarity?: number }[];
}

export interface Row {
  id: string;
  company: Company;
  /** "found at 1", "missed", "abstained correctly", "abstained wrongly" or "answered an off-topic question". */
  outcome: string;
  ok: boolean;
}

export interface Score {
  answerable: number;
  foundInTopThree: number;
  offTopic: number;
  correctAbstentions: number;
  rows: Row[];
}

export function score(questions: Question[], answers: Map<string, Answer>): Score {
  const rows: Row[] = [];
  let answerable = 0;
  let foundInTopThree = 0;
  let offTopic = 0;
  let correctAbstentions = 0;
  for (const q of questions) {
    const answer = answers.get(q.id);
    if (answer === undefined) throw new Error(`No answer for ${q.id}.`);
    if (q.expect === "abstain") {
      offTopic++;
      const ok = answer.abstained;
      if (ok) correctAbstentions++;
      rows.push({ id: q.id, company: q.company, outcome: ok ? "abstained correctly" : "answered an off-topic question", ok });
      continue;
    }
    answerable++;
    const expected = q.expect;
    const rank = answer.passages.slice(0, 3).findIndex((p) => p.document === expected.document && p.line === expected.line);
    const ok = !answer.abstained && rank >= 0;
    if (ok) foundInTopThree++;
    rows.push({ id: q.id, company: q.company, outcome: ok ? `found at ${rank + 1}` : answer.abstained ? "abstained wrongly" : "missed", ok });
  }
  return { answerable, foundInTopThree, offTopic, correctAbstentions, rows };
}

/** The question set, checked for shape. */
export function readQuestions(json: unknown): Question[] {
  const questions = (json as { questions?: unknown }).questions;
  if (!Array.isArray(questions)) throw new Error("evals/retrieval.json has no questions list.");
  for (const q of questions as Question[]) {
    const okExpect = q.expect === "abstain" || (typeof q.expect?.document === "string" && Number.isInteger(q.expect?.line));
    if (typeof q.id !== "string" || (q.company !== "standard" && q.company !== "saffron") || typeof q.question !== "string" || !okExpect) {
      throw new Error(`evals/retrieval.json has a malformed question: ${JSON.stringify(q).slice(0, 120)}`);
    }
  }
  return questions as Question[];
}
