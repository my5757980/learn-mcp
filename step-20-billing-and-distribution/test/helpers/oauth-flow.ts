import { env, exports } from "cloudflare:workers";

// The real OAuth flow, driven the way an MCP client and its user's browser drive it
// (specs/step-04-auth/research.md, R18): a dynamically registered app, then sign-up or sign-in on
// the server's own pages, the company choice when it is shown, consent, and a token exchange with
// PKCE. Every request goes to the same Worker entry as step 03's helpers, as its own request, and
// redirects are followed by hand, so a test can stop at any page and look at it.

/** The server's origin in the tests (vitest.config.ts sets BETTER_AUTH_URL). */
export const ORIGIN = env.BETTER_AUTH_URL;
/** The MCP endpoint, which is also the audience of every access token. */
export const RESOURCE = `${ORIGIN}/mcp`;
/** The token issuer: Better Auth lives under /api/auth. */
export const ISSUER = `${ORIGIN}/api/auth`;
/** The test app's one registered return address. */
export const REDIRECT_URI = "https://client.test/callback";

/**
 * Sends one request to the Worker, with the Host header every real HTTP client sends (the MCP
 * handler checks it on localhost). Redirects are never followed.
 */
export function send(target: string | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(target, ORIGIN);
  const headers = new Headers(init.headers);
  if (!headers.has("Host")) headers.set("Host", url.host);
  return exports.default.fetch(new Request(url, { ...init, headers, redirect: "manual" }));
}

// Each browser and each app gets its own client address (cf-connecting-ip), as on the internet,
// because the rate limits count requests per address (research R14). The start is random so two
// test files don't share addresses.
let nextAddress = Math.floor(Math.random() * 60_000);

/** A client address no other browser or app in this test file has used. */
export function freshAddress(): string {
  nextAddress += 1;
  return `198.18.${(nextAddress >> 8) & 255}.${nextAddress & 255}`;
}

/** A browser: a cookie jar and a client address, sending page requests to the Worker. */
export class Browser {
  private readonly cookies = new Map<string, string>();
  readonly ip: string;

  constructor(ip = freshAddress()) {
    this.ip = ip;
  }

  /** A GET, as a navigation. */
  async get(target: string | URL): Promise<Response> {
    return this.keep(await send(target, { headers: this.headers() }));
  }

  /**
   * A form POST. `origin` is the Origin header a browser sends: the server's own by default,
   * another site's, or none at all (null).
   */
  async post(target: string | URL, form: Record<string, string>, origin: string | null = ORIGIN): Promise<Response> {
    const headers = this.headers();
    headers.set("Content-Type", "application/x-www-form-urlencoded");
    if (origin !== null) headers.set("Origin", origin);
    return this.keep(
      await send(target, { method: "POST", headers, body: new URLSearchParams(form).toString() }),
    );
  }

  /** True when the browser holds a cookie with this name. */
  has(cookie: string): boolean {
    return this.cookies.has(cookie);
  }

  private headers(): Headers {
    const headers = new Headers({ Accept: "text/html", "cf-connecting-ip": this.ip });
    if (this.cookies.size > 0) {
      headers.set("Cookie", [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "));
    }
    return headers;
  }

  /** Stores the cookies a response sets, and forgets the ones it clears. */
  private keep(response: Response): Response {
    for (const line of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = line.split(";");
      const split = pair.indexOf("=");
      const name = pair.slice(0, split).trim();
      const value = pair.slice(split + 1).trim();
      const cleared = value === "" || attributes.some((a) => /^\s*max-age\s*=\s*0\s*$/i.test(a));
      if (cleared) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }
}

/** A dynamically registered app. */
export interface TestClient {
  clientId: string;
}

/** Registers an app the way an MCP client without a client document does (research R8). */
export async function registerTestClient(metadata: Record<string, unknown> = {}): Promise<TestClient> {
  const response = await send("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "cf-connecting-ip": freshAddress() },
    body: JSON.stringify({
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
      client_name: "Test client",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      ...metadata,
    }),
  });
  if (!response.ok) throw new Error(`Registration failed: ${response.status} ${await response.text()}`);
  const body = await response.json<{ client_id: string }>();
  return { clientId: body.client_id };
}

/** A PKCE pair with the S256 method. */
export async function pkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

/** One authorization request in progress: what the app keeps until the code comes back. */
export interface Authorization {
  client: TestClient;
  verifier: string;
  state: string;
  redirectUri: string;
  /** The first answer: normally a redirect to the sign-in page. */
  response: Response;
}

/** The authorization URL an app sends its user's browser to. */
export async function startAuthorization(
  browser: Browser,
  client: TestClient,
  options: { redirectUri?: string; scope?: string; prompt?: string } = {},
): Promise<Authorization> {
  const { verifier, challenge } = await pkcePair();
  const state = crypto.randomUUID();
  const redirectUri = options.redirectUri ?? REDIRECT_URI;
  const url = new URL("/api/auth/oauth2/authorize", ORIGIN);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: client.clientId,
    redirect_uri: redirectUri,
    scope: options.scope ?? "sales sales:write company:admin offline_access",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: RESOURCE,
    ...(options.prompt === undefined ? {} : { prompt: options.prompt }),
  }).toString();
  return { client, verifier, state, redirectUri, response: await browser.get(url) };
}

/** Where a redirect goes, as an absolute URL. Fails the test when the answer isn't a redirect. */
export function redirectTarget(response: Response): URL {
  const location = response.headers.get("Location");
  if (response.status < 300 || response.status > 399 || location === null) {
    throw new Error(`Expected a redirect, got ${response.status}.`);
  }
  return new URL(location, ORIGIN);
}

