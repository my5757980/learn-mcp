// Companies (tenants) and who belongs to them, read and written straight in D1.
//
// Better Auth's organization plugin owns these tables. This file adds the product's own rules on top: every
// person gets a company of their own, and a role other than staff or manager grants nothing. Every query uses
// bound parameters (?1, ?2, ...), so no value is ever spliced into the SQL.
//
// This file must not import "cloudflare:workers": src/auth/auth.ts uses it, and Better Auth's CLI
// loads that file in Node to generate the schema.

import { z } from "zod";
import { readCursor, writeCursor } from "../shared/cursor";
import { type Role, isRole, isSafeId } from "../tenant";

/** One of a person's companies, with their role in it. */
export interface Membership {
  orgId: string;
  name: string;
  role: Role;
}

/** What the personal company needs to know about a new account. */
export interface Account {
  id: string;
  name: string;
}

/**
 * How long an invitation link works: 48 hours. invite_member writes invitations with this
 * expiry, and the organization plugin is configured with it too (src/auth/auth.ts).
 */
export const INVITATION_LIFETIME_SECONDS = 48 * 60 * 60;

/** The personal company's slug. Slugs are unique, so a person can never get two. */
export function personalSlug(userId: string): string {
  return `personal-${userId}`;
}

/**
 * Creates the person's own company, with them as its manager, in one D1 batch. A batch runs as one
 * transaction, so either both rows are written or neither is. A manager names it with
 * update_company_settings.
 *
 * Both inserts are conditional: the company only when no company has the person's personal slug,
 * and the membership only when the company was just written. So calling it again, even from two
 * requests at once, can't create a second company or bring back a company the person was removed
 * from.
 */
export async function createPersonalCompany(db: D1Database, account: Account): Promise<void> {
  const orgId = crypto.randomUUID();
  const now = new Date().toISOString(); // the D1 adapter stores dates as ISO text
  const owner = account.name.trim();
  const name = owner === "" ? "My company" : `${owner}'s company`;
  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO organization (id, name, slug, logo, createdAt, metadata)
           SELECT ?1, ?2, ?3, NULL, ?4, NULL
           WHERE NOT EXISTS (SELECT 1 FROM organization WHERE slug = ?3)`,
        )
        .bind(orgId, name, personalSlug(account.id), now),
      db
        .prepare(
          `INSERT INTO member (id, organizationId, userId, role, createdAt)
           SELECT ?1, ?2, ?3, 'manager', ?4
           WHERE EXISTS (SELECT 1 FROM organization WHERE id = ?2)`,
        )
        .bind(crypto.randomUUID(), orgId, account.id, now),
    ]);
  } catch (error) {
    // Two requests at the same moment: the unique slug lets one win and rolls the other back.
    if (await hasPersonalCompany(db, account.id)) return;
    throw error;
  }
}

/**
 * Repairs a missing personal company, as when the sign-up hook failed. It writes
 * only when no company has the person's personal slug, so on a normal sign-in it is one read.
 */
export async function ensurePersonalCompany(db: D1Database, account: Account): Promise<void> {
  if (await hasPersonalCompany(db, account.id)) return;
  await createPersonalCompany(db, account);
}

async function hasPersonalCompany(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 AS found FROM organization WHERE slug = ?1 LIMIT 1`)
    .bind(personalSlug(userId))
    .first();
  return row !== null;
}

/** The person's companies, oldest membership first. Rows with an unknown role are left out. */
export async function listMemberships(db: D1Database, userId: string): Promise<Membership[]> {
  const { results } = await db
    .prepare(
      `SELECT m.organizationId AS orgId, o.name AS name, m.role AS role
       FROM member m JOIN organization o ON o.id = m.organizationId
       WHERE m.userId = ?1
       ORDER BY m.createdAt, m.id`,
    )
    .bind(userId)
    .all<{ orgId: string; name: string; role: string }>();
  return results.filter((row): row is Membership => isRole(row.role));
}

/**
 * The person's role in one company, read on every /mcp request, or null when they
 * don't belong to it. Any role other than staff or manager is null too: it fails closed.
 */
export async function lookupRole(db: D1Database, userId: string, orgId: string): Promise<Role | null> {
  const row = await db
    .prepare(`SELECT role FROM member WHERE userId = ?1 AND organizationId = ?2 LIMIT 1`)
    .bind(userId, orgId)
    .first<{ role: string }>();
  return row !== null && isRole(row.role) ? row.role : null;
}

/** One person in a company's member list. */
export interface MemberEntry {
  name: string;
  email: string;
  role: Role;
  /** When they joined the company, as ISO 8601 text. */
  joinedAt: string;
}

