// Fetches an app's client ID metadata document for the cimd() plugin (FR-019; research R9;
// specs/step-04-auth/contracts/http-and-mcp.md, section 7).
//
// An app names itself with a URL, and the server fetches that URL. Anyone can type any URL, so
// the fetch must never become a way to reach things the app shouldn't: internal hosts, redirects
// to them, or answers big or slow enough to tie the Worker up. The plugin asks its transport to
// resolve DNS once and pin the address, which a Worker can't do itself, so this file does every
// check a Worker can, and the security review records what is left (README prompt 8). What is left
// is safe only while this Worker has no Workers VPC binding, the one way a Worker reaches a private
// network. Adding one means checking and pinning the address first (the second review, 2026-12-05).

/** The largest document accepted: 64 KiB. Real ones are a few hundred bytes. */
export const CLIENT_DOCUMENT_MAX_BYTES = 64 * 1024;

/** How long one fetch, body included, may take. */
export const CLIENT_DOCUMENT_TIMEOUT_MS = 5000;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** The fetch shape the cimd() plugin calls. */
export type ClientDocumentFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * Builds the fetcher. `fetchImpl` and `timeoutMs` change only in tests, which inject a fake fetch
 * so no network is touched.
 */
export function createClientDocumentFetch(
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = CLIENT_DOCUMENT_TIMEOUT_MS,
): ClientDocumentFetch {
  return async (input, init) => {
    const url = checkedUrl(input);
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;

    let response: Response;
    try {
      // init.headers (Accept, If-None-Match, If-Modified-Since) are passed through unchanged.
      response = await fetchImpl(url.href, { ...init, redirect: "manual", signal });
    } catch (error) {
      if (timeout.aborted) throw new Error("Client document fetch timed out");
      throw error;
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      await response.body?.cancel();
      throw new Error(`Client document redirects are refused (${response.status})`);
    }
    // The plugin revalidates a cached document with If-None-Match. A 304 has no body to check.
    if (response.status === 304) return response;

    const declared = Number(response.headers.get("Content-Length"));
    if (Number.isFinite(declared) && declared > CLIENT_DOCUMENT_MAX_BYTES) {
      await response.body?.cancel();
      throw new Error("Client document is too large");
    }
    const body = await readLimited(response, signal, timeout);
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}

/**
 * The URL to fetch, or an error saying why it isn't allowed. Checked before any request: https
 * only, no user name or password, and a real domain name, not an IP address, localhost or a
 * one-word name that only resolves inside a private network.
 */
function checkedUrl(input: RequestInfo | URL): URL {
  const text = input instanceof Request ? input.url : String(input);
  if (!URL.canParse(text)) throw notAllowed("it is not an absolute URL");
  // The URL parser normalizes hosts: other spellings of an IPv4 address become dotted form.
  const url = new URL(text);
  if (url.protocol !== "https:") throw notAllowed("it must use https");
  if (url.username !== "" || url.password !== "") throw notAllowed("it must not contain a user name or password");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) throw notAllowed("it must name a host, not an IP address");
  if (host === "localhost" || host.endsWith(".localhost")) throw notAllowed("it must not name localhost");
  if (!host.includes(".")) throw notAllowed("it must name a full domain name");
  return url;
}

function notAllowed(reason: string): Error {
  return new Error(`Client document URL is not allowed: ${reason}`);
}

/** Reads the body, stopping with an error past the size limit or when the time is up. */
async function readLimited(response: Response, signal: AbortSignal, timeout: AbortSignal): Promise<Uint8Array> {
  if (response.body === null) return new Uint8Array();
  const reader = response.body.getReader();
  // Rejects when the fetch is told to stop, so a body that stops arriving can't hang the read.
  const stopped = new Promise<never>((_, reject) => {
    const stop = () => reject(timeout.aborted ? new Error("Client document fetch timed out") : signal.reason);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
  stopped.catch(() => {}); // handled by the race below; this only keeps it from being reported twice

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), stopped]);
      if (done) break;
      total += value.byteLength;
      if (total > CLIENT_DOCUMENT_MAX_BYTES) throw new Error("Client document is too large");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
