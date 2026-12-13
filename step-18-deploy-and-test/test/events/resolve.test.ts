// The webhook host lookup (specs/step-15-events/research.md R10): DNS over HTTPS to cloudflare-dns.com,
// A and AAAA, in the JSON format. Every test injects its own fetch, so nothing reaches the network.
// The format is Cloudflare's (developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/
// make-api-requests/dns-json/): GET with name and type, `accept: application/dns-json`, and an answer
// of { Status, Answer: [{ name, type, TTL, data }] }, where type 1 is A, 28 is AAAA and 5 is CNAME.
import { describe, expect, it } from "vitest";
import { ResolveError, resolveHost } from "../../src/events/webhook/resolve";

type Record = { name: string; type: number; TTL?: number; data: string };

/** A DoH answer, as cloudflare-dns.com gives it. */
function answer(status: number, records: Record[]): Response {
  return Response.json({ Status: status, TC: false, RD: true, RA: true, AD: false, CD: false, Answer: records });
}

/** A fake fetch that answers A and AAAA queries from the given records, and remembers each request. */
function fakeDns(byType: { A?: Response | (() => Response); AAAA?: Response | (() => Response) }) {
  const requests: Request[] = [];
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push(request);
    const type = new URL(request.url).searchParams.get("type") as "A" | "AAAA";
    const given = byType[type];
    if (given === undefined) return answer(0, []);
    return typeof given === "function" ? given() : given.clone();
  };
  return { requests, fetchImpl };
}

describe("looking a webhook host up", () => {
  it("asks cloudflare-dns.com for A and AAAA, in JSON", async () => {
    const { requests, fetchImpl } = fakeDns({ A: answer(0, [{ name: "hooks.example.com", type: 1, data: "104.16.1.1" }]) });
    await resolveHost("hooks.example.com", fetchImpl);
    expect(requests.map((request) => new URL(request.url).searchParams.get("type")).sort()).toEqual(["A", "AAAA"]);
    for (const request of requests) {
      const url = new URL(request.url);
      expect(url.origin).toBe("https://cloudflare-dns.com");
      expect(url.pathname).toBe("/dns-query");
      expect(url.searchParams.get("name")).toBe("hooks.example.com");
      expect(request.method).toBe("GET");
      expect(request.headers.get("accept")).toBe("application/dns-json");
    }
  });

  it("gives every A and AAAA address", async () => {
    const { fetchImpl } = fakeDns({
      A: answer(0, [
        { name: "hooks.example.com", type: 1, data: "104.16.1.1" },
        { name: "hooks.example.com", type: 1, data: "104.16.1.2" },
      ]),
      AAAA: answer(0, [{ name: "hooks.example.com", type: 28, data: "2606:4700::6810:101" }]),
    });
    expect((await resolveHost("hooks.example.com", fetchImpl)).sort()).toEqual(["104.16.1.1", "104.16.1.2", "2606:4700::6810:101"]);
  });

  it("gives the final addresses after a CNAME, not the names on the way", async () => {
    const { fetchImpl } = fakeDns({
      A: answer(0, [
        { name: "hooks.example.com", type: 5, data: "edge.cdn.example.net." },
        { name: "edge.cdn.example.net", type: 1, data: "104.16.9.9" },
      ]),
    });
    expect(await resolveHost("hooks.example.com", fetchImpl)).toEqual(["104.16.9.9"]);
  });

  it("is refused when neither query has an address", async () => {
    const { fetchImpl } = fakeDns({ A: answer(0, [{ name: "a.example.com", type: 5, data: "b.example.com." }]) });
    await expect(resolveHost("a.example.com", fetchImpl)).rejects.toMatchObject({ reason: "no_address" });
  });

  it("is refused when the name doesn't exist (NXDOMAIN)", async () => {
    const { fetchImpl } = fakeDns({ A: answer(3, []), AAAA: answer(3, []) });
    await expect(resolveHost("missing.example.com", fetchImpl)).rejects.toBeInstanceOf(ResolveError);
  });

  it("is refused when either query fails, even if the other has an address: it fails closed", async () => {
    const good = answer(0, [{ name: "hooks.example.com", type: 1, data: "104.16.1.1" }]);
    for (const bad of [
      () => new Response("busy", { status: 503 }),
      () => new Response("not json", { status: 200 }),
      () => answer(2, []), // SERVFAIL
    ]) {
      const { fetchImpl } = fakeDns({ A: good, AAAA: bad });
      await expect(resolveHost("hooks.example.com", fetchImpl)).rejects.toBeInstanceOf(ResolveError);
    }
  });

  it("is refused when the resolver can't be reached", async () => {
    const fetchImpl = async () => {
      throw new TypeError("network down");
    };
    await expect(resolveHost("hooks.example.com", fetchImpl)).rejects.toMatchObject({ reason: "resolver_error" });
  });

  it("gives up after its time limit", async () => {
    const hanging = (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      });
    const started = Date.now();
    await expect(resolveHost("hooks.example.com", hanging, 50)).rejects.toMatchObject({ reason: "timeout" });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("waits 5 seconds by default", async () => {
    const { RESOLVE_TIMEOUT_MS } = await import("../../src/events/webhook/resolve");
    expect(RESOLVE_TIMEOUT_MS).toBe(5000);
  });
});
