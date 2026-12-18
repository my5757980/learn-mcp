// npm run people:staging and people:production: made-up people on a deployed environment, for the sample companies
// (scripts/samples.ts), the live isolation check (scripts/isolation-live.ts) and the evaluation (scripts/evals.ts).
//
// It drives the real OAuth flow over HTTP, the way an MCP client and its user's browser do, with the same steps as
// test/helpers/oauth-flow.ts: a dynamically registered app, sign-up or sign-in on the server's own pages, the company
// choice when it is shown, consent, and a token exchange with PKCE. Redirects are followed by hand, so anything
// unexpected stops it.
//
// `setup` makes three people once and keeps them in the git-ignored live-accounts.<mode>.json:
// - manager: signs up, and so gets a company, company A, as its manager;
// - staff: invited into company A with invite_member, signs up on the invitation page and accepts;
// - other: signs up, and so gets company B.
// Their passwords are random and never printed. CI reads the same JSON from the LIVE_ACCOUNTS secret instead.
//
// The other scripts import `loadAccounts`, `signIn` and `mcpClient` from here.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { join, resolve } from "node:path";
import { type DeployedMode, deployedEnvironment } from "../environments.ts";

export type LiveRole = "manager" | "staff" | "other";

/** A made-up person's sign-in. */
export interface LivePerson {
  name: string;
  email: string;
  password: string;
  /** Their ID, once they have signed up. The sample history is recorded under it. */
  userId: string;
}

/** The made-up people of one environment, and the two companies they are in. */
export interface LiveAccounts {
  origin: string;
  companies: { a: string; b: string };
  people: Record<LiveRole, LivePerson>;
}

/** The two companies' names. What they sell is in db/samples/. */
export const COMPANY_NAMES = { a: "Al-Noor General Store", b: "Gulf Star Hardware" } as const;

/** What a finished sign-in gives: the token, and who and where it is for. */
export interface SignedIn {
  accessToken: string;
  userId: string;
  orgId: string;
}

const PROJECT = join(import.meta.dirname, "..");
/** The test app's one return address. It is never contacted: the script reads the redirect itself. */
const REDIRECT_URI = "https://live-check.stockroom.test/callback";
/** Everything the server has, as claude.ai and ChatGPT ask for it (src/security/scopes.ts). */
const SCOPES = "inventory:read inventory:write company:manage offline_access";

/** The git-ignored file that keeps one environment's made-up people. */
export function accountsFile(mode: DeployedMode): string {
  return join(PROJECT, `live-accounts.${mode}.json`);
}

/** The environment's made-up people, from the LIVE_ACCOUNTS secret (CI) or the git-ignored file. */
export function loadAccounts(mode: DeployedMode): LiveAccounts {
  const file = accountsFile(mode);
  const text = process.env.LIVE_ACCOUNTS?.trim() || (existsSync(file) ? readFileSync(file, "utf8") : "");
  if (text === "") throw new Error(`There are no made-up people for ${mode}: run npm run people:${mode}, or set LIVE_ACCOUNTS in CI.`);
  const accounts = JSON.parse(text) as LiveAccounts;
  // A file or secret for one environment must never be used against another.
  if (accounts.origin !== deployedEnvironment(mode).betterAuthUrl) {
    throw new Error(`The made-up people found are for ${accounts.origin}, not ${mode}.`);
  }
  return accounts;
}

/**
 * One page request, sent the way a browser sends a navigation. Not with fetch: Node's fetch always adds
 * `Sec-Fetch-Mode: cors`, and Better Auth answers that with JSON instead of the redirect a person's browser gets, so it
 * wouldn't be the flow that people go through.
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

/** The app registered on each server in this run. */
const registeredApps = new Map<string, Promise<string>>();

/** The longest wait for the server's limit on app registrations: five a minute from one address. */
const MAX_REGISTRATION_WAIT_SECONDS = 65;

/**
 * Registers the live check as an app once per server and run, and gives every person the same app, as one MCP client
 * serves all its users. A registration for each sign-in would soon meet the server's limit of five a minute. If an
 * earlier run used that up, it waits as long as the server says, once.
 */
function registeredApp(origin: string): Promise<string> {
  let app = registeredApps.get(origin);
  if (!app) {
    app = registerApp(origin);
    registeredApps.set(origin, app);
  }
  return app;
}

async function registerApp(origin: string): Promise<string> {
  for (let attempt = 1; ; attempt++) {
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
    if (registered.ok) return ((await registered.json()) as { client_id: string }).client_id;
    const wait = Number(registered.headers.get("x-retry-after"));
    if (registered.status !== 429 || attempt > 1 || !(wait > 0 && wait <= MAX_REGISTRATION_WAIT_SECONDS)) {
      throw new Error(`The app registration failed: HTTP ${registered.status}.`);
    }
    console.log(`The server allows five app registrations a minute; waiting ${wait} s as it asks.`);
    await new Promise((done) => setTimeout(done, (wait + 1) * 1000));
  }
}

/**
 * Signs a person up or in through the whole OAuth flow and returns their access token. `chooseOrgId` is the company to
 * pick when the server asks, which it does when the person belongs to more than one.
 */
