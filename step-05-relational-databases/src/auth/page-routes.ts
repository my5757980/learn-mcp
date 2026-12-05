// The routes behind the sign-in and consent pages (research R12;
// specs/step-04-auth/contracts/http-and-mcp.md, section 5).
//
// Better Auth's own endpoints accept only JSON, so a plain HTML form can't post to them. Each
// form posts here instead. The route checks that the form came from this server's own page, turns
// it into JSON, and forwards it to Better Auth through auth.handler, which keeps the rate limiter,
// Better Auth's own origin check and the OAuth hooks in the path. Better Auth answers
// { redirect: true, url } with the next step, and the route turns that into a 302.

import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import type { Auth, AuthEnv } from "./auth";
import { companyForConnection, listMemberships } from "./companies";
import {
  pageResponse,
  redirectResponse,
  renderChooseCompany,
  renderConsent,
  renderMessage,
  renderSignIn,
} from "./pages";

export const WRONG_CREDENTIALS = "The email address or password is wrong.";
export const TOO_MANY_ATTEMPTS = "Too many attempts. Wait a minute and try again.";
export const WRONG_ORIGIN = "This form must be sent from the Stockroom sign-in page.";
export const NO_COMPANY = "Your account doesn't belong to any company, so it can't be connected.";
export const NOT_YOUR_COMPANY = "Choose one of the companies listed here.";

/**
 * Serves one page request, or returns null when no page has this method and path.
 *
 * `auth` builds the sign-in service on first use. A page that never calls it, such as the sign-in
 * page itself or a refused form, never builds it: building starts work (loading the database
 * adapter) that must finish inside the request that started it, or later requests wait on it
 * forever.
 */
export async function servePage(request: Request, env: AuthEnv, auth: () => Auth): Promise<Response | null> {
  const url = new URL(request.url);
  switch (`${request.method} ${url.pathname}`) {
    case "GET /sign-in":
      return showSignIn(url, env);
    case "POST /sign-in":
      return submitCredentials(request, env, auth, "sign-in");
    case "POST /sign-up":
      return submitCredentials(request, env, auth, "sign-up");
    case "GET /choose-company":
      return showChooseCompany(request, url, env, auth);
    case "POST /choose-company":
      return submitChooseCompany(request, env, auth);
    case "GET /consent":
      return showConsent(request, url, env, auth);
    case "POST /consent":
      return submitConsent(request, env, auth);
    default:
      return null;
  }
}

async function showSignIn(url: URL, env: AuthEnv): Promise<Response> {
  const oauthQuery = await verifiedQuery(url.search, env);
  if (oauthQuery === null) return startAgain();
  return pageResponse(renderSignIn({ oauthQuery }));
}

/** POST /sign-in and POST /sign-up: forwarded to Better Auth's email-and-password endpoints. */
async function submitCredentials(request: Request, env: AuthEnv, auth: () => Auth, mode: "sign-in" | "sign-up"): Promise<Response> {
  if (!fromOwnPage(request, env)) return refuse();
  const form = await readForm(request);
  const oauthQuery = form.get("oauth_query") ?? "";
  if (!(await verifyOAuthQueryParams(oauthQuery, env.BETTER_AUTH_SECRET))) return startAgain();

  const email = form.get("email") ?? "";
  const password = form.get("password") ?? "";
  const body =
    mode === "sign-in"
      ? { email, password, oauth_query: oauthQuery }
      : { name: form.get("name") ?? "", email, password, oauth_query: oauthQuery };
  const answer = await forward(request, env, auth(), `/api/auth/${mode}/email`, body);

  if (answer.status === 429) return pageResponse(renderSignIn({ oauthQuery, error: TOO_MANY_ATTEMPTS }), 429);
  if (!answer.ok) {
    // One message for a wrong password and an unknown email address, so the page never says
    // which accounts exist.
    const error = mode === "sign-in" ? WRONG_CREDENTIALS : await signUpProblem(answer);
    return pageResponse(renderSignIn({ oauthQuery, error }), 400);
  }
  return followRedirect(answer);
}

