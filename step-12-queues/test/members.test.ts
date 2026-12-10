import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import { afterAll, describe, expect, it } from "vitest";
import { DatabaseUnavailableError } from "../src/sales/db";
import { myCompanies } from "../src/tenancy/members";
import type { TenantContext } from "../src/tenant";
import { type ToolCall, call, connectClient } from "./helpers/mcp-client";
import { send } from "./helpers/oauth-flow";
import { uniqueOrgId } from "./helpers/pg";
import { type TestPerson, addMembership, createCompany, seedPerson } from "./helpers/seed";
import { DEDICATED_ORG, personIn } from "./helpers/tenancy";
import { serverSignedToken } from "./helpers/tokens";

// The member tools (FR-028, FR-029, FR-031 to FR-034, SC-002; contracts/mcp-tools.md; research
// R11 to R13): list_my_companies for everyone, and invite_member and remove_member for admins only,
// each acting only in the token's company. Every test makes its own companies in D1.

const HOW_TO_SWITCH =
  "To work in another company, disconnect the Stockroom server and connect it again, then pick that company. No " +
  "tool can switch companies.";
const NOT_A_MEMBER =
  "You are not a member of this company any more. Disconnect the Stockroom server and connect it again.";

interface Invitation {
  email: string;
  role: string;
  link: string;
  expires_at: string;
  replaced_earlier: boolean;
  message: string;
}

const opened: Client[] = [];

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
});

/** A new person with `role` in `orgId`, seeded in D1, with a token for that company. */
function person(orgId: string, role: "member" | "admin", name?: string): Promise<TestPerson> {
  return seedPerson({ userId: uniqueOrgId("people"), orgId, role, name });
}

/** A seeded person's email address (test/helpers/seed.ts). */
const emailOf = (someone: TestPerson) => `${someone.identity.userId}@stockroom.test`;

/** A connected MCP client for this token. */
async function connected(token: string): Promise<Client> {
  const client = await connectClient("modern", { token });
  opened.push(client);
  return client;
}

/** Calls one tool as this person, on a connection of their own. */
async function as(someone: TestPerson, tool: string, args: Record<string, unknown> = {}): Promise<ToolCall> {
  return call(await connected(someone.token), tool, args);
}

