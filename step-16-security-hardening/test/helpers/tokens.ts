import { env } from "cloudflare:workers";
import { createAuth } from "../../src/auth/auth";
import { ISSUER, RESOURCE, base64Url } from "./oauth-flow";

// Access tokens the real flow can't produce, for the cases /mcp must refuse or that need a role
// seeded with SQL (specs/step-04-auth/research.md, R18).

/** The claims a test may set. A claim set to undefined is left out of the token. */
export interface TokenClaims {
  iss?: string | undefined;
  aud?: string | undefined;
  azp?: string | undefined;
  sub?: string | undefined;
  scope?: string | undefined;
  org_id?: string | undefined;
  iat?: number | undefined;
  exp?: number | undefined;
}

/** The app every test token names, unless a test says otherwise. */
export const TEST_CLIENT_ID = "test-client";

/** The claims of a valid token for this server, with `claims` on top. */
function withDefaults(claims: TokenClaims): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  const merged: Record<string, unknown> = {
    iss: ISSUER,
    aud: RESOURCE,
    azp: TEST_CLIENT_ID,
    // Step 16: every scope a tool can need (src/security/scopes.ts); a test that wants fewer sets its own.
    scope: "sales sales:write company:admin",
    iat: now,
    exp: now + 3600,
    ...claims,
  };
  for (const [name, value] of Object.entries(merged)) if (value === undefined) delete merged[name];
  return merged;
}

/**
 * A token signed with this server's own signing key, through the JWT plugin's server-only signJWT.
 * By default it is valid for one hour and names the test app; `sub` and `org_id` come from the
 * caller.
 */
export async function serverSignedToken(claims: TokenClaims): Promise<string> {
  const auth = createAuth(env);
  const { token } = await auth.api.signJWT({ body: { payload: withDefaults(claims) } });
  return token;
}

/**
 * A token with valid-looking claims, signed by another sign-in service: a fresh Ed25519 key that
 * this server has never seen (Web Crypto, so no new dependency).
 */
export async function foreignToken(claims: TokenClaims): Promise<string> {
  const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair;
  const encode = (value: unknown) => base64Url(new TextEncoder().encode(JSON.stringify(value)));
  const signingInput = `${encode({ alg: "EdDSA", typ: "JWT", kid: "foreign-key" })}.${encode(withDefaults(claims))}`;
  const signature = await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(signingInput));
  return `${signingInput}.${base64Url(new Uint8Array(signature))}`;
}

/** The same token with one character of its payload changed after it was signed. */
export function alteredToken(token: string): string {
  const [header, payload, signature] = token.split(".");
  if (header === undefined || payload === undefined || signature === undefined) throw new Error("Not a JWT.");
  const at = Math.floor(payload.length / 2);
  const changed = payload[at] === "A" ? "B" : "A";
  return `${header}.${payload.slice(0, at)}${changed}${payload.slice(at + 1)}.${signature}`;
}
