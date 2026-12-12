// Authority at run time for a report (User Story 4; research R11; AGENTS.md "Authority at run time").
//
// A report is published days after the request that started it, so the publish step never trusts a
// role from back then. Under the run's lock, right before it writes, it reads both people's current
// roles from D1 and passes them here: the first right that is gone is the reason the report is
// refused, and none gone means it may be published.

import type { Role } from "../tenant";

/** Why a report was refused, in the order they are checked. */
export const APPROVER_NOT_MEMBER = "the approver is no longer a member";
export const APPROVER_NOT_ADMIN = "the approver is no longer an admin";
export const STARTER_NOT_MEMBER = "the person who started it is no longer a member";

/** Reads a person's current role in the run's company from D1: null when they are no longer a member. */
export type RoleReader = (userId: string) => Promise<Role | null>;

/** The first right that is gone, or null when the approver is still an admin and the starter still a member. */
export function refusalReason(approver: Role | null, starter: Role | null): string | null {
  if (approver === null) return APPROVER_NOT_MEMBER;
  if (approver !== "admin") return APPROVER_NOT_ADMIN;
  if (starter === null) return STARTER_NOT_MEMBER;
  return null;
}
