import type { AuthInfo } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { createAuth } from "../src/auth/auth";
import { NOT_A_MEMBER, guardMcp } from "../src/auth/mcp-guard";
import { type TenantContext, contextFrom, tenantKey } from "../src/tenant";
import { call, connectClient } from "./helpers/mcp-client";
import { RESOURCE } from "./helpers/oauth-flow";
import { uniqueOrgId } from "./helpers/pg";
import { removeMembership, setRole } from "./helpers/seed";
import { DEDICATED_ORG, SHARED_ORG, personIn } from "./helpers/tenancy";
import { TEST_CLIENT_ID } from "./helpers/tokens";

// The tenant context (FR-001 to FR-004, FR-008, SC-001, SC-002): the /mcp guard builds it once per
// request, from the verified token and the database, and hands it to the MCP handler. Here the
// handler is a stand-in that records what it receives, so the context itself can be checked.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const NEEDS_ADMIN = "Only company admins can list members. Your role in this company is member.";

interface Guarded {
  status: number;
  body: string;
  /** The context the handler received, or undefined when the guard refused the request. */
  context: TenantContext | undefined;
}

/** Sends one /mcp request through the guard, with `useEnv`, to a handler that records the context. */
async function throughGuard(token: string, useEnv: Env = env): Promise<Guarded> {
  let context: TenantContext | undefined;
  const handler = {
    async fetch(_request: Request, options?: { authInfo?: AuthInfo }): Promise<Response> {
      context = contextFrom(options?.authInfo);
      return new Response("handled");
    },
  };
  const request = new Request(RESOURCE, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const response = await guardMcp(request, useEnv, createAuth(useEnv), handler);
  return { status: response.status, body: await response.text(), context };
}

describe("the context of one request", () => {
  it("for a member of a shared company: the token's company and person, the role from D1, and the tier", async () => {
    const person = await personIn(SHARED_ORG, "member");
    const { status, context } = await throughGuard(person.token);
    expect(status).toBe(200);
    expect(context).toEqual({
      orgId: SHARED_ORG,
      userId: person.identity.userId,
      role: "member",
      tier: { kind: "shared" },
      requestId: expect.stringMatching(UUID),
      clientId: TEST_CLIENT_ID,
    });
  });

  it("for an admin of the dedicated company: tier dedicated, with its binding", async () => {
    const person = await personIn(DEDICATED_ORG, "admin");
    const { context } = await throughGuard(person.token);
    expect(context).toMatchObject({
      orgId: DEDICATED_ORG,
      role: "admin",
      tier: { kind: "dedicated", binding: "HYPERDRIVE_SAFFRON" },
    });
  });

  it("gets a new request ID on every request", async () => {
    const person = await personIn(SHARED_ORG, "member");
    const first = await throughGuard(person.token);
    const second = await throughGuard(person.token);
    expect(first.context?.requestId).toMatch(UUID);
    expect(second.context?.requestId).toMatch(UUID);
    expect(first.context?.requestId).not.toBe(second.context?.requestId);
  });
});

describe("membership and role, read again on every request", () => {
  it("refuses a removed person's next request with 403, before the handler runs", async () => {
    const person = await personIn(SHARED_ORG, "member");
    expect((await throughGuard(person.token)).status).toBe(200);
    await removeMembership(person.identity.userId, SHARED_ORG);
    const refused = await throughGuard(person.token);
    expect(refused.status).toBe(403);
    expect(refused.body).toContain(NOT_A_MEMBER);
    expect(refused.context).toBeUndefined();
  });

  it("gives a demoted admin the member role on the next request, so admin tools refuse them", async () => {
    const person = await personIn(SHARED_ORG, "admin");
    expect((await throughGuard(person.token)).context?.role).toBe("admin");
    await setRole(person.identity.userId, SHARED_ORG, "member");
    expect((await throughGuard(person.token)).context?.role).toBe("member");

    const client = await connectClient("modern", { token: person.token });
    try {
      const members = await call(client, "list_company_members");
      expect(members).toMatchObject({ isError: true, text: NEEDS_ADMIN });
      const schema = await call(client, "describe_schema");
      expect(schema.isError, schema.text).toBe(false);
    } finally {
      await client.close();
    }
  });
});

describe("when the tier can't be read", () => {
  it("marks the tier unknown with a reference, logs it with the company and the request, and caches nothing", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const orgId = uniqueOrgId("tierdown");
      const person = await personIn(orgId, "member");
      // The shared database, at a closed port. Only this request's env has it.
      const url = new URL(env.HYPERDRIVE.connectionString);
      url.port = "1";
      const broken = { ...env, HYPERDRIVE: { connectionString: url.toString() } as Hyperdrive };

      const { status, context } = await throughGuard(person.token, broken);
      expect(status).toBe(200);
      expect(context?.tier).toEqual({ kind: "unknown", reference: expect.stringMatching(UUID) });
      const reference = context?.tier.kind === "unknown" ? context.tier.reference : "";

      const lines = logged.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
      const line = lines.find((entry) => entry.ref === reference);
      expect(line).toMatchObject({ org: orgId, request: context?.requestId, event: "db_error", kind: "connect" });
      expect(Object.keys(line ?? {}).slice(0, 2)).toEqual(["org", "request"]);
      expect(await env.CACHE.get(tenantKey({ orgId }, "tier"))).toBeNull();
    } finally {
      logged.mockRestore();
    }
  }, 30_000);
});