/** One raw request to /mcp, as any client sends it, to see the guard's answer. */
function rawToolsList(token: string): Promise<Response> {
  return send("/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
}

/** The company's invitations in D1, oldest first. */
async function invitationsOf(orgId: string): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, email, role, status, inviterId, expiresAt FROM invitation WHERE organizationId = ?1 ORDER BY createdAt, id`,
  )
    .bind(orgId)
    .all();
  return results;
}

/** The person's role in the company, straight from D1, or null when they aren't a member. */
async function roleIn(userId: string, orgId: string): Promise<string | null> {
  const row = await env.DB.prepare(`SELECT role FROM member WHERE userId = ?1 AND organizationId = ?2`)
    .bind(userId, orgId)
    .first<{ role: string }>();
  return row?.role ?? null;
}

describe("list_my_companies", () => {
  it("lists a person's two companies by name, with the role in each, and marks this connection's once", async () => {
    const zebra = await createCompany("Zebra Supplies");
    const apex = await createCompany("Apex Wholesale");
    const userId = uniqueOrgId("two_companies");
    await seedPerson({ userId, orgId: zebra, role: "admin" });
    await addMembership(userId, apex, "member");
    const client = await connected(await serverSignedToken({ sub: userId, org_id: zebra }));

    const result = await call(client, "list_my_companies");
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toEqual({
      companies: [
        { name: "Apex Wholesale", role: "member", current: false },
        { name: "Zebra Supplies", role: "admin", current: true },
      ],
      current: { name: "Zebra Supplies", role: "admin", tier: "shared" },
      how_to_switch: HOW_TO_SWITCH,
    });
    expect(result.text).toBe(
      `You belong to 2 companies: "Apex Wholesale" (member) and "Zebra Supplies" (admin, this connection). ${HOW_TO_SWITCH}`,
    );
    // No company or person ID, anywhere in the answer.
    const everything = result.text + JSON.stringify(result.structured);
    for (const id of [zebra, apex, userId]) expect(everything).not.toContain(id);
  });

  it("says when this connection's company is on the dedicated tier, and nothing about the others' tiers", async () => {
    const result = await as(await personIn(DEDICATED_ORG, "member"), "list_my_companies");
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toMatchObject({
      companies: [{ name: "Saffron Retail Group", role: "member", current: true }],
      current: { name: "Saffron Retail Group", role: "member", tier: "dedicated" },
    });
    expect(result.text).toBe(`You belong to 1 company: "Saffron Retail Group" (member, this connection). ${HOW_TO_SWITCH}`);
  });
});

describe("list_my_companies when the tier couldn't be read", () => {
  it("refuses with the retryable database message and the guard's reference, rather than guess a tier", async () => {
    const orgId = await createCompany("Unknown Tier Traders");
    const someone = await person(orgId, "admin");
    const ctx: TenantContext = {
      ...someone.identity,
      tier: { kind: "unknown", reference: "ref-tier-down" },
      requestId: "request-tier-down",
    };
    const failure = await myCompanies(ctx, env).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(DatabaseUnavailableError);
    expect((failure as Error).message).toContain("(ref ref-tier-down)");
  });
});

describe("invite_member", () => {
  it("gives an admin a link to the accept page that works for 48 hours, for the email trimmed and lowercased", async () => {
    const orgId = await createCompany("Invite Traders");
    const admin = await person(orgId, "admin");
    const before = Date.now();
    const result = await as(admin, "invite_member", { email: "  Sara.Khan@Example.COM ", role: "admin" });
    const after = Date.now();
    expect(result.isError, result.text).toBe(false);

    const invitation = result.structured as unknown as Invitation;
    expect(invitation).toMatchObject({ email: "sara.khan@example.com", role: "admin", replaced_earlier: false });
    const link = new URL(invitation.link);
    expect(link.origin).toBe(new URL(env.BETTER_AUTH_URL).origin);
    expect(link.pathname).toBe("/accept-invitation");
    const id = link.searchParams.get("id") ?? "";
    expect(id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    const expires = Date.parse(invitation.expires_at);
    expect(expires).toBeGreaterThanOrEqual(before + 48 * 3_600_000 - 60_000);
    expect(expires).toBeLessThanOrEqual(after + 48 * 3_600_000 + 60_000);

    // One pending row in D1, made by this admin, with the same expiry.
    const rows = await invitationsOf(orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id,
      email: "sara.khan@example.com",
      role: "admin",
      status: "pending",
      inviterId: admin.identity.userId,
    });
    expect(Date.parse(String(rows[0].expiresAt))).toBe(expires);

    // The text carries the link, and says that the admin sends it and which email must sign in.
    expect(result.text).toContain(invitation.link);
    expect(result.text).toContain("the server sends no email");
    expect(result.text).toContain("sign in or sign up with sara.khan@example.com");
    expect(invitation.message).toContain("sara.khan@example.com");
  });

  it("invites as a member when no role is given", async () => {
    const orgId = await createCompany("Default Role Traders");
    const result = await as(await person(orgId, "admin"), "invite_member", { email: "new.rep@example.com" });
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toMatchObject({ email: "new.rep@example.com", role: "member" });
  });

  it("refuses a member with the needs-an-admin message, and makes no invitation", async () => {
    const orgId = await createCompany("Member Only Traders");
    const result = await as(await person(orgId, "member"), "invite_member", { email: "someone@example.com" });
    expect(result.isError).toBe(true);
    expect(result.text).toBe("Only company admins can invite people. Your role in this company is member.");
    expect(result.structured).toBeUndefined();
    expect(await invitationsOf(orgId)).toEqual([]);
  });

  it("refuses an email that already belongs to a member of this company, in any case", async () => {
    const orgId = await createCompany("Already Traders");
    const admin = await person(orgId, "admin");
    const member = await person(orgId, "member");
    const result = await as(admin, "invite_member", { email: emailOf(member).toUpperCase() });
    expect(result.isError).toBe(true);
    expect(result.text).toBe(`${emailOf(member)} is already a member of this company.`);
    expect(await invitationsOf(orgId)).toEqual([]);
  });

  it("replaces an earlier pending invitation for the same email, and only in this company", async () => {
    const orgId = await createCompany("Replace Traders");
    const otherId = await createCompany("Other Traders");
    const admin = await person(orgId, "admin");
    const otherAdmin = await person(otherId, "admin");
    const elsewhere = await as(otherAdmin, "invite_member", { email: "ali@example.com" });
    expect(elsewhere.isError, elsewhere.text).toBe(false);

    const first = await as(admin, "invite_member", { email: "ali@example.com" });
    const second = await as(admin, "invite_member", { email: "Ali@Example.com", role: "admin" });
    expect(first.structured).toMatchObject({ replaced_earlier: false });
    expect(second.structured).toMatchObject({ replaced_earlier: true, role: "admin" });
    expect(second.text).toContain("The earlier link for this email no longer works.");

    const idOf = (result: ToolCall) => new URL((result.structured as unknown as Invitation).link).searchParams.get("id");
    const rows = await invitationsOf(orgId);
    expect(rows.map((row) => [row.id, row.status, row.role])).toEqual([
      [idOf(first), "canceled", "member"],
      [idOf(second), "pending", "admin"],
    ]);
    // The other company's invitation for the same email still works.
    expect((await invitationsOf(otherId)).map((row) => row.status)).toEqual(["pending"]);
  });
});

describe("remove_member", () => {
  it("removes a member, whose next request to this company gets 403, and leaves their other companies", async () => {
    const orgId = await createCompany("Remove Traders");
    const elsewhere = await createCompany("Their Other Company");
    const admin = await person(orgId, "admin");
    const leaver = await person(orgId, "member", "Bilal Ahmed");
    await addMembership(leaver.identity.userId, elsewhere, "admin");
    expect((await rawToolsList(leaver.token)).status).toBe(200);

    const result = await as(admin, "remove_member", { email: ` ${emailOf(leaver).toUpperCase()} ` });
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toEqual({
      removed: { name: "Bilal Ahmed", email: emailOf(leaver), role: "member" },
      message: "Their next request to this company will be refused.",
    });
    expect(result.text).toContain("Their next request to this company will be refused.");

    expect(await roleIn(leaver.identity.userId, orgId)).toBeNull();
    const refused = await rawToolsList(leaver.token);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ jsonrpc: "2.0", id: null, error: { code: -32001, message: NOT_A_MEMBER } });
    // Their account and their other company are untouched.
    expect(await roleIn(leaver.identity.userId, elsewhere)).toBe("admin");
  });

  it("refuses the admin's own email", async () => {
    const orgId = await createCompany("Self Traders");
    const admin = await person(orgId, "admin");
    const result = await as(admin, "remove_member", { email: emailOf(admin) });
    expect(result.isError).toBe(true);
    expect(result.text).toBe("You can't remove yourself. Ask another admin of this company.");
    expect(await roleIn(admin.identity.userId, orgId)).toBe("admin");
  });

  it("gives the same words for an email that isn't a member here, whether or not that person exists elsewhere", async () => {
    const orgId = await createCompany("Same Words Traders");
    const admin = await person(orgId, "admin");
    const outsider = await person(await createCompany("Outsider Company"), "admin");
    const nobody = "nobody.anywhere@example.com";

    const known = await as(admin, "remove_member", { email: emailOf(outsider) });
    const unknown = await as(admin, "remove_member", { email: nobody });
    const words = (email: string) =>
      `No member of this company has the email ${email}. Use list_company_members to see who is a member.`;
    expect(known).toMatchObject({ isError: true, text: words(emailOf(outsider)) });
    expect(unknown).toMatchObject({ isError: true, text: words(nobody) });
    expect(await roleIn(outsider.identity.userId, outsider.identity.orgId)).toBe("admin");
  });

  it("refuses a member with the needs-an-admin message, and removes no one", async () => {
    const orgId = await createCompany("Member Remove Traders");
    const member = await person(orgId, "member");
    const colleague = await person(orgId, "member");
    const result = await as(member, "remove_member", { email: emailOf(colleague) });
    expect(result.isError).toBe(true);
    expect(result.text).toBe("Only company admins can remove people. Your role in this company is member.");
    expect(result.structured).toBeUndefined();
    expect(await roleIn(colleague.identity.userId, orgId)).toBe("member");
  });

  it("refuses a malformed email in the input schema, naming the field", async () => {
    const orgId = await createCompany("Malformed Traders");
    const admin = await person(orgId, "admin");
    for (const [tool, email] of [
      ["remove_member", "not-an-email"],
      ["invite_member", "two@@example.com"],
      ["invite_member", `${"x".repeat(250)}@example.com`],
    ]) {
      const result = await as(admin, tool, { email });
      expect(result.isError, `${tool} ${email}`).toBe(true);
      expect(result.text, `${tool} ${email}`).toContain("email");
    }
    expect(await invitationsOf(orgId)).toEqual([]);
  });
});
