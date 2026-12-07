import type { Client } from "@modelcontextprotocol/client";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, uniqueOrgId } from "./helpers/pg";
import { personIn } from "./helpers/tenancy";

// add_policy_document (User Story 5; FR-016 to FR-018; contracts/mcp-tools.md), with the test
// embedder, each test in a company of its own. The refusals before any embedding, and an embedding
// failure that changes nothing, are in test/retrieval-errors.test.ts.

const opened: Client[] = [];
let owner: pg.Client;
beforeAll(async () => {
  owner = await ownerClient();
});
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  await owner.end();
});

async function personInCompany(orgId: string, role: "member" | "admin"): Promise<Client> {
  const client = await connectClient("modern", { token: (await personIn(orgId, role)).token });
  opened.push(client);
  return client;
}

const WARRANTY = "# Warranty policy\n1. Every appliance has a one-year warranty from delivery.\n2. The warranty covers repairs and parts, but not delivery.\n3. Damage from misuse isn't covered by the warranty.";
const add = (client: Client, args: Record<string, unknown>) => call(client, "add_policy_document", args);

/** The company's rows for one document, read as the owner. */
async function stored(orgId: string, documentId: string) {
  const passages = await owner.query<{ line: number; content: string }>(
    "SELECT line, content FROM public.policy_passages WHERE org_id = $1 AND document_id = $2 ORDER BY line",
    [orgId, documentId],
  );
  const documents = await owner.query<{ title: string }>(
    "SELECT title FROM public.policy_documents WHERE org_id = $1 AND document_id = $2",
    [orgId, documentId],
  );
  return { passages: passages.rows, titles: documents.rows.map((r) => r.title) };
}

describe("adding a policy document", () => {
  it("stores one passage per rule, and the company's search finds it at once", async () => {
    const orgId = uniqueOrgId("add-doc");
    const admin = await personInCompany(orgId, "admin");
    const result = await add(admin, { document_id: "warranty", title: "Warranty policy", text: WARRANTY });
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toEqual({ document: "warranty", title: "Warranty policy", passages: 3, replaced: false, previous_passages: 0 });
    expect((await stored(orgId, "warranty")).passages.map((p) => p.line)).toEqual([2, 3, 4]);

    const found = await call(admin, "search_sales_policy", { question: "How long is the warranty on an appliance?" });
    expect(found.structured?.passages).toContainEqual(expect.objectContaining({ document: "warranty", line: 2 }));
  });

  it("replaces the previous version whole, with no mix of old and new rules", async () => {
    const orgId = uniqueOrgId("replace-doc");
    const admin = await personInCompany(orgId, "admin");
    await add(admin, { document_id: "warranty", title: "Warranty policy", text: WARRANTY });
    const second = await add(admin, {
      document_id: "warranty",
      title: "Warranty policy, 2027",
      text: "1. Every appliance has a two-year warranty.\n2. Repairs are free in the first year.",
    });
    expect(second.structured).toEqual({ document: "warranty", title: "Warranty policy, 2027", passages: 2, replaced: true, previous_passages: 3 });
    const now = await stored(orgId, "warranty");
    expect(now.titles).toEqual(["Warranty policy, 2027"]);
    expect(now.passages.map((p) => p.content)).toEqual(["1. Every appliance has a two-year warranty.", "2. Repairs are free in the first year."]);
  });

  it("refuses a member, and changes nothing", async () => {
    const orgId = uniqueOrgId("member-doc");
    const member = await personInCompany(orgId, "member");
    const result = await add(member, { document_id: "warranty", title: "Warranty policy", text: WARRANTY });
    expect(result).toMatchObject({ isError: true, text: "Only company admins can add policy documents. Your role in this company is member." });
    expect(await stored(orgId, "warranty")).toEqual({ passages: [], titles: [] });
  });

  it("refuses no rules, 51 rules, a rule over 1,000 characters and over 20,000 characters", async () => {
    const orgId = uniqueOrgId("limits-doc");
    const admin = await personInCompany(orgId, "admin");
    const cases: [string, string][] = [
      ["# Title\nNo rules here at all.", "No numbered rules were found. Write each rule on its own line, starting with 1., 2., 3."],
      [Array.from({ length: 51 }, (_, i) => `${i + 1}. Rule ${i + 1}.`).join("\n"), "This document has 51 rules; the limit is 50."],
      [`1. ${"x".repeat(1001)}`, "Rule 1 has 1,004 characters; the limit is 1,000."],
    ];
    for (const [text, message] of cases) {
      const result = await add(admin, { document_id: "limits", title: "Limits", text });
      expect(result, message).toMatchObject({ isError: true, text: message });
    }
    const tooLong = await add(admin, { document_id: "limits", title: "Limits", text: `1. ${"y".repeat(20_000)}` });
    expect(tooLong.isError).toBe(true);
    expect(tooLong.text).toContain("20,000");
    expect(await stored(orgId, "limits")).toEqual({ passages: [], titles: [] });
  });

  it("refuses a malformed document ID and an unknown field", async () => {
    const admin = await personInCompany(uniqueOrgId("strict-doc"), "admin");
    for (const args of [
      { document_id: "Bad ID", title: "T", text: "1. Rule." },
      { document_id: "ok", title: "T", text: "1. Rule.", org_id: "fixture-b" },
    ]) {
      expect((await add(admin, args)).isError, JSON.stringify(args)).toBe(true);
    }
  });

  it("says in its annotations that it changes data and replaces what was there", async () => {
    const { tools } = await (await personInCompany(uniqueOrgId("annotations-doc"), "admin")).listTools();
    expect(tools.find((t) => t.name === "add_policy_document")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
  });
});
