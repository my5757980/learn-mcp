// npm run people:staging and npm run people:production (step 18, specs/step-18-deploy-and-test/
// plan.md, decision 7): made-up people on a deployed environment, for the live isolation check
// (scripts/isolation-live.ts) and the eval gate (scripts/evals.ts).
//
// It drives the real OAuth flow over HTTP, the way an MCP client and its user's browser drive it,
// with the same steps as test/helpers/oauth-flow.ts: a dynamically registered app, sign-up or sign-in
// on the server's own pages, the company choice when it is shown, consent, and a token exchange with
// PKCE. Redirects are followed by hand, so anything unexpected stops it.
//
// `setup` makes three made-up people once and keeps them in the git-ignored live-accounts.<mode>.json:
// - manager: signs up, and so gets a personal company (company A), as its admin;
// - staff: invited into company A by the manager with invite_member, signs up on the invitation page
//   and accepts, so is a member of A (and the admin of a personal company of their own);
// - other: signs up, and so gets company B.
// Their passwords are random and never printed; the script prints only roles and company IDs. CI
// reads the same JSON from the LIVE_ACCOUNTS secret instead of the file.
//
// The other scripts import `loadAccounts`, `signIn` and `mcpClient` from here.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { join, resolve } from "node:path";
import { type DeployedMode, deployedEnvironment } from "../environments.ts";

export type Role = "manager" | "staff" | "other";

/** A made-up person's sign-in. */
export interface LivePerson {
  name: string;
  email: string;
  password: string;
}

/** The made-up people of one environment, and the two companies they make up. */
export interface LiveAccounts {
  origin: string;
  companies: { a: string; b: string };
  people: Record<Role, LivePerson>;
}

/** What a finished sign-in gives: the token, and who and where it is for. */
export interface SignedIn {
  accessToken: string;
  userId: string;
  orgId: string;
}

const STEP = join(import.meta.dirname, "..");
/** The test app's one return address. It is never contacted: the script reads the redirect itself. */
const REDIRECT_URI = "https://live-check.stockroom.test/callback";

/** The git-ignored file that keeps one environment's made-up people. */
export function accountsFile(mode: DeployedMode): string {
  return join(STEP, `live-accounts.${mode}.json`);
}

/** The environment's made-up people, from the LIVE_ACCOUNTS secret (CI) or the git-ignored file. */
export function loadAccounts(mode: DeployedMode): LiveAccounts {
  const file = accountsFile(mode);
  const text = process.env.LIVE_ACCOUNTS?.trim() || (existsSync(file) ? readFileSync(file, "utf8") : "");
  if (text === "") throw new Error(`No made-up people for ${mode}: set LIVE_ACCOUNTS (in CI, the LIVE_ACCOUNTS_${mode.toUpperCase()} secret) or run npm run people:${mode}.`);
  const accounts = JSON.parse(text) as LiveAccounts;
  // A file or secret for one environment must never be used against another.
  if (accounts.origin !== deployedEnvironment(mode).betterAuthUrl) {
    throw new Error(`The made-up people found are for ${accounts.origin}, not ${mode}.`);
  }
  return accounts;
}

/**
 * One page request, sent the way a browser navigation is. Not with fetch: Node's fetch always adds
 * `Sec-Fetch-Mode: cors`, and Better Auth answers such a request with a JSON `{ redirect, url }` instead
 * of the 302 a person's browser gets, so the flow would no longer be the one people go through.
 */
function pageRequest(url: URL, method: string, headers: Headers, body?: string): Promise<Response> {
  return new Promise((resolve, reject) => {
    // A string, not the URL: the Workers and Node URL types differ, and https.request wants Node's.
    const outgoing = httpsRequest(url.href, { method, headers: { ...Object.fromEntries(headers), "User-Agent": "stockroom-live-check/1.0" } }, (incoming) => {
      const chunks: Buffer[] = [];
      incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
      incoming.on("end", () => {
        const answer = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          for (const one of Array.isArray(value) ? value : value === undefined ? [] : [value]) answer.append(name, one);
        }
        const status = incoming.statusCode ?? 0;
        resolve(new Response([204, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers: answer }));
      });
      incoming.on("error", reject);
    });
    outgoing.on("error", reject);
    if (body !== undefined) outgoing.write(body);
    outgoing.end();
  });
}

