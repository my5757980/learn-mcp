import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ADMIN_SCOPE, SALES_SCOPE, TOOL_SCOPES, WRITE_SCOPE } from "../../src/security/scopes";
import { call, connectClient } from "../helpers/mcp-client";
import { tasksClient } from "../helpers/tasks-client";
import { newSharedCompany, personIn } from "../helpers/tenancy";
import { serverSignedToken } from "../helpers/tokens";
import type { TestPerson } from "../helpers/seed";
import { auditRows, countRows } from "./db";

// Step 16, permission per tool (specs/step-16-security-hardening/spec.md US2, FR-001, FR-002): the scope
// gate in front of the MCP handler, and the role check that still runs inside each tool.

const METADATA_URL = "http://localhost:8787/.well-known/oauth-protected-resource/mcp";

/** A token for this person with exactly these scopes. */
function tokenWith(person: TestPerson, scope: string): Promise<string> {
  return serverSignedToken({ sub: person.identity.userId, org_id: person.identity.orgId, scope });
}

/** Sends one raw tools/call with this token and returns the HTTP answer, headers and all. */
async function rawCall(token: string, name: string, args: Record<string, unknown>): Promise<Response> {
  const client = await tasksClient({ token });
  return exports.default.fetch(client.build("tools/call", { name, arguments: args }));
}

describe("the scope table", () => {
  it("names every tool, and every tool that isn't read-only needs sales:write", async () => {
    const client = await connectClient("modern");
    const { tools } = await client.listTools();
    expect(Object.keys(TOOL_SCOPES).sort()).toEqual(tools.map((tool) => tool.name).sort());
    for (const tool of tools) {
      const needs = TOOL_SCOPES[tool.name]!;
      expect(needs, tool.name).toContain(SALES_SCOPE);
      if (tool.annotations?.readOnlyHint === true) expect(needs, tool.name).not.toContain(WRITE_SCOPE);
      else expect(needs, tool.name).toContain(WRITE_SCOPE);
    }
  });
});

describe("the scope gate", () => {
  it("refuses a write with 403 insufficient_scope for a token with only sales, changes nothing, and logs it", async () => {
    const company = await newSharedCompany();
    const rep = await personIn(company.orgId, "member");
    const before = await countRows(company.orgId, "orders");

    const response = await rawCall(await tokenWith(rep, SALES_SCOPE), "create_order", {
      customer_id: 1,
      lines: [{ product_code: "P-1", quantity: 1 }],
    });
    expect(response.status).toBe(403);
    const challenge = response.headers.get("WWW-Authenticate") ?? "";
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain(`scope="${SALES_SCOPE} ${WRITE_SCOPE}"`);
    expect(challenge).toContain(`resource_metadata="${METADATA_URL}"`);
    expect(await response.json()).toMatchObject({ error: "insufficient_scope" });

    expect(await countRows(company.orgId, "orders")).toBe(before);
    expect(await auditRows(company.orgId, rep.identity.userId)).toEqual([
      expect.objectContaining({ tool: "create_order", outcome: "insufficient_scope" }),
    ]);
  });

  it("lets the same token read", async () => {
    const company = await newSharedCompany();
    const rep = await personIn(company.orgId, "member");
    const client = await connectClient("modern", { token: await tokenWith(rep, SALES_SCOPE) });
    const listed = await call(client, "list_orders", {});
    expect(listed.isError, listed.text).toBe(false);
  });

  it("asks for company:admin for an admin tool, even from an admin with sales:write", async () => {
    const company = await newSharedCompany();
    const admin = await personIn(company.orgId, "admin");
    const response = await rawCall(await tokenWith(admin, `${SALES_SCOPE} ${WRITE_SCOPE}`), "remove_member", {
      email: "someone@stockroom.test",
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("WWW-Authenticate") ?? "").toContain(`scope="${SALES_SCOPE} ${WRITE_SCOPE} ${ADMIN_SCOPE}"`);
  });

  it("still checks the role in the database: a member with every scope can't remove anyone", async () => {
    const company = await newSharedCompany();
    const member = await personIn(company.orgId, "member");
    const client = await connectClient("modern", { token: member.token });
    const refused = await call(client, "remove_member", { email: "someone@stockroom.test" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe("Only company admins can remove people. Your role in this company is member.");
  });

  it("names a tool it doesn't know as unknown_tool, never with the caller's text", async () => {
    const company = await newSharedCompany();
    const rep = await personIn(company.orgId, "member");
    const response = await rawCall(await tokenWith(rep, SALES_SCOPE), 'made"up tool', {});
    expect(response.status).toBe(403);
    expect(response.headers.get("WWW-Authenticate") ?? "").not.toContain("made");
  });
});