async function showConsent(request: Request, url: URL, env: AuthEnv, getAuth: () => Auth): Promise<Response> {
  const oauthQuery = await verifiedQuery(url.search, env);
  if (oauthQuery === null) return startAgain();
  const auth = getAuth();
  const session = await auth.api.getSession({ headers: request.headers });
  if (session === null) return signInAgain();

  // The signed query names the app and its return address. The signature proves the server wrote
  // them, and the provider already matched the return address to the app's registered ones.
  const query = new URLSearchParams(oauthQuery);
  const clientId = query.get("client_id") ?? "";
  const host = appHost(clientId, query.get("redirect_uri"));
  const appName = (await registeredName(request, env, auth, clientId)) ?? host;

  const company = companyForConnection(
    await listMemberships(env.DB, session.user.id),
    session.session.activeOrganizationId ?? undefined,
  );
  if (company === null) return noCompany();

  return pageResponse(renderConsent({ appName, host, companyName: company.name, oauthQuery }));
}

/**
 * GET /choose-company: the provider sends a person here after sign-in when they belong to more
 * than one company, or to none (src/auth/auth.ts, postLogin).
 */
async function showChooseCompany(request: Request, url: URL, env: AuthEnv, getAuth: () => Auth): Promise<Response> {
  const oauthQuery = await verifiedQuery(url.search, env);
  if (oauthQuery === null) return startAgain();
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (session === null) return signInAgain();
  const companies = await listMemberships(env.DB, session.user.id);
  if (companies.length === 0) return noCompany();
  return pageResponse(renderChooseCompany({ companies, oauthQuery }));
}

/**
 * POST /choose-company: checks that the person belongs to the chosen company, makes it the
 * session's active company, then lets the provider go on to consent. The provider reads the choice
 * back, checks the membership again, and binds the consent and every token to that company.
 */
async function submitChooseCompany(request: Request, env: AuthEnv, getAuth: () => Auth): Promise<Response> {
  if (!fromOwnPage(request, env)) return refuse();
  const form = await readForm(request);
  const oauthQuery = form.get("oauth_query") ?? "";
  if (!(await verifyOAuthQueryParams(oauthQuery, env.BETTER_AUTH_SECRET))) return startAgain();

  const auth = getAuth();
  const session = await auth.api.getSession({ headers: request.headers });
  if (session === null) return signInAgain();
  const companies = await listMemberships(env.DB, session.user.id);
  if (companies.length === 0) return noCompany();
  const chosen = form.get("organizationId") ?? "";
  if (!companies.some((company) => company.orgId === chosen)) {
    return pageResponse(renderChooseCompany({ companies, oauthQuery, error: NOT_YOUR_COMPANY }), 400);
  }

  const active = await forward(request, env, auth, "/api/auth/organization/set-active", { organizationId: chosen });
  if (!active.ok) return couldNotConnect(active.status);
  // Any cookie the session change set goes with the next call, so it sees the new choice.
  const cookies = active.headers.getSetCookie();
  const answer = await forward(request, env, auth, "/api/auth/oauth2/continue", { postLogin: true, oauth_query: oauthQuery }, cookies);
  if (!answer.ok) return couldNotConnect(answer.status);
  return followRedirect(answer, cookies);
}

/** POST /consent: Allow or Deny, forwarded to Better Auth's consent endpoint. */
async function submitConsent(request: Request, env: AuthEnv, auth: () => Auth): Promise<Response> {
  if (!fromOwnPage(request, env)) return refuse();
  const form = await readForm(request);
  const oauthQuery = form.get("oauth_query") ?? "";
  if (!(await verifyOAuthQueryParams(oauthQuery, env.BETTER_AUTH_SECRET))) return startAgain();

  const answer = await forward(request, env, auth(), "/api/auth/oauth2/consent", {
    accept: form.get("accept") === "true",
    oauth_query: oauthQuery,
  });
  if (!answer.ok) return couldNotConnect(answer.status);
  return followRedirect(answer);
}

