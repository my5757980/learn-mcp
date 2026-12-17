import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MANAGE_SCOPE, READ_SCOPE, TOOL_SCOPES, WRITE_SCOPE, forManagers } from "../../src/security/scopes";
import { auditRows } from "../helpers/logs";
import { callOnce, connectClient } from "../helpers/mcp-client";
import { RESOURCE } from "../helpers/oauth-flow";
import { type RawAnswer, rawClient } from "../helpers/raw-client";
import type { TestPerson } from "../helpers/seed";
import { type Shop, callerFor, closeCallers, data, ledger, newShop } from "../helpers/shop";
import { serverSignedToken } from "../helpers/tokens";
import { VALID_ARGUMENTS } from "../helpers/tool-arguments";

// Permission per tool, checked twice: the app's, which is in the token's scopes, and the person's, which is their role
// in the database. Both must allow a call.

let shop: Shop;
beforeAll(async () => {
  shop = await newShop();
});
afterAll(closeCallers);

/** Calls a tool with a token that has exactly these scopes, and returns the whole HTTP answer. */
async function callWith(person: TestPerson, scopes: string[], tool: string): Promise<RawAnswer> {
  const { userId, orgId } = person.identity;
  const token = await serverSignedToken({ sub: userId, org_id: orgId, scope: scopes.join(" ") });
  return rawClient(token).callTool(tool, VALID_ARGUMENTS[tool] ?? {});
}

describe("the table of scopes", () => {
  it("has every tool, and asks for inventory:write exactly where a tool changes something", async () => {
    const client = await connectClient("modern", { token: shop.manager.token });
    const { tools } = await client.listTools();
    await client.close();
    expect(Object.keys(TOOL_SCOPES).sort()).toEqual(tools.map((tool) => tool.name).sort());
    for (const tool of tools) {
      expect(TOOL_SCOPES[tool.name], tool.name).toContain(READ_SCOPE);
      expect(TOOL_SCOPES[tool.name]!.includes(WRITE_SCOPE), tool.name).toBe(tool.annotations?.readOnlyHint !== true);
    }
  });

  it("asks for company:manage exactly where the tool itself refuses a member of staff", async () => {
    const staff = await callerFor(shop.staff, callOnce);
    for (const [tool, args] of Object.entries(VALID_ARGUMENTS)) {
      const answer = await staff(tool, args);
      const onlyManagers = /^Only a manager can .+\. Your role in this company is staff\. Nothing was changed\.$/.test(answer.text);
      expect(onlyManagers, `${tool}: ${answer.text}`).toBe(forManagers(tool));
      if (onlyManagers) expect(answer.structured, tool).toBeUndefined();
    }
  });
});

describe("a token with fewer scopes", () => {
  it("is refused a change with 403 and what to ask for, before the tool runs, and the audit log has it", async () => {
    const before = await ledger(shop.orgId);
    const refused = await callWith(shop.staff, [READ_SCOPE], "record_stock_movements");
    expect(refused.status).toBe(403);
    const challenge = refused.headers.get("WWW-Authenticate") ?? "";
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain(`scope="${READ_SCOPE} ${WRITE_SCOPE}"`);
    expect(challenge).toContain(`resource_metadata="${new URL("/.well-known/oauth-protected-resource/mcp", RESOURCE)}"`);
    expect(await ledger(shop.orgId)).toEqual(before);
    expect((await auditRows(shop.orgId, shop.staff.identity.userId)).at(-1)).toMatchObject({
      tool: "record_stock_movements",
      outcome: "insufficient_scope",
    });
  });

  it("still reads", async () => {
    const answer = await callWith(shop.staff, [READ_SCOPE], "show_stock");
    expect(answer.status).toBe(200);
    expect(answer.result?.isError, answer.raw).not.toBe(true);
  });

  it("can't do a manager's work for a manager who didn't allow the app to", async () => {
    const refused = await callWith(shop.manager, [READ_SCOPE, WRITE_SCOPE], "add_product");
    expect(refused.status).toBe(403);
    expect(refused.headers.get("WWW-Authenticate")).toContain(`scope="${READ_SCOPE} ${WRITE_SCOPE} ${MANAGE_SCOPE}"`);
  });

  it("gets nowhere at all without inventory:read", async () => {
    const refused = await callWith(shop.manager, [WRITE_SCOPE, MANAGE_SCOPE], "show_stock");
    expect([401, 403]).toContain(refused.status);
    expect(refused.result).toBeUndefined();
  });

  it("learns nothing from a name that isn't a tool, and the name goes nowhere", async () => {
    const refused = await callWith(shop.staff, [READ_SCOPE], 'made"up tool');
    expect(refused.status).toBe(403);
    expect(refused.headers.get("WWW-Authenticate")).not.toContain("made");
    expect((await auditRows(shop.orgId, shop.staff.identity.userId)).at(-1)?.tool).toBe("unknown_tool");
  });
});

describe("a token with every scope", () => {
  it("doesn't make a manager of a member of staff", async () => {
    const answer = await callWith(shop.staff, [READ_SCOPE, WRITE_SCOPE, MANAGE_SCOPE], "approve_purchase_order");
    expect(answer.status).toBe(200);
    expect(answer.result?.isError).toBe(true);
    expect(answer.raw).toContain("Only a manager can approve orders.");
  });

  it("works for the manager", async () => {
    const manager = await callerFor(shop.manager);
    data(await manager("add_product", VALID_ARGUMENTS.add_product));
  });
});
