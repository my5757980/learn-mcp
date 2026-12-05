// Who is calling, and the one place where note keys are built.
//
// The /mcp guard (src/auth/mcp-guard.ts) checks the access token, reads the person's current role
// in D1, and hands the result to the MCP server as `authInfo.extra.identity`. Tools receive that
// identity and never take a company or user ID as input, so a tool argument can't reach another
// company's data (README prompt 5, AGENTS.md "Multi-tenancy").
//
// Every KV key starts with the company, then the person: org:<orgId>:user:<userId>:note:<noteId>.
// Only this file builds keys, and it refuses any ID outside ^[A-Za-z0-9_-]{1,64}$, so an ID can't
// smuggle in a ":" and land in someone else's prefix.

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

/** The only characters a company, user or note ID may have before it goes into a key. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** True when `value` is safe to put into a key. */
export function isSafeId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

/** True for the two roles this step knows. A stray "owner" row is not a role here. */
export function isRole(value: unknown): value is Role {
  return value === "member" || value === "admin";
}

function safe(value: string, what: string): string {
  // The value itself is never put in the message: it could be long or hostile.
  if (!isSafeId(value)) throw new Error(`Refusing to build a notes key from an unsafe ${what}.`);
  return value;
}

/** The prefix that holds one person's notes in one company. Listing reads only this prefix. */
export function notesPrefix(identity: Identity): string {
  return `org:${safe(identity.orgId, "company ID")}:user:${safe(identity.userId, "user ID")}:note:`;
}

/** The KV key of one note. Another person's note ID builds a key in the caller's own prefix. */
export function noteKey(identity: Identity, noteId: string): string {
  return `${notesPrefix(identity)}${safe(noteId, "note ID")}`;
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
