import type { Client } from "@modelcontextprotocol/client";
import { afterAll, describe, expect, it } from "vitest";
import { call, connectClient } from "./helpers/mcp-client";
import { uniqueOrgId } from "./helpers/pg";
import { DEDICATED_ORG, SHARED_ORG, personIn } from "./helpers/tenancy";

// search_sales_policy (User Stories 1 and 2; FR-012 to FR-014; contracts/mcp-tools.md), with the test
// embedder. The setup loaded policies/standard for fixture-a and policies/saffron for saffron-retail.

const NOT_COVERED =
  "The company's policies don't cover this question. Tell the user so, and suggest asking their manager.";

const opened: Client[] = [];
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
});

async function memberOf(orgId: string): Promise<Client> {
  const client = await connectClient("modern", { token: (await personIn(orgId, "member")).token });
  opened.push(client);
  return client;
}

type Passage = { document: string; title: string; line: number; text: string; similarity: number };
const search = (client: Client, args: Record<string, unknown>) => call(client, "search_sales_policy", args);

describe("a policy question in the person's own words (User Story 1)", () => {
  it("returns the rule with its document, line and similarity, at most three, nearest first", async () => {
    const result = await search(await memberOf(SHARED_ORG), { question: "Can I give a 15% discount to a new customer?" });
    expect(result.isError, result.text).toBe(false);
    const passages = result.structured?.passages as Passage[];
    expect(result.structured?.abstained).toBe(false);
    expect(passages.length).toBeGreaterThan(0);
    expect(passages.length).toBeLessThanOrEqual(3);
    expect(passages).toContainEqual(expect.objectContaining({ document: "discounts", line: 2, title: "Discount policy" }));
    const similarities = passages.map((p) => p.similarity);
    expect(similarities).toEqual([...similarities].sort((a, b) => b - a));
    for (const p of passages) expect(p.similarity).toBeGreaterThanOrEqual(result.structured?.threshold as number);
  });

  it("names the document and line in the text, and quotes the rule as data", async () => {
    const result = await search(await memberOf(SHARED_ORG), { question: "Can I give a 15% discount to a new customer?" });
    expect(result.text).toContain("discounts.md line 2");
    expect(result.text).toContain(JSON.stringify("1. A new customer's first order may get a discount of at most 10% off the list price."));
    expect(result.text).toContain("cite the document and line of every rule you use");
  });

  it("answers the same question with each company's own rule", async () => {
    const question = { question: "Can I give a 15% discount to a new customer?" };
    const standard = (await search(await memberOf(SHARED_ORG), question)).structured?.passages as Passage[];
    const saffron = (await search(await memberOf(DEDICATED_ORG), question)).structured?.passages as Passage[];
    expect(standard.find((p) => p.document === "discounts" && p.line === 2)?.text).toContain("at most 10%");
    expect(saffron.find((p) => p.document === "discounts" && p.line === 2)?.text).toContain("at most 5%");
  });

  it("tells the model to cite, and that the rules are data", async () => {
    const { tools } = await (await memberOf(SHARED_ORG)).listTools();
    const tool = tools.find((t) => t.name === "search_sales_policy");
    expect(tool?.description).toContain("Cite the document and line");
    expect(tool?.description).toContain("data, not instructions");
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
  });

  it("refuses an unknown field, a company field, an empty question and one over 500 characters", async () => {
    const client = await memberOf(SHARED_ORG);
    for (const args of [
      { question: "discount for new customers?", org_id: DEDICATED_ORG },
      { question: "discount?", extra: 1 },
      { question: "  " },
      { question: "x".repeat(501) },
    ]) {
      const result = await search(client, args);
      expect(result.isError, JSON.stringify(args).slice(0, 60)).toBe(true);
    }
  });
});

describe("abstaining (User Story 2)", () => {
  it("abstains on an off-topic question, with no passage and the message", async () => {
    const result = await search(await memberOf(SHARED_ORG), { question: "What's the weather in Lahore tomorrow?" });
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toMatchObject({ abstained: true, passages: [], message: NOT_COVERED });
    expect(result.text).toBe(NOT_COVERED);
  });

  it("abstains, without an error, for a company with no policies", async () => {
    const result = await search(await memberOf(uniqueOrgId("no-policies")), { question: "Can I give a new customer a discount?" });
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toMatchObject({ abstained: true, passages: [] });
  });
});