/** The value of a form field on a page, unescaped the way a browser reads it. */
export function formField(html: string, name: string): string {
  for (const tag of html.match(/<input\b[^>]*>/g) ?? []) {
    if (!tag.includes(`name="${name}"`)) continue;
    const value = /\bvalue="([^"]*)"/.exec(tag);
    if (value?.[1] !== undefined) return unescapeHtml(value[1]);
  }
  throw new Error(`The page has no ${name} field.`);
}

function unescapeHtml(text: string): string {
  return text
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

/** A person who signs up or signs in. */
export interface Person {
  name: string;
  email: string;
  password: string;
}

/** Makes a person with a unique email address and a random password. */
export function newPerson(name = "Asha Rep"): Person {
  const id = crypto.randomUUID().slice(0, 8);
  return { name, email: `rep.${id}@stockroom.test`, password: `pw-${crypto.randomUUID()}` };
}

/** What a finished connection gives the app. */
export interface Connection {
  accessToken: string;
  refreshToken: string | undefined;
  userId: string;
  orgId: string;
  client: TestClient;
}

export interface ConnectOptions {
  person: Person;
  mode: "sign-up" | "sign-in";
  /** The company to pick if the server asks. A test that expects no question leaves it out. */
  chooseOrgId?: string;
  client?: TestClient;
  browser?: Browser;
}

/**
 * Connects an app for a person through the whole flow, and returns the tokens. It follows every
 * redirect by hand and fails on anything unexpected, such as an extra page.
 */
export async function connect(options: ConnectOptions): Promise<Connection> {
  const browser = options.browser ?? new Browser();
  const client = options.client ?? (await registerTestClient());
  const authorization = await startAuthorization(browser, client);

  let next = redirectTarget(authorization.response);
  if (next.pathname !== "/sign-in") throw new Error(`Expected the sign-in page, got ${next.pathname}.`);
  const signIn = await browser.get(next);
  if (signIn.status !== 200) throw new Error(`The sign-in page answered ${signIn.status}.`);
  const oauthQuery = formField(await signIn.text(), "oauth_query");

  const { person } = options;
  const form: Record<string, string> =
    options.mode === "sign-up"
      ? { name: person.name, email: person.email, password: person.password, oauth_query: oauthQuery }
      : { email: person.email, password: person.password, oauth_query: oauthQuery };
  let answer = await browser.post(`/${options.mode}`, form);
  next = redirectTarget(answer);

  // The pages the server may show before the app gets its code.
  for (let pages = 0; next.origin === ORIGIN && pages < 4; pages++) {
    const page = await browser.get(next);
    if (page.status !== 200) throw new Error(`${next.pathname} answered ${page.status}.`);
    const html = await page.text();
    const query = formField(html, "oauth_query");
    if (next.pathname === "/choose-company") {
      if (options.chooseOrgId === undefined) throw new Error("The server asked for a company.");
      answer = await browser.post("/choose-company", { organizationId: options.chooseOrgId, oauth_query: query });
    } else if (next.pathname === "/consent") {
      answer = await browser.post("/consent", { accept: "true", oauth_query: query, organizationId: formField(html, "organizationId") });
    } else {
      throw new Error(`Unexpected page ${next.pathname}.`);
    }
    next = redirectTarget(answer);
  }

  const code = codeFrom(next, authorization);
  const tokens = await exchangeCode(authorization, code);
  const claims = decodeClaims(tokens.access_token);
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    userId: String(claims.sub),
    orgId: String(claims.org_id),
    client,
  };
}

/** Checks the return to the app (state and issuer, RFC 9207) and takes the code from it. */
export function codeFrom(target: URL, authorization: Authorization): string {
  const back = `${target.origin}${target.pathname}`;
  if (back !== authorization.redirectUri) throw new Error(`Returned to ${back}, not the app.`);
  if (target.searchParams.get("state") !== authorization.state) throw new Error("The state changed.");
  if (target.searchParams.get("iss") !== ISSUER) throw new Error("The issuer is missing or wrong.");
  const code = target.searchParams.get("code");
  if (code === null) throw new Error(`No code: ${target.searchParams.get("error") ?? "no error either"}.`);
  return code;
}

/** The token endpoint's answer. */
export interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  token_type: string;
  expires_in: number;
  scope?: string;
}

/** Exchanges a code at the token endpoint, with the PKCE verifier and the resource. */
export async function exchangeCode(authorization: Authorization, code: string): Promise<TokenResponse> {
  return tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: authorization.redirectUri,
    client_id: authorization.client.clientId,
    code_verifier: authorization.verifier,
    resource: RESOURCE,
  });
}

/** Swaps a refresh token for a new access token. */
export async function refresh(connection: Connection): Promise<TokenResponse> {
  if (connection.refreshToken === undefined) throw new Error("This connection has no refresh token.");
  return tokenRequest({
    grant_type: "refresh_token",
    refresh_token: connection.refreshToken,
    client_id: connection.client.clientId,
    resource: RESOURCE,
  });
}

async function tokenRequest(form: Record<string, string>): Promise<TokenResponse> {
  const response = await send("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "cf-connecting-ip": freshAddress() },
    body: new URLSearchParams(form).toString(),
  });
  if (!response.ok) throw new Error(`The token request failed: ${response.status} ${await response.text()}`);
  return response.json<TokenResponse>();
}

/** The claims of a JWT, without checking its signature: tests read what the server issued. */
export function decodeClaims(token: string): Record<string, unknown> {
  const payload = token.split(".")[1];
  if (payload === undefined) throw new Error("Not a JWT.");
  const base64 = payload.replaceAll("-", "+").replaceAll("_", "/");
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
}

/** Base64url without padding. */
export function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