/** The server's own origin: the only Origin a form post may come from. */
function ownOrigin(env: AuthEnv): string {
  return new URL(env.BETTER_AUTH_URL).origin;
}

/**
 * True when the browser says the form was sent from this server's own page. Browsers set Origin on
 * every form POST, and a page on another site can't change it, so this stops cross-site posts. A
 * POST with no Origin at all is refused too.
 */
function fromOwnPage(request: Request, env: AuthEnv): boolean {
  return request.headers.get("Origin") === ownOrigin(env);
}

function refuse(): Response {
  return pageResponse(renderMessage("Refused", WRONG_ORIGIN), 403);
}

function signInAgain(): Response {
  return pageResponse(renderMessage("Sign in again", "Your sign-in has ended. Start connecting again from the app."), 400);
}

/** For a person who belongs to no company: a message and no form, so the connection stops here. */
function noCompany(): Response {
  return pageResponse(renderMessage("No company", NO_COMPANY), 403);
}

function couldNotConnect(status: number): Response {
  return pageResponse(
    renderMessage("Could not connect", "The connection could not be finished. Start connecting again from the app."),
    status === 429 ? 429 : 400,
  );
}

function startAgain(): Response {
  return pageResponse(
    renderMessage(
      "Start from your app",
      "This page is part of connecting an app to Stockroom, and its link is missing, changed or out of date. Start connecting again from the app.",
    ),
    400,
  );
}

/**
 * The signed part of a page's query string, if its signature is valid and it hasn't expired. The
 * pages are reached by redirects from the provider, which signs the query it passes on. This is
 * how the provider's own client builds it (buildSignedOAuthQuery, which the package doesn't
 * export): sig, ba_param, and every parameter ba_param names.
 */
async function verifiedQuery(search: string, env: AuthEnv): Promise<string | null> {
  const params = new URLSearchParams(search);
  const signedNames = new Set(params.getAll("ba_param"));
  if (!params.has("sig") || signedNames.size === 0) return null;
  const signed = new URLSearchParams();
  for (const [key, value] of params) {
    if (key === "sig" || key === "ba_param" || signedNames.has(key)) signed.append(key, value);
  }
  const query = signed.toString();
  return (await verifyOAuthQueryParams(query, env.BETTER_AUTH_SECRET)) ? query : null;
}

/** The text fields of a form. Anything that isn't a form gives no fields. */
async function readForm(request: Request): Promise<Map<string, string>> {
  const fields = new Map<string, string>();
  try {
    for (const [key, value] of await request.formData()) {
      if (typeof value === "string" && !fields.has(key)) fields.set(key, value);
    }
  } catch {
    // Not a form: every field is missing, and the route answers as for an empty form.
  }
  return fields;
}

/**
 * Sends a form to a Better Auth endpoint as JSON, through auth.handler. It passes on the session
 * cookie, the client address (for the rate limit) and the browser's name, and nothing else.
 * `Accept: application/json` makes the OAuth steps answer { redirect, url } instead of a redirect.
 * `setCookies` are cookies an earlier forward in the same request set; they replace the browser's.
 */
