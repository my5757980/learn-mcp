import { vi } from "vitest";
import { ResolveError } from "../../src/events/webhook/resolve";
import { type Transport, transport } from "../../src/events/webhook/transport";

// Step 15: a stand-in for the network the events code reaches (specs/step-15-events/tasks.md T022).
// test/setup.ts installs a transport that refuses every request and lookup; a test that needs a
// webhook installs this fake, gives it DNS answers and endpoints, and removes it afterwards. Every
// request an endpoint gets is recorded. The signature check below is written apart from src/, with
// WebCrypto, so a mistake in the server's signing can't be matched by the same mistake here.

/** A public address the fake's DNS gives an endpoint's host unless a test sets another. */
export const PUBLIC_ADDRESS = "104.16.0.1";

/** How an endpoint answers one kind of request. */
export type Answer =
  /** Echo the challenge of a verification request, as a real endpoint does (other requests get 204). */
  | "echo"
  /** Answer a verification request with a challenge that isn't the one sent. */
  | "wrong-echo"
  /** Never answer, until the sender gives up. */
  | "timeout"
  /** Refuse the connection. */
  | "refuse"
  | { status: number; body?: string }
  | { redirect: string };

/** What an endpoint does with verification requests and with deliveries. */
export interface Behaviour {
  verification: Answer;
  delivery: Answer;
}

/** One request an endpoint got, as the sender sent it. */
export interface RecordedRequest {
  url: string;
  method: string;
  /** Header names in lower case. */
  headers: Record<string, string>;
  body: string;
  /** The body parsed as JSON, or undefined when it isn't. */
  json: unknown;
  /** What the sender asked for redirects: the events code must ask for "manual". */
  redirect: RequestInit["redirect"];
  /** Whether the sender gave a time limit (an AbortSignal). */
  timed: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether a body is a verification request: { type: "verification", challenge }. */
export function isVerification(json: unknown): json is { type: "verification"; challenge: string } {
  return isObject(json) && json.type === "verification" && typeof json.challenge === "string";
}

/** A request's answer from an endpoint's behaviour. */
function answer(given: Answer, json: unknown, signal: AbortSignal | null | undefined): Promise<Response> {
  if (given === "timeout") {
    return new Promise<Response>((_resolve, reject) => {
      const abort = () => reject(new DOMException("The operation was aborted.", "TimeoutError"));
      if (signal?.aborted) abort();
      signal?.addEventListener("abort", abort, { once: true });
    });
  }
  if (given === "refuse") return Promise.reject(new TypeError("Network connection lost."));
  if (given === "echo" || given === "wrong-echo") {
    if (!isVerification(json)) return Promise.resolve(new Response(null, { status: 204 }));
    const challenge = given === "echo" ? json.challenge : `${json.challenge}x`;
    return Promise.resolve(Response.json({ challenge }));
  }
  if ("redirect" in given) return Promise.resolve(new Response(null, { status: 302, headers: { Location: given.redirect } }));
  return Promise.resolve(new Response(given.body ?? null, { status: given.status }));
}

/** The fake network: DNS answers per host and endpoints per URL. */
export class WebhookFake {
  private readonly hosts = new Map<string, string[] | ResolveError>();
  private readonly endpoints = new Map<string, { behaviour: Behaviour; requests: RecordedRequest[] }>();
  /** Every request sent to any URL, endpoint or not, in order. */
  readonly sent: RecordedRequest[] = [];
  /** Every host looked up, in order. */
  readonly lookedUp: string[] = [];

  /** Sets a host's DNS answer: its addresses, or a failed lookup. */
  dns(host: string, answer: string[] | ResolveError): this {
    this.hosts.set(host.toLowerCase(), answer);
    return this;
  }

  /**
   * Adds an endpoint at the URL, which echoes challenges and answers deliveries with 204 unless told
   * otherwise. Its host resolves to a public address unless a test set an answer already.
   */
  endpoint(url: string, behaviour: Partial<Behaviour> = {}): this {
    const at = new URL(url);
    this.endpoints.set(at.href, { behaviour: { verification: "echo", delivery: "echo", ...behaviour }, requests: [] });
    if (!this.hosts.has(at.hostname)) this.hosts.set(at.hostname, [PUBLIC_ADDRESS]);
    return this;
  }