/** A browser: a cookie jar, sending page requests to one origin and never following a redirect. */
class Browser {
  private readonly cookies = new Map<string, string>();
  readonly origin: string;

  constructor(origin: string) {
    this.origin = origin;
  }

  get(target: string | URL): Promise<Response> {
    return this.send(target, "GET", this.headers());
  }

  /** A form POST from the server's own page, with the Origin header a browser sends. */
  post(target: string | URL, form: Record<string, string>): Promise<Response> {
    const headers = this.headers();
    headers.set("Content-Type", "application/x-www-form-urlencoded");
    headers.set("Origin", this.origin);
    return this.send(target, "POST", headers, new URLSearchParams(form).toString());
  }

  private headers(): Headers {
    const headers = new Headers({ Accept: "text/html" });
    if (this.cookies.size > 0) headers.set("Cookie", [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "));
    return headers;
  }

  private async send(target: string | URL, method: string, headers: Headers, body?: string): Promise<Response> {
    const response = await pageRequest(new URL(target, this.origin), method, headers, body);
    for (const line of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = line.split(";");
      const split = pair.indexOf("=");
      const name = pair.slice(0, split).trim();
      const value = pair.slice(split + 1).trim();
      const cleared = value === "" || attributes.some((attribute) => /^\s*max-age\s*=\s*0\s*$/i.test(attribute));
      if (cleared) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }
}

/** Where a redirect goes, or a stop when the answer isn't one. */
function redirectTarget(response: Response, origin: string, step: string): URL {
  const location = response.headers.get("Location");
  if (response.status < 300 || response.status > 399 || location === null) {
    throw new Error(`Expected a redirect from ${step}, got HTTP ${response.status}.`);
  }
  return new URL(location, origin);
}

/** The value of a form field on a page, unescaped the way a browser reads it. */
function formField(html: string, name: string): string {
  for (const tag of html.match(/<input\b[^>]*>/g) ?? []) {
    if (!tag.includes(`name="${name}"`)) continue;
    const value = /\bvalue="([^"]*)"/.exec(tag)?.[1];
    if (value !== undefined) {
      return value.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
    }
  }
  throw new Error(`The page has no ${name} field.`);
}

/** The claims of a JWT, read without checking the signature: the server issued it to us. */
function claimsOf(token: string): Record<string, unknown> {
  const payload = token.split(".")[1];
  if (payload === undefined) throw new Error("The access token isn't a JWT.");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
}

/**
 * Signs a person up or in through the whole OAuth flow and returns their access token. `chooseOrgId`
 * is the company to pick when the server asks, which it does when the person belongs to more than one.
 */
export async function signIn(
  origin: string,
  person: LivePerson,
  options: { mode?: "sign-in" | "sign-up"; chooseOrgId?: string } = {},
): Promise<SignedIn> {
  const mode = options.mode ?? "sign-in";
  const resource = `${origin}/mcp`;
  const registered = await fetch(`${origin}/api/auth/oauth2/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
      client_name: "Stockroom live check",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  if (!registered.ok) throw new Error(`The app registration failed: HTTP ${registered.status}.`);
  const clientId = ((await registered.json()) as { client_id: string }).client_id;

  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(16).toString("hex");
  const authorize = new URL("/api/auth/oauth2/authorize", origin);
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: "sales sales:write company:admin offline_access",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource,
  }).toString();

  const browser = new Browser(origin);
  let next = redirectTarget(await browser.get(authorize), origin, "the authorization request");
  if (next.pathname !== "/sign-in") throw new Error(`Expected the sign-in page, got ${next.pathname}.`);
  const signInPage = await browser.get(next);
  if (signInPage.status !== 200) throw new Error(`The sign-in page answered HTTP ${signInPage.status}.`);
  const oauthQuery = formField(await signInPage.text(), "oauth_query");
  const form: Record<string, string> =
    mode === "sign-up"
      ? { name: person.name, email: person.email, password: person.password, oauth_query: oauthQuery }
      : { email: person.email, password: person.password, oauth_query: oauthQuery };
  next = redirectTarget(await browser.post(`/${mode}`, form), origin, `/${mode}`);

  // The pages the server may show before the app gets its code.
  for (let pages = 0; next.origin === origin && pages < 4; pages++) {
    const page = await browser.get(next);
    if (page.status !== 200) throw new Error(`${next.pathname} answered HTTP ${page.status}.`);
    const html = await page.text();
    const query = formField(html, "oauth_query");
    let answer: Response;
    if (next.pathname === "/choose-company") {
      if (options.chooseOrgId === undefined) throw new Error("The server asked for a company, and none was given.");
      answer = await browser.post("/choose-company", { organizationId: options.chooseOrgId, oauth_query: query });
    } else if (next.pathname === "/consent") {
      answer = await browser.post("/consent", { accept: "true", oauth_query: query, organizationId: formField(html, "organizationId") });
    } else {
      throw new Error(`Unexpected page ${next.pathname}.`);
    }
    next = redirectTarget(answer, origin, next.pathname);
  }

  if (`${next.origin}${next.pathname}` !== REDIRECT_URI) throw new Error(`Returned to ${next.origin}${next.pathname}, not the app.`);
  if (next.searchParams.get("state") !== state) throw new Error("The state changed on the way back.");
  if (next.searchParams.get("iss") !== `${origin}/api/auth`) throw new Error("The issuer is missing or wrong.");
  const code = next.searchParams.get("code");
  if (code === null) throw new Error(`No code: ${next.searchParams.get("error") ?? "and no error either"}.`);

  const tokenResponse = await fetch(`${origin}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: verifier,
      resource,
    }).toString(),
  });
  if (!tokenResponse.ok) throw new Error(`The token exchange failed: HTTP ${tokenResponse.status}.`);
  const accessToken = ((await tokenResponse.json()) as { access_token: string }).access_token;
  const claims = claimsOf(accessToken);
  return { accessToken, userId: String(claims.sub), orgId: String(claims.org_id) };
}

