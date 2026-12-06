// Who is calling.
//
// The /mcp guard (src/auth/mcp-guard.ts) checks the access token, reads the person's current role
// in D1, and hands the result to the MCP server as `authInfo.extra.identity`. Tools receive that
// identity and never take a company or user ID as input, so a tool argument can't reach another
// company's data (AGENTS.md "Multi-tenancy").
//
// From step 05 the company ID is also the `org_id` of every sales row in Neon. It reaches a query
// only as a bound value ($1, src/sales/db.ts), never as SQL text, and the database's own CHECK on
// org_id uses the same pattern as ID_PATTERN below (data-model.md). From step 06 it is also the
// company each transaction is set to (setCompany in db/tenant.ts), on a connection that comes
// through Hyperdrive as the connector role, and the row-level security policies check it against
// every row.

/** The two roles a person can have in a company. Any other stored value grants nothing. */
export type Role = "member" | "admin";

/** The caller of one /mcp request: verified from the token and the membership row. */
export interface Identity {
  /** The person, from the token's `sub`. */
  userId: string;
  /** The company chosen at connect, from the token's `org_id`. */
  orgId: string;
  /** The person's role in that company, read from D1 on this request. */
  role: Role;
  /** The connected app, from the token's `azp`. Used only to say which app made a call. */
  clientId: string;
}

/** The only characters a company or user ID may have. db/seed.ts checks company IDs with it too. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** True when `value` is a safe company or user ID. */
export function isSafeId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

/** True for the two roles this step knows. A stray "owner" row is not a role here. */
export function isRole(value: unknown): value is Role {
  return value === "member" || value === "admin";
}

/**
 * Reads the identity that the /mcp guard attached to this request.
 *
 * It throws when there is none, or when it is malformed. The guard always attaches one, so this
 * only fails if the code is wired wrongly, and then nothing runs without a known caller.
 */
export function identityFrom(authInfo: { extra?: Record<string, unknown> } | undefined): Identity {
  const candidate = authInfo?.extra?.identity;
  if (typeof candidate !== "object" || candidate === null) {
    throw new Error("This request has no signed-in identity.");
  }
  const { userId, orgId, role, clientId } = candidate as Record<string, unknown>;
  if (!isSafeId(userId) || !isSafeId(orgId) || !isRole(role) || typeof clientId !== "string") {
    throw new Error("This request's identity is malformed.");
  }
  return { userId, orgId, role, clientId };
}
