// Step 20: the signed link from the chat to the payment (spec.md FR-014; plan.md, decision 5).
//
// The MCP rules for URL mode say a link must not carry personal data or sign anyone in, and that the
// server must check who opened it. So the link names only the plan and its expiry, and carries a signature
// over those plus the company and the person it was made for, who aren't named in it. The plans page works
// the signature out again for whoever is signed in there. It fits only the same person, still an admin of
// the same company. Sent to anyone else it opens nothing, and it never signs a person in.
//
// The key is derived from BETTER_AUTH_SECRET with HKDF and a label of its own, as list_orders' page marker
// is (src/sales/page-marker.ts), so nothing else signed with that secret can pass as one of these. Only
// this file of the billing code reads the secret (ARCHITECTURE.md, R7): a caller passes the env.

import type { PaidPlanId } from "./store";

/** How long a link from the chat works: time to sign in and look at the price. */
export const LINK_MINUTES = 30;

/** HKDF's label for this key. */
const KEY_LABEL = "upgrade link v1";

/** An HMAC-SHA256 in hex. One spelling only, so a changed character can never decode to the same bytes. */
const SIGNATURE = /^[0-9a-f]{64}$/;

const encoder = new TextEncoder();

/** What this file needs from the Worker. */
export interface LinkSecretEnv {
  BETTER_AUTH_SECRET: string;
}

/** What a link's signature covers. */
export interface UpgradeClaim {
  orgId: string;
  userId: string;
  planId: PaidPlanId;
  /** When it stops working, in seconds since 1970. */
  expires: number;
}

/** The link for one person, one company and one plan. */
export async function upgradeLink(env: LinkSecretEnv, plansUrl: string, claim: Omit<UpgradeClaim, "expires">, now = Date.now()): Promise<string> {
  const expires = Math.floor(now / 1000) + LINK_MINUTES * 60;
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", await linkKey(env), signedText({ ...claim, expires })));
  const url = new URL(plansUrl);
  url.searchParams.set("plan", claim.planId);
  url.searchParams.set("expires", String(expires));
  url.searchParams.set("sig", [...mac].map((byte) => byte.toString(16).padStart(2, "0")).join(""));
  return url.toString();
}

/** Whether `signature` was made for exactly this claim. The expiry is checked by the page, which says so. */
export async function fitsClaim(env: LinkSecretEnv, claim: UpgradeClaim, signature: string): Promise<boolean> {
  if (!SIGNATURE.test(signature)) return false;
  const mac = Uint8Array.from(signature.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
  // verify() compares in constant time.
  return crypto.subtle.verify("HMAC", await linkKey(env), mac, signedText(claim));
}

/** A JSON array keeps the fields apart, so no value can run into the next one. */
function signedText({ orgId, userId, planId, expires }: UpgradeClaim): Uint8Array {
  return encoder.encode(JSON.stringify([orgId, userId, planId, expires]));
}

async function linkKey(env: LinkSecretEnv): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", encoder.encode(env.BETTER_AUTH_SECRET), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_LABEL) },
    base,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign", "verify"],
  );
}
