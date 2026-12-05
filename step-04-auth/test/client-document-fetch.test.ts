import { describe, expect, it } from "vitest";
import {
  CLIENT_DOCUMENT_MAX_BYTES,
  CLIENT_DOCUMENT_TIMEOUT_MS,
  createClientDocumentFetch,
} from "../src/auth/client-document-fetch";

// The fetcher given to the client-document plugin (FR-019; research R9;
// specs/step-04-auth/contracts/http-and-mcp.md, section 7). Every test injects its own fetch, so no
// network is touched, and records what reached it.

const DOCUMENT_URL = "https://app.example.com/oauth/client.json";
const DOCUMENT = JSON.stringify({ client_id: DOCUMENT_URL, client_name: "App", redirect_uris: ["https://app.example.com/cb"] });

/** An injected fetch that answers every request with `answer()`, and records the requests. */
function fakeFetch(answer: (url: string, init: RequestInit | undefined) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push({ url, init });
    return answer(url, init);
  };
  return { calls, fetchImpl: fetchImpl as typeof fetch };
}

const json = (body: string, init: ResponseInit = {}) =>
  new Response(body, { status: 200, ...init, headers: { "Content-Type": "application/json", ...init.headers } });

describe("client-document fetcher", () => {
  it("returns a small 200 answer with its status, headers and body", async () => {
    const { calls, fetchImpl } = fakeFetch(() => json(DOCUMENT, { headers: { ETag: '"v1"' } }));
    const response = await createClientDocumentFetch(fetchImpl)(DOCUMENT_URL, { headers: { Accept: "application/json" } });
    expect(response.status).toBe(200);
    expect(response.headers.get("ETag")).toBe('"v1"');
    expect(await response.text()).toBe(DOCUMENT);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init?.redirect).toBe("manual");
  });

  it("passes If-None-Match through, and returns a 304 unchanged", async () => {
    const { calls, fetchImpl } = fakeFetch(() => new Response(null, { status: 304, headers: { ETag: '"v1"' } }));
    const response = await createClientDocumentFetch(fetchImpl)(new URL(DOCUMENT_URL), {
      headers: { Accept: "application/json", "If-None-Match": '"v1"' },
    });
    expect(response.status).toBe(304);
    expect(response.headers.get("ETag")).toBe('"v1"');
    expect(new Headers(calls[0]!.init?.headers).get("If-None-Match")).toBe('"v1"');
  });

  it.each([301, 302, 303, 307, 308])("refuses a %i redirect", async (status) => {
    const { fetchImpl } = fakeFetch(() => new Response(null, { status, headers: { Location: "https://elsewhere.example/c.json" } }));
    await expect(createClientDocumentFetch(fetchImpl)(DOCUMENT_URL)).rejects.toThrow(
      `Client document redirects are refused (${status})`,
    );
  });

  it("refuses a body over 64 KiB", async () => {
    const big = `{"pad":"${"x".repeat(CLIENT_DOCUMENT_MAX_BYTES)}"}`;
    // No Content-Length: the body is cut off while it is read.
    const { fetchImpl } = fakeFetch(() => new Response(new Blob([big]).stream(), { headers: { "Content-Type": "application/json" } }));
    await expect(createClientDocumentFetch(fetchImpl)(DOCUMENT_URL)).rejects.toThrow("Client document is too large");
  });

  it("refuses a Content-Length over 64 KiB before reading the body", async () => {
    const { fetchImpl } = fakeFetch(() =>
      json(DOCUMENT, { headers: { "Content-Length": String(CLIENT_DOCUMENT_MAX_BYTES + 1) } }),
    );
    await expect(createClientDocumentFetch(fetchImpl)(DOCUMENT_URL)).rejects.toThrow("Client document is too large");
  });

  it("accepts a body of exactly 64 KiB", async () => {
    const exact = "x".repeat(CLIENT_DOCUMENT_MAX_BYTES);
    const { fetchImpl } = fakeFetch(() => json(exact));
    const response = await createClientDocumentFetch(fetchImpl)(DOCUMENT_URL);
    expect((await response.text()).length).toBe(CLIENT_DOCUMENT_MAX_BYTES);
  });

  it("gives up on a slow answer, waiting 5 seconds by default", async () => {
    expect(CLIENT_DOCUMENT_TIMEOUT_MS).toBe(5000);
    // An answer that never comes, until the fetch is told to stop.
    const { fetchImpl } = fakeFetch(
      (_, init) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    await expect(createClientDocumentFetch(fetchImpl, 50)(DOCUMENT_URL)).rejects.toThrow(
      "Client document fetch timed out",
    );
  });

  it("gives up on a body that stops arriving", async () => {
    const stalled = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"client_id":'));
        // ...and nothing more, ever.
      },
    });
    const { fetchImpl } = fakeFetch(() => new Response(stalled, { headers: { "Content-Type": "application/json" } }));
    await expect(createClientDocumentFetch(fetchImpl, 50)(DOCUMENT_URL)).rejects.toThrow(
      "Client document fetch timed out",
    );
  });

  it.each([
    ["http:", "http://app.example.com/client.json"],
    ["credentials", "https://user:secret@app.example.com/client.json"],
    ["an IPv4 literal", "https://203.0.113.10/client.json"],
    ["an IPv4 literal in another form", "https://2130706433/client.json"],
    ["an IPv6 literal", "https://[2001:db8::1]/client.json"],
    ["localhost", "https://localhost/client.json"],
    ["a localhost subdomain", "https://app.localhost/client.json"],
    ["a single-label host", "https://intranet/client.json"],
    ["not a URL at all", "client.json"],
  ])("refuses %s without making a request", async (_, url) => {
    const { calls, fetchImpl } = fakeFetch(() => json(DOCUMENT));
    await expect(createClientDocumentFetch(fetchImpl)(url)).rejects.toThrow("Client document URL is not allowed: ");
    expect(calls).toHaveLength(0);
  });
});
