// list_orders' page marker (FR-011, research R9, data-model.md).
//
// A marker holds the last order's position on a page, signed so that it can't be changed or used
// anywhere else:
//
//   <base64url of {"d":"2026-11-28","o":1187}>.<base64url of an HMAC-SHA256>
//
// The MAC covers the company, the filters and the position, so a marker made for another company or
// for other filters fails the check. The page size isn't covered: it may change between pages.
// The key is derived from BETTER_AUTH_SECRET with HKDF and its own label, so the step needs no new
// secret, and nothing else signed with that secret can pass as a marker.
import { env } from "cloudflare:workers";
import type { OrderFilters, OrderPosition } from "./orders";
import { isRealDate } from "./periods";

/** The longest marker accepted. The input schema refuses a longer one too. */
export const MARKER_MAX_LENGTH = 200;

/** base64url, one dot, base64url: checked before any cryptography runs. */
const MARKER_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/** HKDF's label for this key. Changing it would retire every marker already handed out. */
const KEY_LABEL = "list_orders cursor v1";

/** An HMAC-SHA256 is 32 bytes. */
const MAC_BYTES = 32;

const encoder = new TextEncoder();

/** The marker for the page after `position`, for this company and these filters. */
export async function makeMarker(
  orgId: string,
  filters: OrderFilters,
  position: OrderPosition,
  secret: string = env.BETTER_AUTH_SECRET,
): Promise<string> {
  const payload = toBase64Url(encoder.encode(JSON.stringify({ d: position.order_date, o: position.order_id })));
  const mac = await crypto.subtle.sign("HMAC", await markerKey(secret), signedText(orgId, filters, payload));
  return `${payload}.${toBase64Url(new Uint8Array(mac))}`;
}

/**
 * The position in a marker, or undefined if the marker wasn't made by this server for this company
 * and these filters. The length and the characters are checked first, without any cryptography,
 * and the position is read only after its signature has been checked.
 */
export async function readMarker(
  orgId: string,
  filters: OrderFilters,
  marker: string,
  secret: string = env.BETTER_AUTH_SECRET,
): Promise<OrderPosition | undefined> {
  if (marker.length > MARKER_MAX_LENGTH || !MARKER_SHAPE.test(marker)) return undefined;
  const [payload, macText] = marker.split(".");
  const mac = fromBase64Url(macText);
  if (mac === undefined || mac.length !== MAC_BYTES) return undefined;
  // verify() compares in constant time, so the check gives away nothing about the right MAC.
  const valid = await crypto.subtle.verify("HMAC", await markerKey(secret), mac, signedText(orgId, filters, payload));
  return valid ? positionIn(payload) : undefined;
}

/** The HMAC key, derived from the secret with HKDF-SHA256 and this marker's label. */
async function markerKey(secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_LABEL) },
    base,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign", "verify"],
  );
}

/**
 * What the MAC covers: the company, each filter in one fixed order (null when absent), and the
 * position exactly as written in the marker. A JSON array keeps the fields apart, so no value can
 * run into the next one.
 */
function signedText(orgId: string, filters: OrderFilters, payload: string): Uint8Array {
  return encoder.encode(
    JSON.stringify([
      orgId,
      filters.from_date ?? null,
      filters.to_date ?? null,
      filters.customer_id ?? null,
      filters.product_code ?? null,
      payload,
    ]),
  );
}

/** The position written in a checked marker, if it is one the server could have written. */
function positionIn(payload: string): OrderPosition | undefined {
  const bytes = fromBase64Url(payload);
  if (bytes === undefined) return undefined;
  try {
    const { d, o } = JSON.parse(new TextDecoder().decode(bytes)) as { d?: unknown; o?: unknown };
    if (typeof d !== "string" || !isRealDate(d)) return undefined;
    if (typeof o !== "number" || !Number.isInteger(o) || o < 1 || o > 2_147_483_647) return undefined;
    return { order_date: d, order_id: o };
  } catch {
    return undefined;
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/**
 * The bytes of a base64url text, or undefined unless the text is exactly how those bytes encode.
 * The last character of a 32-byte MAC has two spare bits, so without this check a changed last
 * character could decode to the same bytes and still pass.
 */
function fromBase64Url(text: string): Uint8Array | undefined {
  try {
    const padded = text.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (text.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
    return toBase64Url(bytes) === text ? bytes : undefined;
  } catch {
    return undefined;
  }
}
