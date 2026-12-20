import { env } from "cloudflare:workers";
import { afterAll, describe, expect, it } from "vitest";
import { NOT_A_MEMBER } from "../src/auth/mcp-guard";
import { rawClient } from "./helpers/raw-client";
import { addMembership, createCompany, removeMembership, seedMembers, setRole } from "./helpers/seed";
import { type Caller, callerFor, closeCallers, data, newShop, personIn, refusal } from "./helpers/shop";
import { serverSignedToken } from "./helpers/tokens";

// The people of a company: who is in it, inviting somebody, removing somebody, and what a change of role does to the
// next call. All three tools are for managers, and act in the token's company only.

interface Member {
  name: string;
  email: string;
  role: string;
  joined_at: string;
}
interface MemberList {
  members: Member[];
  next_cursor?: string;
}
interface Invitation {
  email: string;
  role: string;
  link: string;
  sent: boolean;
  expires_at: string;
  replaced_earlier: boolean;
}

afterAll(closeCallers);

const emailOf = (person: { identity: { userId: string } }) => `${person.identity.userId}@stockroom.test`;

/** A fixed moment to have joined, `minutes` after the first, so that a list has a known order. */
const joined = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 9, minutes)).toISOString();

/** Calls tools as this person in this company, on a connection of their own. */
async function as(userId: string, orgId: string): Promise<Caller> {
  return callerFor({ token: await serverSignedToken({ sub: userId, org_id: orgId }) });
}

/** The company's invitations, the oldest first, straight from the sign-in database. */
async function invitationsOf(orgId: string) {
  const { results } = await env.DB.prepare(
    "SELECT id, email, role, status, inviterId, expiresAt FROM invitation WHERE organizationId = ?1 ORDER BY createdAt, id",
  )
    .bind(orgId)
    .all<{ id: string; email: string; role: string; status: string; inviterId: string; expiresAt: string }>();
  return results;
}

/** Somebody's role in a company, straight from the sign-in database, or null when they aren't in it. */
async function roleIn(userId: string, orgId: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT role FROM member WHERE userId = ?1 AND organizationId = ?2").bind(userId, orgId).first<{ role: string }>();
  return row?.role ?? null;
}

describe("list_company_members", () => {
  it("shows the company's own people, the oldest first, and nobody else's", async () => {
    const orgId = await createCompany("Lahore Traders");
    // Not in order, so only the dates can give the order.
    const [chand, ayesha, bilal] = await seedMembers(orgId, [
      { name: "Chand", role: "staff", joinedAt: joined(2) },
      { name: "Ayesha", role: "manager", joinedAt: joined(0) },
      { name: "Bilal", role: "staff", joinedAt: joined(1) },
      // A stored role that this server doesn't know grants nothing, so it isn't shown either.
      { name: "Stray Owner", role: "owner", joinedAt: joined(3) },
    ]);
    await seedMembers(await createCompany("Faisalabad Textiles"), [{ name: "Outsider", role: "manager", joinedAt: joined(0) }]);

    const answer = await (await as(ayesha!, orgId))("list_company_members");
    expect(data<MemberList>(answer)).toEqual({
      members: [
        { name: "Ayesha", email: `${ayesha}@stockroom.test`, role: "manager", joined_at: joined(0) },
        { name: "Bilal", email: `${bilal}@stockroom.test`, role: "staff", joined_at: joined(1) },
        { name: "Chand", email: `${chand}@stockroom.test`, role: "staff", joined_at: joined(2) },
      ],
    });
    expect(answer.text.split("\n").slice(0, 2)).toEqual([
      '3 people in "Lahore Traders".',
      `1. "Ayesha" · "${ayesha}@stockroom.test" · manager · joined 2026-12-01`,
    ]);
  });

  it("gives 55 people as a page of 50 and one of 5, in the order they joined", async () => {
    const orgId = await createCompany("Karachi Wholesale");
    const people = Array.from({ length: 55 }, (_, i) => ({ name: `Person ${i + 1}`, role: i === 0 ? "manager" : "staff", joinedAt: joined(i) }));
    const [manager] = await seedMembers(orgId, people);
    const list = await as(manager!, orgId);
    const first = data<MemberList>(await list("list_company_members"));
    const second = data<MemberList>(await list("list_company_members", { cursor: first.next_cursor }));
    expect([first.members.length, second.members.length]).toEqual([50, 5]);
    expect(second).not.toHaveProperty("next_cursor");
    expect([...first.members, ...second.members].map((member) => member.name)).toEqual(people.map((person) => person.name));
  });

  it("refuses a page marker that it didn't write", async () => {
    const shop = await newShop({ filled: false });
    const manager = await callerFor(shop.manager);
    for (const cursor of ["not-a-marker", btoa('["yesterday","abc"]'), btoa('["2026-12-01T09:00:00.000Z","a b"]')]) {
      expect(refusal(await manager("list_company_members", { cursor }))).toBe(
        "That page marker isn't valid. Call again without a cursor to start from the first page.",
      );
    }
  });

  it("isn't for staff", async () => {
    const shop = await newShop({ filled: false });
    expect(refusal(await (await callerFor(shop.staff))("list_company_members"))).toBe(
      "Only a manager can see the company's people. Your role in this company is staff. Nothing was changed.",
    );
  });
});

