// Who is calling, for which company, and where that company's data lives: the tenant context.
//
// The /mcp guard (src/auth/mcp-guard.ts) builds one context per request: the company and the person
// from the verified token, the role read from D1 on this request, the company's tier (src/tenancy/
// tier.ts), a new request ID, and the connected app. It hands the context to the MCP server as
// `authInfo.extra.context`. Tools receive it and never take a company or user ID as input, so a tool
// argument can't reach another company's data (AGENTS.md "Multi-tenancy").
//
// The company ID is also the org_id of every business row in Neon. It reaches a query only as a bound
// value ($1, src/sales/db.ts), never as SQL text, and the database's own CHECK on org_id uses the same
// pattern as ID_PATTERN below. It is the company each transaction is set to (setCompany in
// db/tenant.ts), and the router (src/tenancy/router.ts) picks the company's database from the tier.
//
// The helpers at the end put the company first in every name the server makes: cache keys, Durable
// Object names (from step 11) and the envelope that later steps put on background work.

/** The two roles a person can have in a company. Any other stored value grants nothing. */
export type Role = "member" | "admin";

/**
 * Where the company's business rows live (TENANCY.md):
 * - shared: in the shared database's tables, kept apart by row-level security
 * - dedicated: in a database of its own, reached through the Hyperdrive binding named here
 * - unknown: the tier couldn't be read on this request (the shared database didn't answer). The
 *   router then refuses every database call with the retryable message, with this reference, and
 *   never guesses a database. Tools that only read D1 still work, except list_my_companies, which
 *   reports the tier and so gives the same message.
 */
export type Tier =
  | { kind: "shared" }
  | { kind: "dedicated"; binding: string }
  | { kind: "unknown"; reference: string };

/** The caller of one /mcp request, and their company's tier. Built once, by the /mcp guard. */
export interface TenantContext {
  /** The company chosen at connect, from the token's `org_id`. */
  orgId: string;
  /** The person, from the token's `sub`. */
  userId: string;
  /** The person's role in that company, read from D1 on this request. */
  role: Role;
  /** Where the company's rows live, from the tenants table (cached for 5 minutes). */
  tier: Tier;
  /** A new random ID for this request. It goes in every log line and envelope. */
  requestId: string;
  /** The connected app, from the token's `azp`. Used only to say which app made a call. */
  clientId: string;
}

/** The only characters a company or user ID may have. db/seed.ts checks company IDs with it too. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** The only names a dedicated company's Hyperdrive binding may have (migration 0011 checks it too). */
export const BINDING_PATTERN = /^HYPERDRIVE_[A-Z0-9_]{1,40}$/;

/** True when `value` is a safe company or user ID. */
export function isSafeId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

/** True for the two roles this step knows. A stray "owner" row is not a role here. */
export function isRole(value: unknown): value is Role {
  return value === "member" || value === "admin";
}

/** The tier, checked field by field, or null when it is malformed. */
function tierFrom(value: unknown): Tier | null {
  if (typeof value !== "object" || value === null) return null;
  const { kind, binding, reference } = value as Record<string, unknown>;
  if (kind === "shared") return { kind };
  if (kind === "dedicated" && typeof binding === "string" && BINDING_PATTERN.test(binding)) return { kind, binding };
  if (kind === "unknown" && isSafeId(reference)) return { kind, reference };
  return null;
}

/**
 * Reads the context that the /mcp guard attached to this request, and returns a copy holding only
 * the context's own fields.
 *
 * It throws when there is none, or when it is malformed. The guard always attaches one, so this only
 * fails if the code is wired wrongly, and then nothing runs without a known caller and company.
 */
export function contextFrom(authInfo: { extra?: Record<string, unknown> } | undefined): TenantContext {
  const candidate = authInfo?.extra?.context;
  if (typeof candidate !== "object" || candidate === null) {
    throw new Error("This request has no tenant context.");
  }
  const { orgId, userId, role, tier, requestId, clientId } = candidate as Record<string, unknown>;
  const checkedTier = tierFrom(tier);
  if (
    !isSafeId(orgId) ||
    !isSafeId(userId) ||
    !isRole(role) ||
    checkedTier === null ||
    !isSafeId(requestId) ||
    typeof clientId !== "string"
  ) {
    throw new Error("This request's tenant context is malformed.");
  }
  return { orgId, userId, role, tier: checkedTier, requestId, clientId };
}

/** Throws unless `value` is a safe ID. The message names what was wrong, never the value. */
function checkPart(value: string, what: string): void {
  if (!ID_PATTERN.test(value)) throw new Error(`${what} must match ${ID_PATTERN.source}.`);
}

/**
 * A cache key that starts with the company: `org:<orgId>:<part>[:<part>…]`, such as
 * `org:fixture-a:settings`.
 *
 * Every key the server writes comes from here, so one company's cached copy can never be read for
 * another. No part may hold a colon, so two different companies or part lists can never give the
 * same key.
 */
export function tenantKey(scope: { orgId: string }, ...parts: string[]): string {
  checkPart(scope.orgId, "The company ID");
  if (parts.length === 0) throw new Error("A tenant key needs at least one part after the company.");
  for (const part of parts) checkPart(part, "Each part of a tenant key");
  return ["org", scope.orgId, ...parts].join(":");
}

/**
 * The name of a Durable Object (from step 11): `org:<orgId>:user:<userId>` for one person's state in
 * one company, or `org:<orgId>` for company-wide state. Both IDs come from the verified context,
 * never from tool input, so a caller can't name another company's or person's object.
 */
export function tenantObjectName(ctx: { orgId: string; userId: string }, kind: "user" | "company" = "user"): string {
  checkPart(ctx.orgId, "The company ID");
  if (kind === "company") return `org:${ctx.orgId}`;
  checkPart(ctx.userId, "The user ID");
  return `org:${ctx.orgId}:user:${ctx.userId}`;
}

/**
 * What every piece of background work will carry from step 12 on (queue messages, Workflow runs,
 * tasks and events): the company, the person and the request that started it. The handler re-checks
 * the person's membership and role before it touches data, so the envelope holds no role.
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
