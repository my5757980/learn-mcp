import type { Client } from "@modelcontextprotocol/client";
import { afterAll, describe, expect, it } from "vitest";
import baseline from "../evals/baseline.json";
import questionSet from "../evals/retrieval.json";
import { type Answer, type Company, readQuestions, score } from "../evals/score";
import { call, connectClient } from "./helpers/mcp-client";
import { DEDICATED_ORG, SHARED_ORG, personIn } from "./helpers/tenancy";

// The retrieval question set, run with the test embedder in every test run and in CI (User Story 3;
// FR-019 to FR-021; research R13). Each question goes through search_sales_policy as a member of its
// company: "standard" is fixture-a, "saffron" is saffron-retail, whose policies the setup loaded.
// The run fails if found-in-the-top-three or correct abstentions drop below evals/baseline.json.

const opened: Client[] = [];
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
});

const ORG: Record<Company, string> = { standard: SHARED_ORG, saffron: DEDICATED_ORG };

describe("the retrieval question set, with the test embedder", () => {
  it("scores at or above the baseline", async () => {
    const questions = readQuestions(questionSet);
    const clients = {} as Record<Company, Client>;
    for (const company of ["standard", "saffron"] as const) {
      clients[company] = await connectClient("modern", { token: (await personIn(ORG[company], "member")).token });
      opened.push(clients[company]);
    }
    const answers = new Map<string, Answer>();
    for (const q of questions) {
      const result = await call(clients[q.company], "search_sales_policy", { question: q.question });
      expect(result.isError, `${q.id}: ${result.text}`).toBe(false);
      answers.set(q.id, result.structured as unknown as Answer);
    }
    const result = score(questions, answers);
    console.log(
      `retrieval with the test embedder: found in the top three ${result.foundInTopThree} of ${result.answerable}, ` +
        `correct abstentions ${result.correctAbstentions} of ${result.offTopic}; ` +
        result.rows.map((r) => `${r.id} ${r.outcome}`).join(", "),
    );
    expect(result.foundInTopThree).toBeGreaterThanOrEqual(baseline.test.foundInTopThree);
    expect(result.correctAbstentions).toBeGreaterThanOrEqual(baseline.test.correctAbstentions);
  });
});