export async function signIn(
  origin: string,
  person: Omit<LivePerson, "userId">,
  options: { mode?: "sign-in" | "sign-up"; chooseOrgId?: string } = {},
): Promise<SignedIn> {
  const mode = options.mode ?? "sign-in";
  const resource = `${origin}/mcp`;
  const clientId = await registeredApp(origin);

  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(16).toString("hex");
  const authorize = new URL("/api/auth/oauth2/authorize", origin);
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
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
    // tools/call names its tool in a header too, and resources/read its address, as the spec asks.
    const name = method === "resources/read" ? params.uri : method === "tools/call" ? params.name : undefined;
    if (typeof name === "string") headers["Mcp-Name"] = name;
    const _meta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "step-21-live-check", version: "1.0.0" },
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
     * Calls a tool that asks for a confirmation, as a client without forms does (src/security/confirm.ts): the first
     * call changes nothing and returns a sealed confirmation, and the second call, with it, acts.
     */
    async callConfirmed(name: string, args: Record<string, unknown>): Promise<McpAnswer> {
      const first = await callTool(name, args);
      const sealed = sealedConfirmation(first);
      return sealed === undefined ? first : callTool(name, { ...args, confirmation: sealed });
    },
  };
}

/** The sealed confirmation that a first call returns to a client without forms, or undefined when it asks for none. */
export function sealedConfirmation(answer: McpAnswer): string | undefined {
  if (answer.result?.isError !== true) return undefined;
  const quoted = /confirmation set to ("(?:[^"\\]|\\.)*")/.exec(textOf(answer.result))?.[1];
  return quoted === undefined ? undefined : (JSON.parse(quoted) as string);
}

/** Every text of a tool result: the answer, then what to do next. */
export function textOf(result: Record<string, unknown> | undefined): string {
  const content = result?.content as { type?: string; text?: string }[] | undefined;
  return (content ?? []).flatMap((block) => (block.type === "text" ? [block.text ?? ""] : [])).join("\n");
}

/** A tool's structured answer, or a stop that says why there is none. */
export function structured<T>(answer: McpAnswer, tool: string): T {
  const value = answer.result?.structuredContent;
  if (answer.result?.isError === true || value === undefined) {
    throw new Error(`${tool} failed: ${answer.error?.message ?? textOf(answer.result).slice(0, 300)}`);
  }
  return value as T;
}

/** A made-up person with a new address on the reserved .test domain and a random password. */
function newPerson(name: string, role: LiveRole): Omit<LivePerson, "userId"> {
  return { name, email: `${role}.${randomBytes(4).toString("hex")}@stockroom.test`, password: `pw-${randomBytes(18).toString("base64url")}` };
}

/** Makes the three made-up people of one environment, names their companies, and keeps them in the git-ignored file. */
async function setup(mode: DeployedMode): Promise<void> {
  const file = accountsFile(mode);
  if (existsSync(file)) {
    console.log(`${file} exists already, so nobody new was made. Delete it first to start over.`);
    return;
  }
  const origin = deployedEnvironment(mode).betterAuthUrl;
  const people = {
    manager: newPerson("Ayesha Khan", "manager"),
    staff: newPerson("Bilal Ahmed", "staff"),
    other: newPerson("Omar Haddad", "other"),
  };

  const manager = await signIn(origin, people.manager, { mode: "sign-up" });
  const other = await signIn(origin, people.other, { mode: "sign-up" });
  const accounts: LiveAccounts = {
    origin,
    companies: { a: manager.orgId, b: other.orgId },
    people: {
      manager: { ...people.manager, userId: manager.userId },
      staff: { ...people.staff, userId: "" },
      other: { ...people.other, userId: other.userId },
    },
  };
  const save = () => writeFileSync(file, `${JSON.stringify(accounts, null, 2)}\n`, { mode: 0o600 });
  // Saved before the invitation, so that a failure after this point never loses the two sign-ups.
  save();

  // The manager invites the staff member, who signs up on the invitation page and accepts.
  const managerClient = mcpClient(origin, manager.accessToken);
  const invited = await managerClient.callConfirmed("invite_member", { email: people.staff.email });
  const { link } = structured<{ link: string }>(invited, "invite_member");
  const id = new URL(link).searchParams.get("id") ?? "";
  const browser = new Browser(origin);
  const signedUp = await browser.post("/accept-invitation", { action: "sign-up", id, ...people.staff });
  if (signedUp.status !== 302) throw new Error(`The invitation page's sign-up answered HTTP ${signedUp.status}.`);
  const accepted = await browser.post("/accept-invitation", { action: "accept", id });
  if (accepted.status !== 200) throw new Error(`Accepting the invitation answered HTTP ${accepted.status}.`);
  const staff = await signIn(origin, people.staff, { chooseOrgId: manager.orgId });
  if (staff.orgId !== manager.orgId) throw new Error("The staff member's token isn't for company A.");
  accounts.people.staff.userId = staff.userId;
  save();

  // Each manager names their own company.
  structured(await managerClient.callConfirmed("update_company_settings", { company_name: COMPANY_NAMES.a }), "update_company_settings");
  structured(await mcpClient(origin, other.accessToken).callConfirmed("update_company_settings", { company_name: COMPANY_NAMES.b }), "update_company_settings");

  console.log(`Made three people on ${mode}, kept in ${file} (git-ignored; passwords are never printed):`);
  console.log(`- manager and staff of company A, ${COMPANY_NAMES.a}`);
  console.log(`- manager of company B, ${COMPANY_NAMES.b}`);
  console.log(`Fill both companies next: npm run db:samples:${mode}.`);
}

// Run directly (`node scripts/live-sign-in.ts staging setup`), not when imported.
if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) {
  const mode = process.argv[2];
  const environment = deployedEnvironment(mode);
  if (process.argv[3] !== "setup") {
    console.error("Usage: node scripts/live-sign-in.ts staging setup");
    process.exit(1);
  }
  try {
    await setup(mode as DeployedMode);
  } catch (error) {
    console.error(`${environment.workerName}: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
