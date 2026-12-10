import { describe, expect, it } from "vitest";
import questionSet from "../evals/retrieval.json";
import { type Answer, type Question, readQuestions, score } from "../evals/score";

// The question set's shape and its scoring (FR-019, FR-020; research R13).

const answer = (abstained: boolean, ...hits: [string, number][]): Answer => ({
  abstained,
  passages: hits.map(([document, line]) => ({ document, line })),
});

describe("the question set", () => {
  it("has twelve questions, six per company: five answerable and one off-topic", () => {
    const questions = readQuestions(questionSet);
    expect(questions).toHaveLength(12);
    for (const company of ["standard", "saffron"] as const) {
      const own = questions.filter((q) => q.company === company);
      expect(own).toHaveLength(6);
      expect(own.filter((q) => q.expect === "abstain")).toHaveLength(1);
    }
    expect(new Set(questions.map((q) => q.id)).size).toBe(12);
  });
});

describe("scoring", () => {
  const questions: Question[] = [
    { id: "a", company: "standard", question: "?", expect: { document: "discounts", line: 2 } },
    { id: "b", company: "standard", question: "?", expect: { document: "returns", line: 3 } },
    { id: "c", company: "standard", question: "?", expect: "abstain" },
    { id: "d", company: "saffron", question: "?", expect: "abstain" },
  ];

  it("counts a hit in the top three, and a correct abstention", () => {
    const result = score(
      questions,
      new Map([
        ["a", answer(false, ["returns", 2], ["discounts", 2])],
        ["b", answer(false, ["returns", 3])],
        ["c", answer(true)],
        ["d", answer(true)],
      ]),
    );
    expect(result).toMatchObject({ answerable: 2, foundInTopThree: 2, offTopic: 2, correctAbstentions: 2 });
    expect(result.rows.map((r) => r.outcome)).toEqual(["found at 2", "found at 1", "abstained correctly", "abstained correctly"]);
  });

  it("counts a miss beyond the third, a wrong abstention and an answered off-topic question", () => {
    const result = score(
      questions,
      new Map([
        ["a", answer(false, ["x", 1], ["y", 1], ["z", 1], ["discounts", 2])],
        ["b", answer(true)],
        ["c", answer(false, ["returns", 3])],
        ["d", answer(true)],
      ]),
    );
    expect(result).toMatchObject({ foundInTopThree: 0, correctAbstentions: 1 });
    expect(result.rows.map((r) => r.outcome)).toEqual(["missed", "abstained wrongly", "answered an off-topic question", "abstained correctly"]);
  });
});
