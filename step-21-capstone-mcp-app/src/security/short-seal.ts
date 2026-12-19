// A confirmation short enough for a model to copy.
//
// In an app without forms, the model itself writes the confirmation out again in its second call. The MCP SDK's sealed
// state, which the forms use, is over 200 characters long, and ChatGPT once copied it wrong, so a manager's yes was
// refused (NOTES.md, Evaluation). This one is 32 hexadecimal digits written like a UUID, which models copy every day.
// In 6945a1b2-9f3c-1d20-8a7b-4c5d6e7f8091:
//
//   6945a1b2            when it stops working, in seconds since 1970
//   9f3c                random, so that asking twice in one second gives two confirmations
//   1d20                a check over the rest, which tells a slip in copying from a confirmation made for another call
//   8a7b-4c5d6e7f8091   the seal: HMAC-SHA256 over the time, the random digits and the call it is for, cut to 64 bits
//
// Only the seal protects anything. Guessing it means calling the tool, which each person can do 120 times a minute
// (limits.ts), so 64 bits are far more than anybody guesses in the five minutes a confirmation works.

/** Keeps these apart from everything else that is signed with the same key, such as the SDK's sealed states. */
const LABEL = "stockroom.inventory.short-seal.v1";

const encoder = new TextEncoder();

/** What a confirmation turned out to be: good for this call, with its ID, or the reason it isn't. */
export type Checked = { good: true; id: string } | { good: false; reason: string };

/** Bytes as hexadecimal digits, two each. */
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** The first `length` digits of the HMAC over `parts`. */
async function sign(key: string, length: number, ...parts: string[]): Promise<string> {
  const hmacKey = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = await crypto.subtle.sign("HMAC", hmacKey, encoder.encode(JSON.stringify([LABEL, ...parts])));
  return hex(new Uint8Array(signed)).slice(0, length);
}

/** Compares two texts of the same length in a time that says nothing about where they differ. */
const same = (a: string, b: string) => crypto.subtle.timingSafeEqual(encoder.encode(a), encoder.encode(b));

/** The four parts in their one spelling, which is also the confirmation's ID. */
const written = (time: string, random: string, check: string, seal: string) =>
  `${time}-${random}-${check}-${seal.slice(0, 4)}-${seal.slice(4)}`;

/** Makes a confirmation of `binding`, the call it is for, that works until `expires`, in seconds since 1970. */
export async function sealShort(key: string, binding: string, expires: number): Promise<string> {
  const time = expires.toString(16).padStart(8, "0");
  const random = hex(crypto.getRandomValues(new Uint8Array(2)));
  const seal = await sign(key, 16, "seal", time, random, binding);
  return written(time, random, await sign(key, 4, "check", time, random, seal), seal);
}

const PARTS = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{16})$/;

/** Reads a confirmation that came back for the call `binding`. The reasons are named as the SDK's codec names them. */
export async function openShort(key: string, binding: string, confirmation: string): Promise<Checked> {
  // Capitals, spaces and missing hyphens are no mistake.
  const parts = PARTS.exec(confirmation.toLowerCase().replace(/[\s-]/g, ""));
  if (parts === null) return { good: false, reason: "malformed" };
  const [, time = "", random = "", check = "", seal = ""] = parts;
  if (!same(check, await sign(key, 4, "check", time, random, seal))) return { good: false, reason: "mac" };
  if (Number.parseInt(time, 16) < Date.now() / 1000) return { good: false, reason: "expired" };
  if (!same(seal, await sign(key, 16, "seal", time, random, binding))) return { good: false, reason: "bind" };
  return { good: true, id: written(time, random, check, seal) };
}
