// The people of a company, for the tools about members.
//
// Everything here acts in the token's company (ctx.orgId), as the token's person (ctx.userId), never in a company or
// for a person that an argument names. The tools check the manager role themselves, on the role the /mcp guard read
// from D1 on this request.
//
// The organization plugin's own endpoints need a browser session, and the tools have an OAuth token. So invitations
// and memberships are written here, through Better Auth's database adapter: the plugin's own tables, IDs and date
// format, without its HTTP layer.

import { type Auth, type AuthEnv, createAuth } from "../auth/auth";
import { INVITATION_LIFETIME_SECONDS } from "../auth/companies";
import { type Role, type TenantContext, isRole } from "../tenant";

/** The only way to work in another company: a new connection, and the company page. */
export const HOW_TO_SWITCH =
  "To work in another company, disconnect the Stockroom server and connect it again, then pick that company. " +
  "No tool can switch companies.";

/** A new invitation, as invite_member reports it. */
export interface NewInvitation {
  /** Better Auth's own opaque ID, which the link carries. The link is the only proof (SECURITY.md). */
  id: string;
  email: string;
  role: Role;
  expiresAt: Date;
  /** True when an earlier link for this email, still pending and unexpired, was canceled. */
  replacedEarlier: boolean;
}

export type InviteOutcome = { kind: "invited"; invitation: NewInvitation } | { kind: "already_member" };

/** Whether someone with this email belongs to the company already, so there is nobody to invite. */
export async function isMember(ctx: TenantContext, env: AuthEnv, email: string): Promise<boolean> {
  return (await memberByEmail(await adapterFor(env), ctx.orgId, email)) !== null;
}

/**
 * Invites `email` (trimmed and lowercased by the tool's input) to this company with `role`:
 * - an email that already belongs to a member of this company is refused
 * - every earlier pending invitation for the email in this company is canceled, so only the newest link works
 * - the new one is pending for 48 hours, with the caller as its inviter
 */
export async function invite(ctx: TenantContext, env: AuthEnv, email: string, role: Role): Promise<InviteOutcome> {
  const adapter = await adapterFor(env);
  if ((await memberByEmail(adapter, ctx.orgId, email)) !== null) return { kind: "already_member" };

  const pendingHere = [
    { field: "organizationId", value: ctx.orgId },
    { field: "email", value: email },
    { field: "status", value: "pending" },
  ];
  const now = new Date();
  const earlier = await adapter.findMany<{ expiresAt: Date }>({ model: "invitation", where: pendingHere });
  if (earlier.length > 0) {
    await adapter.updateMany({ model: "invitation", where: pendingHere, update: { status: "canceled" } });
  }

  const expiresAt = new Date(now.getTime() + INVITATION_LIFETIME_SECONDS * 1000);
  const created = await adapter.create<Record<string, unknown>, { id: string }>({
    model: "invitation",
    data: { organizationId: ctx.orgId, email, role, status: "pending", expiresAt, createdAt: now, inviterId: ctx.userId },
  });
  const replacedEarlier = earlier.some((invitation) => new Date(invitation.expiresAt) > now);
  return { kind: "invited", invitation: { id: created.id, email, role, expiresAt, replacedEarlier } };
}

/** The member that removeByEmail would remove, or why there is none, so that remove_member can ask first. */
export type Removable = { kind: "member"; member: { name: string; email: string; role: Role } } | { kind: "self" } | { kind: "not_member" };

/** Who would be removed now. Nobody can remove themselves, so a company always keeps the manager who acts. */
export async function memberToRemove(ctx: TenantContext, env: AuthEnv, email: string): Promise<Removable> {
  const member = await memberByEmail(await adapterFor(env), ctx.orgId, email);
  if (member === null) return { kind: "not_member" };
  if (member.userId === ctx.userId) return { kind: "self" };
  return { kind: "member", member: { name: member.name, email: member.email, role: member.role } };
}

/**
 * Removes the member with this email from this company, by the rules of memberToRemove. Only the membership goes: the
 * person's account and their other companies stay, and the guard refuses their next request here.
 */
export async function removeByEmail(ctx: TenantContext, env: AuthEnv, email: string): Promise<Removable> {
  const adapter = await adapterFor(env);
  const member = await memberByEmail(adapter, ctx.orgId, email);
  if (member === null) return { kind: "not_member" };
  if (member.userId === ctx.userId) return { kind: "self" };
  await adapter.delete({
    model: "member",
    where: [
      { field: "id", value: member.id },
      { field: "organizationId", value: ctx.orgId },
    ],
  });
  return { kind: "member", member: { name: member.name, email: member.email, role: member.role } };
}

type Adapter = Awaited<Auth["$context"]>["adapter"];

/** Better Auth's database adapter, for this call only, as src/index.ts builds the service per request. */
async function adapterFor(env: AuthEnv): Promise<Adapter> {
  return (await createAuth(env).$context).adapter;
}

/** One person's membership in one company. */
interface Member {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
}

/**
 * The membership in this company of the account with this email, or null. Better Auth stores emails lowercased, as
 * the tools' input is. A stored role other than staff or manager grants nothing, so it counts as no membership.
 */
async function memberByEmail(adapter: Adapter, orgId: string, email: string): Promise<Member | null> {
  const user = await adapter.findOne<{ id: string; name: string; email: string }>({
    model: "user",
    where: [{ field: "email", value: email }],
  });
  if (user === null) return null;
  const member = await adapter.findOne<{ id: string; role: string }>({
    model: "member",
    where: [
      { field: "organizationId", value: orgId },
      { field: "userId", value: user.id },
    ],
  });
  if (member === null || !isRole(member.role)) return null;
  return { id: member.id, userId: user.id, name: user.name, email: user.email, role: member.role };
}