function forward(
  request: Request,
  env: AuthEnv,
  auth: Auth,
  path: string,
  body: unknown,
  setCookies: string[] = [],
): Promise<Response> {
  const origin = ownOrigin(env);
  const headers = new Headers({ "Content-Type": "application/json", Accept: "application/json", Origin: origin });
  for (const name of ["Cookie", "cf-connecting-ip", "User-Agent"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const cookie = withCookies(request.headers.get("Cookie"), setCookies);
  if (cookie !== null) headers.set("Cookie", cookie);
  return auth.handler(new Request(new URL(path, origin), { method: "POST", headers, body: JSON.stringify(body) }));
}

/** A Cookie header with the values of `setCookies` (Set-Cookie headers) put in. */
function withCookies(cookieHeader: string | null, setCookies: string[]): string | null {
  if (setCookies.length === 0) return cookieHeader;
  const jar = new Map<string, string>();
  const take = (pair: string) => {
    const at = pair.indexOf("=");
    if (at > 0) jar.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
  };
  for (const pair of (cookieHeader ?? "").split(";")) take(pair);
  for (const setCookie of setCookies) take(setCookie.split(";")[0] ?? "");
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}

/**
 * Turns Better Auth's { redirect: true, url } into a 302, with the cookies it set (and any set
 * earlier in the same request). The url is one of this server's pages or the app's registered
 * return address, which the provider checked.
 */
async function followRedirect(answer: Response, earlierCookies: string[] = []): Promise<Response> {
  const data = (await answer.json().catch(() => null)) as { redirect?: unknown; url?: unknown } | null;
  const target = data?.redirect === true && typeof data.url === "string" ? safeTarget(data.url) : null;
  if (target === null) {
    return pageResponse(
      renderMessage("Could not connect", "Something went wrong while connecting. Start connecting again from the app."),
      400,
    );
  }
  const response = redirectResponse(target);
  for (const cookie of [...earlierCookies, ...answer.headers.getSetCookie()]) response.headers.append("Set-Cookie", cookie);
  return response;
}

/** A redirect target: a path on this server, or an absolute URL that a browser won't run. */
function safeTarget(url: string): string | null {
  if (url.startsWith("/")) return url.startsWith("//") ? null : url;
  if (!URL.canParse(url)) return null;
  const scheme = new URL(url).protocol;
  return ["javascript:", "data:", "vbscript:", "file:", "blob:"].includes(scheme) ? null : url;
}

/** Messages for a refused account creation. None of them says whether an account exists. */
async function signUpProblem(answer: Response): Promise<string> {
  const data = (await answer.json().catch(() => null)) as { code?: unknown } | null;
  switch (data?.code) {
    case "PASSWORD_TOO_SHORT":
      return "The password must have at least 8 characters.";
    case "PASSWORD_TOO_LONG":
      return "The password is too long.";
    case "INVALID_EMAIL":
      return "Enter a valid email address.";
    default:
      return "This account could not be created. If you already have one, sign in instead.";
  }
}

/**
 * The app's web address as the consent page shows it: the host of its client ID for a client
 * document (an https URL), otherwise the host of its return address.
 */
function appHost(clientId: string, redirectUri: string | null): string {
  if (URL.canParse(clientId)) {
    const url = new URL(clientId);
    if (url.protocol === "https:" && url.host !== "") return url.host;
  }
  if (redirectUri !== null && URL.canParse(redirectUri)) {
    const url = new URL(redirectUri);
    return url.host !== "" ? url.host : url.protocol;
  }
  return "an unknown address";
}

/** The app's registered name, from the provider's public client endpoint, or null. */
async function registeredName(request: Request, env: AuthEnv, auth: Auth, clientId: string): Promise<string | null> {
  const url = new URL("/api/auth/oauth2/public-client", ownOrigin(env));
  url.searchParams.set("client_id", clientId);
  const headers = new Headers({ Accept: "application/json" });
  // The visitor's address goes too, so the rate limit counts this lookup per visitor. Without it,
  // Better Auth puts every visitor in one shared bucket (found in the T058 live check).
  for (const name of ["Cookie", "cf-connecting-ip"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const answer = await auth.handler(new Request(url, { headers }));
  if (!answer.ok) return null;
  const data = (await answer.json().catch(() => null)) as { client_name?: unknown } | null;
  return typeof data?.client_name === "string" && data.client_name.trim() !== "" ? data.client_name : null;
}
