// Password hashing with Web Crypto PBKDF2-HMAC-SHA256 (specs/step-04-auth/research.md, R10).
//
// Why not the sign-in library's default: Better Auth hashes with scrypt written in plain
// JavaScript, which needs far more than the 10 ms of CPU a request gets on the Workers Free plan
// (Error 1102). PBKDF2 runs natively inside the runtime's Web Crypto, so it is much cheaper.
//
// The trade-off: 100,000 iterations, the cap built into the Workers runtime's PBKDF2, is below
// OWASP's 600,000 for this method. Sign-in rate limiting and bootcamp-only test accounts make that
// acceptable for this step, and NOTES.md lists it as a known limit.
//
// Stored format: pbkdf2_sha256$<iterations>$<salt, base64>$<key, base64>. The iteration count is
// stored with each hash, so lowering or raising it later keeps every old password working.

/** The iteration count for new hashes: the most Workers' Web Crypto accepts. */
export const PBKDF2_ITERATIONS = 100_000;

const SCHEME = "pbkdf2_sha256";
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const encoder = new TextEncoder();

/** Hashes a password for storage. Better Auth calls it with the password only. */
export async function hashPassword(password: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const key = await derive(password, salt, iterations);
  return `${SCHEME}$${iterations}$${toBase64(salt)}$${toBase64(key)}`;
}

/**
 * Checks a password against a stored hash. Any stored value that isn't in the format above gives
 * `false`, never an error, so a broken row can't break sign-in for everyone else.
 */
export async function verifyPassword(data: { hash: string; password: string }): Promise<boolean> {
  const parts = data.hash.split("$");
  if (parts.length !== 4 || parts[0] !== SCHEME) return false;
  const [, iterationText, saltText, keyText] = parts as [string, string, string, string];
  if (!/^[1-9][0-9]{0,6}$/.test(iterationText)) return false;
  const salt = fromBase64(saltText);
  const expected = fromBase64(keyText);
  if (salt === null || expected === null || salt.length !== SALT_BYTES || expected.length !== KEY_BYTES) {
    return false;
  }
  try {
    const actual = await derive(data.password, salt, Number(iterationText));
    return constantTimeEqual(actual, expected);
  } catch {
    return false; // for example, an iteration count the runtime refuses
  }
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    material,
    KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

/**
 * Compares two byte arrays in time that depends only on their length, so the time a wrong guess
 * takes says nothing about how many bytes of it were right.
 */
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i]! ^ b[i]!;
  return difference === 0;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
