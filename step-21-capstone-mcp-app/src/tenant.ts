// Who is calling, and for which company: the tenant context.
//
// The /mcp guard (src/auth/mcp-guard.ts) builds one context per request: the company and the person from the
// verified token, the role read from D1 on this request, a new request ID, and the connected app. It hands the
// context to the MCP server as `authInfo.extra.context`. Tools receive it and never take a company or user ID
// as input, so a tool argument can't reach another company's data (AGENTS.md, "Multi-tenancy").
//
// The company ID is also the org_id of every business row in Neon. It reaches a query only as a bound value
// ($1, src/tenancy/db.ts), never as SQL text, and the database's own CHECK on org_id uses the same pattern as
// ID_PATTERN below.

/** The two roles a person can have in a company. Any other stored value grants nothing. */
export const ROLES = ["staff", "manager"] as const;
export type Role = (typeof ROLES)[number];

/** The caller of one /mcp request. Built once, by the /mcp guard. */
export interface TenantContext {
  /** The company chosen at connect, from the token's `org_id`. */
  orgId: string;
  /** The person, from the token's `sub`. */
  userId: string;
  /** The person's role in that company, read from D1 on this request. */
  role: Role;
  /** A new random ID for this request. It goes in every log line and envelope. */
  requestId: string;
  /** The connected app, from the token's `azp`. Used only to say which app made a call. */
  clientId: string;
}

/** The only characters a company or user ID may have. The database's checks use the same pattern. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** True when `value` is a safe company or user ID. */
export function isSafeId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

/** True for the two roles. A stray "owner" row in the sign-in database is not a role here. */
export function isRole(value: unknown): value is Role {
  return value === "staff" || value === "manager";
}

/**
 * Reads the context that the /mcp guard attached to this request, and returns a copy holding only the
 * context's own fields.
 *
 * It throws when there is none, or when it is malformed. The guard always attaches one, so this only fails if
 * the code is wired wrongly, and then nothing runs without a known caller and company.
 */
export function contextFrom(authInfo: { extra?: Record<string, unknown> } | undefined): TenantContext {
  const candidate = authInfo?.extra?.context;
  if (typeof candidate !== "object" || candidate === null) {
    throw new Error("This request has no tenant context.");
  }
  const { orgId, userId, role, requestId, clientId } = candidate as Record<string, unknown>;
  if (!isSafeId(orgId) || !isSafeId(userId) || !isRole(role) || !isSafeId(requestId) || typeof clientId !== "string") {
    throw new Error("This request's tenant context is malformed.");
  }
  return { orgId, userId, role, requestId, clientId };
}

/**
 * A key that starts with the company: `org:<orgId>:<part>[:<part>…]`, such as
 * `org:fixture-a:user:person-1:calls`.
 *
 * Every key the server writes comes from here, so one company's entry can never be taken for another's. No part
 * may hold a colon, so two different companies or part lists can never give the same key.
 */
export function tenantKey(scope: { orgId: string }, ...parts: string[]): string {
  checkPart(scope.orgId, "The company ID");
  if (parts.length === 0) throw new Error("A tenant key needs at least one part after the company.");
  for (const part of parts) checkPart(part, "Each part of a tenant key");
  return ["org", scope.orgId, ...parts].join(":");
}

/** Throws unless `value` is a safe ID. The message names what was wrong, never the value. */
function checkPart(value: string, what: string): void {
  if (!ID_PATTERN.test(value)) throw new Error(`${what} must match ${ID_PATTERN.source}.`);
}

/**
 * What every piece of background work carries: the company, the person and the request that started it. The
 * queue's consumer reads the person's role again before it touches data, so the envelope holds no role.
 */
export interface TenantEnvelope {
  orgId: string;
  userId: string;
  requestId: string;
}

/** The envelope for work started by this request: exactly the company, the person and the request. */
export function envelopeFor(ctx: Pick<TenantContext, "orgId" | "userId" | "requestId">): TenantEnvelope {
  return { orgId: ctx.orgId, userId: ctx.userId, requestId: ctx.requestId };
}