describe("invite_member", () => {
  it("gives a manager a link that works for 48 hours, for the email as everybody writes it", async () => {
    const shop = await newShop({ filled: false, name: "Al-Noor General Store" });
    const before = Date.now();
    const answer = await (await callerFor(shop.manager))("invite_member", { email: "  Sara.Khan@Example.COM ", role: "manager" });
    const invitation = data<Invitation>(answer);
    expect(invitation).toMatchObject({ email: "sara.khan@example.com", role: "manager", sent: false, replaced_earlier: false });

    const link = new URL(invitation.link);
    expect([link.origin, link.pathname]).toEqual([new URL(env.BETTER_AUTH_URL).origin, "/accept-invitation"]);
    const lifetime = Date.parse(invitation.expires_at) - before;
    expect(Math.abs(lifetime - 48 * 3_600_000)).toBeLessThan(60_000);

    // One invitation is waiting, made by this manager, with the ID that the link carries.
    const rows = await invitationsOf(shop.orgId);
    expect(rows).toMatchObject([
      { id: link.searchParams.get("id"), email: "sara.khan@example.com", role: "manager", status: "pending", inviterId: shop.manager.identity.userId },
    ]);
    // The manager must not think that an email went out, and the link has a line of its own.
    expect(answer.text).toMatch(/^The invitation for sara\.khan@example\.com to "Al-Noor General Store" as a manager is ready, but nothing has been sent to them: the server sends no email\.\n/);
    expect(answer.text).toContain(`The manager has to send them this link, for example on WhatsApp:\n${invitation.link}\nIt works until `);
    expect(answer.text).toContain("They must sign in or sign up with sara.khan@example.com to accept.");
  });

  it("invites somebody as staff unless the person says otherwise", async () => {
    const shop = await newShop({ filled: false });
    expect(data<Invitation>(await (await callerFor(shop.manager))("invite_member", { email: "new@example.com" })).role).toBe("staff");
  });

  it("replaces the earlier link for the same email, in this company only", async () => {
    const [shop, other] = [await newShop({ filled: false }), await newShop({ filled: false })];
    data(await (await callerFor(other.manager))("invite_member", { email: "ali@example.com" }));
    const manager = await callerFor(shop.manager);
    data(await manager("invite_member", { email: "ali@example.com" }));
    const second = await manager("invite_member", { email: "Ali@Example.com", role: "manager" });
    expect(data<Invitation>(second).replaced_earlier).toBe(true);
    expect(second.text).toContain("The earlier link for this email no longer works.");
    expect((await invitationsOf(shop.orgId)).map((row) => [row.status, row.role])).toEqual([["canceled", "staff"], ["pending", "manager"]]);
    expect((await invitationsOf(other.orgId)).map((row) => row.status)).toEqual(["pending"]);
  });

  it("refuses an email that belongs to somebody here already, a malformed one, and a member of staff who asks", async () => {
    const shop = await newShop({ filled: false });
    const manager = await callerFor(shop.manager);
    expect(refusal(await manager("invite_member", { email: emailOf(shop.staff).toUpperCase() }))).toBe(
      `${emailOf(shop.staff)} already belongs to this company.`,
    );
    for (const email of ["two@@example.com", `${"x".repeat(250)}@example.com`]) {
      expect(refusal(await manager("invite_member", { email }))).toContain("email must");
    }
    expect(refusal(await (await callerFor(shop.staff))("invite_member", { email: "friend@example.com" }))).toContain("Only a manager can invite people.");
    expect(await invitationsOf(shop.orgId)).toEqual([]);
  });
});