/** One MCP answer: the HTTP status, and the result or the error. */
export interface McpAnswer {
  status: number;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
}

/** The JSON-RPC messages of a body: one JSON message or a list, or an event stream's data lines. */
function messagesOf(contentType: string, text: string): Record<string, unknown>[] {
  if (text.trim() === "") return [];
  if (contentType.includes("text/event-stream")) {
    return text
      .split(/\r?\n\r?\n/)
      .map((event) =>
        event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n"),
      )
      .filter((data) => data !== "")
      .map((data) => JSON.parse(data) as Record<string, unknown>);
  }
  const parsed = JSON.parse(text) as Record<string, unknown> | Record<string, unknown>[];
  return Array.isArray(parsed) ? parsed : [parsed];
}

/** A plain 2026-07-28 MCP client for one access token, declaring no forms, as a basic client does. */
export function mcpClient(origin: string, token: string) {
  let nextId = 1;
  async function request(method: string, params: Record<string, unknown>): Promise<McpAnswer> {
    const id = nextId++;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": method,
      Authorization: `Bearer ${token}`,
    };
    // tools/call names its tool in a header too, and resources/read its URI, as the spec asks.
    const name = method === "resources/read" ? params.uri : method === "tools/call" ? params.name : undefined;
    if (typeof name === "string") headers["Mcp-Name"] = name;
    const _meta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "step-18-live-check", version: "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {},
    };
    const response = await fetch(`${origin}/mcp`, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta } }),
    });
    const messages = messagesOf(response.headers.get("content-type") ?? "", await response.text());
    const answer = messages.find((message) => message.id === id) ?? messages.find((message) => "error" in message);
    return {
      status: response.status,
      result: answer?.result as Record<string, unknown> | undefined,
      error: answer?.error as McpAnswer["error"],
    };
  }
  const callTool = (name: string, args: Record<string, unknown> = {}) => request("tools/call", { name, arguments: args });
  return {
    request,
    callTool,
    readResource: (uri: string) => request("resources/read", { uri }),
    /**
     * Calls a confirmed tool as a client without forms does (src/security/confirm.ts): the first call
     * changes nothing and returns a sealed confirmation, and the second call, with it, acts.
     */
    async callConfirmed(name: string, args: Record<string, unknown>): Promise<McpAnswer> {
      const first = await callTool(name, args);
      const sealed = sealedConfirmation(first);
      return sealed === undefined ? first : callTool(name, { ...args, confirmation: sealed });
    },
  };
}

