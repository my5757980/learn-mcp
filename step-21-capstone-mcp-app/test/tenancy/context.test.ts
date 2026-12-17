import type { AuthInfo } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { COMPANY_ID_PATTERN } from "../../db/tenant.ts";
import { createAuth } from "../../src/auth/auth";
import { NOT_A_MEMBER, guardMcp } from "../../src/auth/mcp-guard";
import { ID_PATTERN, type TenantContext, contextFrom, envelopeFor, isRole, isSafeId, tenantKey } from "../../src/tenant";
import { RESOURCE } from "../helpers/oauth-flow";
import { uniqueId } from "../helpers/pg";
import { removeMembership, setRole } from "../helpers/seed";
import { personIn } from "../helpers/shop";
import { TEST_CLIENT_ID } from "../helpers/tokens";

// Who is calling, and for which company. The /mcp guard works it out once per request, from the verified token and the
// sign-in database, and everything after it uses only that.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const ctx: TenantContext = {
  orgId: "shop-a",
  userId: "user_A1",
  role: "staff",
  requestId: "3f6c2a1e-7b9d-4c5e-8f10-2a3b4c5d6e7f",
  clientId: "client-1",
};

/** Sends one request through the guard, to a stand-in for the MCP server that keeps the context it was given. */
async function throughGuard(token: string): Promise<{ status: number; body: string; context: TenantContext | undefined }> {
  let context: TenantContext | undefined;
  const server = {
    async fetch(_request: Request, options?: { authInfo?: AuthInfo }): Promise<Response> {
      context = contextFrom(options?.authInfo);
      return new Response("handled");
    },
  };
  const request = new Request(RESOURCE, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const response = await guardMcp(request, env, createAuth(env), server);
  return { status: response.status, body: await response.text(), context };
}

describe("the context of a request", () => {
  it("has the company and the person from the token, and the role from the database", async () => {
    const orgId = uniqueId("context");
    const person = await personIn(orgId);
    const { status, context } = await throughGuard(person.token);
    expect(status).toBe(200);
    expect(context).toEqual({
      orgId,
      userId: person.identity.userId,
      role: "staff",
      requestId: expect.stringMatching(UUID),
      clientId: TEST_CLIENT_ID,
    });
    // A new ID for every request, so one call can be found in the logs.
    expect((await throughGuard(person.token)).context?.requestId).not.toBe(context?.requestId);
  });

  it("follows a change of role, and a removal, from the next request", async () => {
    const orgId = uniqueId("context");
    const person = await personIn(orgId, "manager");
    expect((await throughGuard(person.token)).context?.role).toBe("manager");
    await setRole(person.identity.userId, orgId, "staff");
    expect((await throughGuard(person.token)).context?.role).toBe("staff");
    await removeMembership(person.identity.userId, orgId);
    const refused = await throughGuard(person.token);
    expect([refused.status, refused.context]).toEqual([403, undefined]);
    expect(refused.body).toContain(NOT_A_MEMBER);
  });
});

describe("contextFrom", () => {
  it("gives back the context's own fields, and nothing that was added to them", () => {
    expect(contextFrom({ extra: { context: { ...ctx, sneaky: "shop-b" } } })).toStrictEqual(ctx);
  });

  it("throws without a whole context, so no tool can run for nobody", () => {
    for (const authInfo of [undefined, {}, { extra: {} }, { extra: { context: "shop-a" } }]) expect(() => contextFrom(authInfo)).toThrow();
    for (const wrong of [
      { role: "owner" },
      { userId: "a:b" },
      { orgId: "" },
      { clientId: 42 },
      { requestId: "a b" },
    ]) {
      expect(() => contextFrom({ extra: { context: { ...ctx, ...wrong } } }), JSON.stringify(wrong)).toThrow();
    }
  });
});

describe("IDs and roles", () => {
  it("are safe, or refused", () => {
    for (const good of ["a", "a".repeat(64), "nb4dFq8GxYz1KpL0aBcDeFgHiJkLmNoP", "3f6c2a1e-7b9d-4c5e-8f10-2a3b4c5d6e7f"]) expect(isSafeId(good), good).toBe(true);
    for (const bad of ["", "a".repeat(65), "org:2", "a b", "a/b", "ü", "x'; DROP TABLE products; --", 7, null]) expect(isSafeId(bad), String(bad)).toBe(false);
    expect(["staff", "manager"].every(isRole)).toBe(true);
    for (const bad of ["owner", "Manager", "", null, undefined, 1]) expect(isRole(bad), String(bad)).toBe(false);
  });

  it("follow the same pattern in the server and in the database's own helper", () => {
    expect(COMPANY_ID_PATTERN.source).toBe(ID_PATTERN.source);
  });
});

describe("names that start with the company", () => {
  it("are built from safe parts only, so two companies can never share one", () => {
    expect(tenantKey(ctx, "user", "user_A1", "calls")).toBe("org:shop-a:user:user_A1:calls");
    expect(tenantKey({ orgId: "shop-b" }, "user", "user_A1", "calls")).not.toBe(tenantKey(ctx, "user", "user_A1", "calls"));
    expect(() => tenantKey(ctx)).toThrow();
    for (const part of ["", "a:b", "a/b", "a b", "x".repeat(65)]) {
      expect(() => tenantKey(ctx, part), part).toThrow();
      expect(() => tenantKey({ orgId: part }, "calls"), part).toThrow();
    }
  });

  it("travel with background work, without the role, which is read again when the work is done", () => {
    expect(envelopeFor(ctx)).toStrictEqual({ orgId: "shop-a", userId: "user_A1", requestId: ctx.requestId });
  });
});
