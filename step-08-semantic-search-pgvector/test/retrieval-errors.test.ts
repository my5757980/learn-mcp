import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EmbeddingError, embed } from "../src/retrieval/embed";
import type { TenantContext } from "../src/tenant";
import { runAddPolicyDocument } from "../src/tools/add-policy-document";
import { runFindProducts } from "../src/tools/find-products";
import { runSearchSalesPolicy } from "../src/tools/search-sales-policy";
import { ownerClient, uniqueOrgId } from "./helpers/pg";

// What the three tools do when embedding fails, and that add_policy_document refuses before it
// embeds anything (FR-017; contracts/mcp-tools.md). Each tool's work is a function that takes the
// embedder, so a test can hand it one that fails or counts its calls; the tools pass the real one.

let owner: pg.Client;
beforeAll(async () => {
  owner = await ownerClient();
});
afterAll(async () => {
  await owner.end();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const contextFor = (orgId: string, role: "admin" | "member"): TenantContext => ({
  orgId,
  userId: "person-retrieval-errors",
  role,
  tier: { kind: "shared" },
  requestId: crypto.randomUUID(),
  clientId: "test-client",
});

const failing = async (): Promise<number[][]> => {
  throw new EmbeddingError("3040: Capacity temporarily exceeded");
};
const realEmbed = (texts: string[]) => embed(env, texts);

/** An embedder that records each call and answers with the test embedder. */
function counting() {
  const calls: string[][] = [];
  return { calls, embed: (texts: string[]) => (calls.push(texts), realEmbed(texts)) };
}

const textOf = (result: { content: { type: string; text?: string }[] }) => result.content[0]?.text ?? "";
const REF = "\\(ref [0-9a-f-]{36}\\)";

/** The one log line, as JSON, with its keys in order. */
function onlyLogLine(spy: ReturnType<typeof vi.spyOn>): Record<string, unknown> {
  expect(spy).toHaveBeenCalledTimes(1);
  return JSON.parse(String(spy.mock.calls[0]?.[0]));
}

describe("an embedding failure", () => {
  it("gives search_sales_policy a retryable message, logged with the company first", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runSearchSalesPolicy("Can I give a discount?", contextFor("fixture-a", "member"), failing);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(new RegExp(`^The policy search isn't available right now\\. Try again in a minute\\. ${REF}$`));
    const line = onlyLogLine(logged);
    expect(Object.keys(line)[0]).toBe("org");
    expect(line).toMatchObject({ org: "fixture-a", event: "embedding_error", tool: "search_sales_policy" });
  });

  it("gives find_products the same kind of message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runFindProducts("something for tea time", contextFor("fixture-a", "member"), failing);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(new RegExp(`^The product search isn't available right now\\. Try again in a minute\\. ${REF}$`));
  });

  it("leaves add_policy_document's previous version unchanged", async () => {
    const orgId = uniqueOrgId("embed-fails");
    const admin = contextFor(orgId, "admin");
    const first = await runAddPolicyDocument({ document_id: "returns", title: "Returns", text: "1. Returns within 7 days." }, admin, realEmbed);
    expect(first.isError, textOf(first)).toBeFalsy();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const second = await runAddPolicyDocument(
      { document_id: "returns", title: "Returns, new", text: "1. Returns within 30 days.\n2. With a receipt." },
      admin,
      failing,
    );
    expect(second.isError).toBe(true);
    expect(textOf(second)).toMatch(new RegExp(`^The document couldn't be embedded, so nothing was changed\\. Try again in a minute\\. ${REF}$`));
    const { rows } = await owner.query("SELECT line, content FROM public.policy_passages WHERE org_id = $1 ORDER BY line", [orgId]);
    expect(rows).toEqual([{ line: 1, content: "1. Returns within 7 days." }]);
  });
});

describe("add_policy_document's refusals come before any embedding", () => {
  it("refuses a member without embedding anything", async () => {
    const embedder = counting();
    const result = await runAddPolicyDocument(
      { document_id: "returns", title: "Returns", text: "1. Returns within 7 days." },
      contextFor(uniqueOrgId("member-refused"), "member"),
      embedder.embed,
    );
    expect(result.isError).toBe(true);
    expect(embedder.calls).toHaveLength(0);
  });

  it("refuses a document over a limit without embedding anything", async () => {
    const embedder = counting();
    const text = Array.from({ length: 51 }, (_, i) => `${i + 1}. Rule ${i + 1}.`).join("\n");
    const result = await runAddPolicyDocument({ document_id: "big", title: "Big", text }, contextFor(uniqueOrgId("too-big"), "admin"), embedder.embed);
    expect(result.isError).toBe(true);
    expect(embedder.calls).toHaveLength(0);
  });
});
