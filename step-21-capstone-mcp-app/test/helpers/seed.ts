import { env } from "cloudflare:workers";
import type { Role } from "../../src/tenant";
import { TEST_CLIENT_ID, serverSignedToken } from "./tokens";

// People, companies and memberships seeded straight into D1 with SQL, for tests that need a role
// the sign-up flow doesn't give, or many quick connections (specs/step-04-auth/research.md, R18).
// The column names are the generated schema's (migrations/0001_better_auth.sql).

export interface SeedOptions {
  userId: string;
  orgId: string;
  role?: Role | string;
  name?: string;
  orgName?: string;
}

/**
 * Who a seeded person is: the parts of the tenant context that come from the token and D1. The guard
 * adds the tier and a request ID on each request.
 */
export interface SeededIdentity {
  userId: string;
  orgId: string;
  role: Role;
  clientId: string;
}

/** A seeded person with a token for one company. */
export interface TestPerson {
  identity: SeededIdentity;
  token: string;
}

/**
 * Creates the person, the company and the membership if they don't exist yet, sets the role, and
 * signs a token for that company. Running it twice is harmless.
 */
export async function seedPerson(options: SeedOptions): Promise<TestPerson> {
  const now = new Date().toISOString();
  const role = options.role ?? "member";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO "user" (id, name, email, emailVerified, image, createdAt, updatedAt)
       VALUES (?1, ?2, ?3, 0, NULL, ?4, ?4)`,
    ).bind(options.userId, options.name ?? `Person ${options.userId}`, `${options.userId}@stockroom.test`, now),
    env.DB.prepare(
      `INSERT OR IGNORE INTO organization (id, name, slug, logo, createdAt, metadata)
       VALUES (?1, ?2, ?3, NULL, ?4, NULL)`,
    ).bind(options.orgId, options.orgName ?? `Company ${options.orgId}`, `seeded-${options.orgId}`, now),
    env.DB.prepare(
      `INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (userId, organizationId) DO UPDATE SET role = excluded.role`,
    ).bind(crypto.randomUUID(), options.orgId, options.userId, role, now),
  ]);
  const token = await serverSignedToken({ sub: options.userId, org_id: options.orgId });
  return {
    identity: { userId: options.userId, orgId: options.orgId, role: role as Role, clientId: TEST_CLIENT_ID },
    token,
  };
}

/** Creates a company with SQL and returns its ID. Nobody belongs to it yet. */
export async function createCompany(name: string): Promise<string> {
  const orgId = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO organization (id, name, slug, logo, createdAt, metadata) VALUES (?1, ?2, ?3, NULL, ?4, NULL)`,
  )
    .bind(orgId, name, `seeded-${orgId}`, new Date().toISOString())
    .run();
  return orgId;
}

/**
 * Adds an existing person to an existing company with SQL, or changes their role there.
 * `joinedAt` sets the membership's date, so a test can fix the order of a member list.
 */
export async function addMembership(
  userId: string,
  orgId: string,
  role: Role | string,
  joinedAt = new Date().toISOString(),
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT (userId, organizationId) DO UPDATE SET role = excluded.role`,
  )
    .bind(crypto.randomUUID(), orgId, userId, role, joinedAt)
    .run();
}

/** Changes a person's role in a company with SQL, as an admin would. */
export async function setRole(userId: string, orgId: string, role: Role | string): Promise<void> {
  await env.DB.prepare(`UPDATE member SET role = ?3 WHERE userId = ?1 AND organizationId = ?2`)
    .bind(userId, orgId, role)
    .run();
}

/** A new person for seedMembers. */
export interface NewMember {
  name: string;
  role: Role | string;
  /** When they joined, as ISO text. Tests set it so the order of a member list is known. */
  joinedAt: string;
}

/**
 * Creates new people and adds them to a company, in one D1 batch, and returns their user IDs in
 * the same order. Each email address is `<userId>@stockroom.test`.
 */
export async function seedMembers(orgId: string, members: NewMember[]): Promise<string[]> {
  const now = new Date().toISOString();
  const userIds = members.map(() => `u_${crypto.randomUUID().replaceAll("-", "")}`);
  await env.DB.batch(
    members.flatMap((member, i) => [
      env.DB.prepare(
        `INSERT INTO "user" (id, name, email, emailVerified, image, createdAt, updatedAt)
         VALUES (?1, ?2, ?3, 0, NULL, ?4, ?4)`,
      ).bind(userIds[i], member.name, `${userIds[i]}@stockroom.test`, now),
      env.DB.prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, ?4, ?5)`,
      ).bind(crypto.randomUUID(), orgId, userIds[i], member.role, member.joinedAt),
    ]),
  );
  return userIds;
}

/** Removes a person from a company with SQL. */
export async function removeMembership(userId: string, orgId: string): Promise<void> {
  await env.DB.prepare(`DELETE FROM member WHERE userId = ?1 AND organizationId = ?2`).bind(userId, orgId).run();
}

/** The person step 03's adapted tests act as: an admin of their own test company. */
export const DEFAULT_IDENTITY: SeededIdentity = {
  userId: "test_user",
  orgId: "test_org",
  role: "admin",
  clientId: TEST_CLIENT_ID,
};

/** Seeds the default person (once is enough, but again is harmless) and returns a fresh token. */
export async function defaultToken(): Promise<string> {
  const person = await seedPerson({ userId: DEFAULT_IDENTITY.userId, orgId: DEFAULT_IDENTITY.orgId, role: "admin" });
  return person.token;
}