/** One page of a company's member list. `nextCursor` is there only when more members follow. */
export interface MemberPage {
  members: MemberEntry[];
  nextCursor?: string;
}

/** The most members one page holds. */
export const MEMBERS_PER_PAGE = 50;

/** A join date as stored by this server: ISO 8601 in UTC, with or without milliseconds. */
const STORED_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/** Where a page ended: the last member's join date, as stored, and their membership ID. */
const MemberPosition = z.tuple([z.string().regex(STORED_DATE), z.string().refine(isSafeId)]);

/**
 * One page of a company's members, oldest first by (join date, membership ID), with each person's
 * name and email. Only staff and managers are listed: any other stored role grants nothing.
 * `cursor` is the previous page's nextCursor.
 */
export async function listMembers(db: D1Database, orgId: string, cursor?: string): Promise<MemberPage> {
  const after = cursor === undefined ? null : readCursor(cursor, MemberPosition);
  const columns = `SELECT m.id AS id, u.name AS name, u.email AS email, m.role AS role, m.createdAt AS joinedAt
    FROM member m JOIN "user" u ON u.id = m.userId
    WHERE m.organizationId = ?1 AND m.role IN ('staff', 'manager')`;
  // One row more than a page, to learn whether another page follows.
  const statement =
    after === null
      ? db.prepare(`${columns} ORDER BY m.createdAt, m.id LIMIT ?2`).bind(orgId, MEMBERS_PER_PAGE + 1)
      : db
          .prepare(
            `${columns} AND (m.createdAt > ?2 OR (m.createdAt = ?2 AND m.id > ?3))
             ORDER BY m.createdAt, m.id LIMIT ?4`,
          )
          .bind(orgId, ...after, MEMBERS_PER_PAGE + 1);
  const { results } = await statement.all<{ id: string; name: string; email: string; role: string; joinedAt: string }>();

  const rows = results.slice(0, MEMBERS_PER_PAGE);
  const members = rows
    .filter((row) => isRole(row.role))
    .map((row) => ({ name: row.name, email: row.email, role: row.role as Role, joinedAt: isoDate(row.joinedAt) }));
  const last = rows.at(-1);
  return results.length > MEMBERS_PER_PAGE && last !== undefined
    ? { members, nextCursor: writeCursor([last.joinedAt, last.id]) }
    : { members };
}

/** The company's name, or null when it no longer exists. */
export async function companyName(db: D1Database, orgId: string): Promise<string | null> {
  const row = await db.prepare(`SELECT name FROM organization WHERE id = ?1 LIMIT 1`).bind(orgId).first<{ name: string }>();
  return row?.name ?? null;
}

/** Names the company. Only its own managers get here (update_company_settings). */
export async function renameCompany(db: D1Database, orgId: string, name: string): Promise<void> {
  await db.prepare(`UPDATE organization SET name = ?2 WHERE id = ?1`).bind(orgId, name).run();
}

/** How a history shows someone who isn't in the company any more. */
export const FORMER_MEMBER = "a former member";

/**
 * The names behind the person IDs on a company's rows, for this company's members only. The business data holds IDs
 * alone, so an ID that isn't a member here gives no name, whoever it belongs to. The list goes in as one JSON
 * parameter, because D1 takes at most 100 parameters.
 */
export async function memberNames(db: D1Database, orgId: string, userIds: Iterable<string>): Promise<(userId: string) => string> {
  const ids = [...new Set(userIds)];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const { results } = await db
      .prepare(
        `SELECT u.id AS id, u.name AS name
         FROM member m JOIN "user" u ON u.id = m.userId
         WHERE m.organizationId = ?1 AND u.id IN (SELECT value FROM json_each(?2))`,
      )
      .bind(orgId, JSON.stringify(ids))
      .all<{ id: string; name: string }>();
    for (const row of results) names.set(row.id, row.name);
  }
  return (userId) => names.get(userId) ?? FORMER_MEMBER;
}

/** The stored date in the one ISO form the tool returns, or as stored if it isn't a date. */
function isoDate(stored: string): string {
  const time = Date.parse(stored);
  return Number.isNaN(time) ? stored : new Date(time).toISOString();
}

/**
 * The company a new connection is for: the person's only company, or the one they chose (the
 * session's active company) if they still belong to it. Null when neither applies.
 */
export function companyForConnection(memberships: Membership[], chosenOrgId: string | undefined): Membership | null {
  if (memberships.length === 1) return memberships[0]!;
  return memberships.find((membership) => membership.orgId === chosenOrgId) ?? null;
}
