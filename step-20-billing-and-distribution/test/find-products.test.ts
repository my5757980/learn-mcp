import type { Client } from "@modelcontextprotocol/client";
import { afterAll, describe, expect, it } from "vitest";
import { call, connectClient } from "./helpers/mcp-client";
import { DEDICATED_ORG, SHARED_ORG, personIn } from "./helpers/tenancy";

// find_products (User Story 4; FR-015; contracts/mcp-tools.md), with the test embedder. The setup gave
// fixture-a's products (tea, rice, soap) and saffron-retail's (chilli powder, turmeric) one sentence
// each (test/fixtures/policies.ts).

const NO_MATCH = "No product's description is close enough to that need.";

const opened: Client[] = [];
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
});

async function memberOf(orgId: string): Promise<Client> {
  const client = await connectClient("modern", { token: (await personIn(orgId, "member")).token });
  opened.push(client);
  return client;
}

type Match = { code: string; name: string; description: string; similarity: number };
const find = (client: Client, args: Record<string, unknown>) => call(client, "find_products", args);

describe("finding products by meaning", () => {
  it("returns the closest product first, with code, name, description and similarity", async () => {
    const result = await find(await memberOf(SHARED_ORG), { need: "a strong tea for breakfast chai" });
    expect(result.isError, result.text).toBe(false);
    const matches = result.structured?.matches as Match[];
    expect(matches[0]).toMatchObject({ code: "P-3", name: "Black Tea" });
    expect(matches.length).toBeLessThanOrEqual(5);
    for (const m of matches) expect(m.similarity).toBeGreaterThanOrEqual(result.structured?.threshold as number);
    expect(result.text).toContain("P-3");
  });

  it("returns no product, and says so, when nothing is close enough", async () => {
    const result = await find(await memberOf(SHARED_ORG), { need: "a charger cable for my phone" });
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toMatchObject({ matches: [], message: NO_MATCH });
  });

  it("finds only the caller's own company's products", async () => {
    const need = { need: "something spicy that makes curries hot" };
    const asShared = (await find(await memberOf(SHARED_ORG), need)).structured?.matches as Match[];
    const asSaffron = (await find(await memberOf(DEDICATED_ORG), need)).structured?.matches as Match[];
    // Saffron sells chilli powder (P-2); fixture-a's P-2 is basmati rice, and it has nothing spicy.
    expect(asShared.map((m) => m.name)).not.toContain("Red Chilli Powder");
    expect(asSaffron[0]).toMatchObject({ code: "P-2", name: "Red Chilli Powder" });
  });

  // Search by meaning misses product codes: with bge-m3 it found 0 of 3 code questions, and search by
  // words 3 of 3 (research R9, NOTES.md). So a code in the need is matched exactly, first.
  it("finds a product by its code, which search by meaning misses", async () => {
    const result = await find(await memberOf(SHARED_ORG), { need: "Is P-3 still available?" });
    expect(result.isError, result.text).toBe(false);
    const matches = result.structured?.matches as Match[];
    expect(matches[0]).toMatchObject({ code: "P-3", name: "Black Tea", similarity: 1 });
    expect(result.structured?.message).toContain("P-3 matched by its code");
  });

  it("never finds another company's product by its code", async () => {
    // P-9 (turmeric) is Saffron's and fixture-b's; fixture-a has no P-9.
    const result = await find(await memberOf(SHARED_ORG), { need: "What is P-9?" });
    expect(result.isError, result.text).toBe(false);
    expect(JSON.stringify(result.structured)).not.toContain("Turmeric");
  });

  it("refuses an unknown field, an empty need and one over 300 characters", async () => {
    const client = await memberOf(SHARED_ORG);
    for (const args of [{ need: "tea", org_id: DEDICATED_ORG }, { need: "" }, { need: "x".repeat(301) }]) {
      expect((await find(client, args)).isError, JSON.stringify(args).slice(0, 60)).toBe(true);
    }
  });
});
