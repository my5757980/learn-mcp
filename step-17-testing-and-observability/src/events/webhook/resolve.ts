// Looks up a webhook's host, so its addresses can be checked before every request (specs/
// step-15-events/research.md R10). DNS over HTTPS to cloudflare-dns.com, A and AAAA, in Cloudflare's
// JSON format. Anything but a clean answer with at least one address is refused: it fails closed.

/** How long one lookup, both queries together, may take. */
export const RESOLVE_TIMEOUT_MS = 5000;

const RESOLVER = "https://cloudflare-dns.com/dns-query";
const RECORD_TYPES = { A: 1, AAAA: 28 } as const;

/** Why a lookup was refused. The webhook's outcome is connection_refused in each case. */
export type ResolveFailure = "no_address" | "not_found" | "resolver_error" | "timeout";

export class ResolveError extends Error {
  constructor(readonly reason: ResolveFailure) {
    super(`The webhook host could not be looked up (${reason}).`);
    this.name = "ResolveError";
  }
}

type DohAnswer = { Status?: unknown; Answer?: unknown };

/** One query's addresses of its type. CNAME records on the way are skipped. */
async function query(fetchImpl: typeof fetch, host: string, type: keyof typeof RECORD_TYPES, signal: AbortSignal): Promise<string[]> {
  const url = `${RESOLVER}?name=${encodeURIComponent(host)}&type=${type}`;
  let response: Response;
  try {
    response = await fetchImpl(url, { method: "GET", headers: { accept: "application/dns-json" }, signal });
  } catch {
    throw new ResolveError(signal.aborted ? "timeout" : "resolver_error");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new ResolveError("resolver_error");
  }
  let body: DohAnswer;
  try {
    body = (await response.json()) as DohAnswer;
  } catch {
    throw new ResolveError(signal.aborted ? "timeout" : "resolver_error");
  }
  if (body.Status === 3) throw new ResolveError("not_found");
  if (body.Status !== 0) throw new ResolveError("resolver_error");
  if (body.Answer === undefined) return [];
  if (!Array.isArray(body.Answer)) throw new ResolveError("resolver_error");
  return body.Answer.flatMap((record: unknown) => {
    if (record === null || typeof record !== "object") return [];
    const { type: recordType, data } = record as { type?: unknown; data?: unknown };
    return recordType === RECORD_TYPES[type] && typeof data === "string" ? [data] : [];
  });
}

/**
 * Every A and AAAA address of a host. `fetchImpl` and `timeoutMs` change only in tests; the Worker
 * reaches this through the outbound seam (transport.ts), which tests replace.
 */
export async function resolveHost(host: string, fetchImpl: typeof fetch = fetch, timeoutMs = RESOLVE_TIMEOUT_MS): Promise<string[]> {
  const signal = AbortSignal.timeout(timeoutMs);
  const [v4, v6] = await Promise.all([query(fetchImpl, host, "A", signal), query(fetchImpl, host, "AAAA", signal)]);
  const addresses = [...v4, ...v6];
  if (addresses.length === 0) throw new ResolveError("no_address");
  return addresses;
}