describe("remove_member", () => {
  it("removes somebody from this company at once, and leaves their other companies alone", async () => {
    const shop = await newShop({ filled: false });
    const elsewhere = await createCompany("Their Other Company");
    await addMembership(shop.staff.identity.userId, elsewhere, "manager");
    expect((await rawClient(shop.staff.token).request("tools/list")).status).toBe(200);

    const answer = await (await callerFor(shop.manager))("remove_member", { email: ` ${emailOf(shop.staff).toUpperCase()} ` });
    expect(data(answer)).toEqual({ removed: { name: "Salman Staff", email: emailOf(shop.staff), role: "staff" } });
    expect(answer.text).toBe(`Removed "Salman Staff" (${emailOf(shop.staff)}, staff). Their next request to this company is refused.`);

    const refused = await rawClient(shop.staff.token).request("tools/list");
    expect([refused.status, refused.error]).toEqual([403, { code: -32001, message: NOT_A_MEMBER }]);
    expect(await roleIn(shop.staff.identity.userId, shop.orgId)).toBeNull();
    expect(await roleIn(shop.staff.identity.userId, elsewhere)).toBe("manager");
  });

  it("doesn't let a manager remove themselves, so a company always keeps one", async () => {
    const shop = await newShop({ filled: false });
    expect(refusal(await (await callerFor(shop.manager))("remove_member", { email: emailOf(shop.manager) }))).toBe(
      "You can't remove yourself. Ask another manager of this company.",
    );
    expect(await roleIn(shop.manager.identity.userId, shop.orgId)).toBe("manager");
  });

  it("says the same about an email of another company as about one that nobody has", async () => {
    const [shop, other] = [await newShop({ filled: false }), await newShop({ filled: false })];
    const manager = await callerFor(shop.manager);
    for (const email of [emailOf(other.staff), "nobody.anywhere@example.com"]) {
      expect(refusal(await manager("remove_member", { email }))).toBe(
        `Nobody in this company has the email ${email}. list_company_members shows who is here.`,
      );
    }
    expect(await roleIn(other.staff.identity.userId, other.orgId)).toBe("staff");
  });

  it("isn't for staff", async () => {
    const shop = await newShop({ filled: false });
    const colleague = await personIn(shop.orgId);
    expect(refusal(await (await callerFor(shop.staff))("remove_member", { email: emailOf(colleague) }))).toContain("Only a manager can remove people.");
    expect(await roleIn(colleague.identity.userId, shop.orgId)).toBe("staff");
  });
});

describe("a change of role", () => {
  it("counts from the next call, on the same connection", async () => {
    const shop = await newShop({ filled: false });
    const { userId } = shop.staff.identity;
    const person = await callerFor(shop.staff);
    refusal(await person("list_company_members"));
    await setRole(userId, shop.orgId, "manager");
    expect(data<MemberList>(await person("list_company_members")).members).toHaveLength(2);
    await setRole(userId, shop.orgId, "staff");
    expect(refusal(await person("list_company_members"))).toContain("Your role in this company is staff.");
  });

  it("to nothing, or to a role this server doesn't know, closes every door", async () => {
    const shop = await newShop({ filled: false });
    const { userId } = shop.staff.identity;
    await setRole(userId, shop.orgId, "owner");
    const client = rawClient(shop.staff.token);
    expect((await client.callTool("show_stock")).status).toBe(403);
    await removeMembership(userId, shop.orgId);
    for (const answer of [await client.request("tools/list"), await client.callTool("show_stock"), await client.request("resources/list")]) {
      expect([answer.status, answer.error?.message]).toEqual([403, NOT_A_MEMBER]);
    }
  });
});