  /** Changes how an existing endpoint answers from now on. */
  behave(url: string, behaviour: Partial<Behaviour>): void {
    const found = this.endpoints.get(new URL(url).href);
    if (found === undefined) throw new Error("No endpoint at that URL.");
    found.behaviour = { ...found.behaviour, ...behaviour };
  }

  /** The requests one endpoint got, in order. */
  requests(url: string): RecordedRequest[] {
    return this.endpoints.get(new URL(url).href)?.requests ?? [];
  }

  /** The deliveries one endpoint got: every request but the verification ones. */
  deliveries(url: string): RecordedRequest[] {
    return this.requests(url).filter((request) => !isVerification(request.json));
  }

  /** The verification requests one endpoint got. */
  verifications(url: string): RecordedRequest[] {
    return this.requests(url).filter((request) => isVerification(request.json));
  }

  readonly resolve: Transport["resolve"] = async (host) => {
    this.lookedUp.push(host);
    const found = this.hosts.get(host.toLowerCase());
    if (found === undefined) throw new ResolveError("not_found");
    if (found instanceof ResolveError) throw found;
    return [...found];
  };

  readonly fetch: Transport["fetch"] = async (url, init) => {
    const body = typeof init.body === "string" ? init.body : init.body == null ? "" : await new Response(init.body).text();
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      json = undefined;
    }
    const recorded: RecordedRequest = {
      url,
      method: init.method ?? "GET",
      headers: Object.fromEntries([...new Headers(init.headers).entries()].map(([name, value]) => [name.toLowerCase(), value])),
      body,
      json,
      redirect: init.redirect,
      timed: init.signal != null,
    };
    this.sent.push(recorded);
    const found = this.endpoints.get(new URL(url).href);
    if (found === undefined) throw new TypeError("Network connection lost.");
    found.requests.push(recorded);
    const given = isVerification(json) ? found.behaviour.verification : found.behaviour.delivery;
    return answer(given, json, init.signal);
  };
}

/**
 * Installs a fresh fake as the events code's transport and gives it back with a way to remove it,
 * which puts back the transport that was there (test/setup.ts's refusing one).
 */
export function installWebhookFake(): WebhookFake & { restore: () => void } {
  const fake = new WebhookFake();
  const before = { ...transport };
  transport.fetch = fake.fetch;
  transport.resolve = fake.resolve;
  return Object.assign(fake, { restore: () => Object.assign(transport, before) });
}

/** The bytes of a `whsec_` secret: the base64 after the prefix. */
function secretBytes(secret: string): Uint8Array {
  const text = atob(secret.slice("whsec_".length));
  return Uint8Array.from(text, (character) => character.charCodeAt(0));
}

/**
 * Checks a recorded request as a Standard Webhooks receiver would (v1): an HMAC-SHA256 of
 * `webhook-id.webhook-timestamp.body` with the secret's bytes, in base64, matching any of the
 * space-separated `v1,` signatures, with a timestamp within `toleranceSeconds` of now.
 */
export async function verifyStandardWebhook(request: RecordedRequest, secret: string, toleranceSeconds = 300): Promise<boolean> {
  const id = request.headers["webhook-id"];
  const timestamp = request.headers["webhook-timestamp"];
  const header = request.headers["webhook-signature"];
  if (id === undefined || timestamp === undefined || header === undefined || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > toleranceSeconds) return false;
  const key = await crypto.subtle.importKey("raw", secretBytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${timestamp}.${request.body}`)));
  const expected = btoa(String.fromCharCode(...mac));
  return header.split(" ").some((part) => part === `v1,${expected}`);
}

/** Waits until the endpoint has had `count` deliveries, as the background consumer sends them. */
export async function waitForDeliveries(fake: WebhookFake, url: string, count: number, timeout = 30_000): Promise<RecordedRequest[]> {
  await vi.waitUntil(() => fake.deliveries(url).length >= count, { timeout, interval: 100 });
  return fake.deliveries(url);
}