/** The sealed confirmation a confirmed tool's first call returns to a client without forms, if any. */
export function sealedConfirmation(answer: McpAnswer): string | undefined {
  const quoted = /confirmation set to ("(?:[^"\\]|\\.)*")/.exec(textOf(answer.result))?.[1];
  return quoted === undefined ? undefined : (JSON.parse(quoted) as string);
}

/** The first text block of a tool result, or "". */
export function textOf(result: Record<string, unknown> | undefined): string {
  const content = result?.content as { type?: string; text?: string }[] | undefined;
  return content?.find((block) => block.type === "text")?.text ?? "";
}

/** A made-up person with a unique address on the reserved .test domain and a random password. */
function newPerson(name: string, role: Role): LivePerson {
  return { name, email: `${role}.${randomBytes(4).toString("hex")}@stockroom.test`, password: `pw-${randomBytes(18).toString("base64url")}` };
}

/** Makes the three made-up people of one environment and keeps them in the git-ignored file. */
async function setup(mode: DeployedMode): Promise<void> {
  const file = accountsFile(mode);
  if (existsSync(file)) {
    console.log(`${file} exists already, so no one new was made. Delete it first to start over.`);
    return;
  }
  const origin = deployedEnvironment(mode).betterAuthUrl;
  const people: Record<Role, LivePerson> = {
    manager: newPerson("Stockroom Manager", "manager"),
    staff: newPerson("Stockroom Staff", "staff"),
    other: newPerson("Other Company Admin", "other"),
  };

  const manager = await signIn(origin, people.manager, { mode: "sign-up" });
  const other = await signIn(origin, people.other, { mode: "sign-up" });
  const accounts: LiveAccounts = { origin, companies: { a: manager.orgId, b: other.orgId }, people };
  // Saved before the invitation, so a failure past this point never loses the two sign-ups.
  writeFileSync(file, `${JSON.stringify(accounts, null, 2)}\n`, { mode: 0o600 });

  // The manager invites the staff member, who signs up on the invitation page and accepts.
  const invited = await mcpClient(origin, manager.accessToken).callConfirmed("invite_member", { email: people.staff.email });
  const link = (invited.result?.structuredContent as { link?: string } | undefined)?.link;
  if (link === undefined) throw new Error(`invite_member gave no link: ${invited.error?.message ?? textOf(invited.result).slice(0, 200)}`);
  const id = new URL(link).searchParams.get("id") ?? "";
  const browser = new Browser(origin);
  const signedUp = await browser.post("/accept-invitation", { action: "sign-up", id, name: people.staff.name, email: people.staff.email, password: people.staff.password });
  if (signedUp.status !== 302) throw new Error(`The invitation page's sign-up answered HTTP ${signedUp.status}.`);
  const accepted = await browser.post("/accept-invitation", { action: "accept", id });
  if (accepted.status !== 200) throw new Error(`Accepting the invitation answered HTTP ${accepted.status}.`);

  const staff = await signIn(origin, people.staff, { chooseOrgId: manager.orgId });
  if (staff.orgId !== manager.orgId) throw new Error("The staff member's token isn't for company A.");
  console.log(`Made three people on ${mode}, kept in ${file} (git-ignored; passwords never printed):`);
  console.log(`- manager: admin of company A (${manager.orgId})`);
  console.log(`- staff: member of company A (${staff.orgId})`);
  console.log(`- other: admin of company B (${other.orgId})`);
  console.log(`Seed both companies next: npm run db:seed:${mode} -- ${manager.orgId}, then the same with ${other.orgId}.`);
}

// Run directly (`node scripts/live-sign-in.ts <staging|production> setup`), not when imported.
if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) {
  const mode = process.argv[2];
  const environment = deployedEnvironment(mode);
  if (process.argv[3] !== "setup") {
    console.error("Usage: node scripts/live-sign-in.ts <staging|production> setup");
    process.exit(1);
  }
  try {
    await setup(mode as DeployedMode);
  } catch (error) {
    console.error(`${environment.workerName}: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
