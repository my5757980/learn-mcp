import { oauthProviderAuthServerMetadata, oauthProviderOpenIdConfigMetadata } from "@better-auth/oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { env } from "cloudflare:workers";
import { type Auth, createAuth } from "./auth/auth";
import { isCorsPath, preflight, withCors } from "./auth/cors";
import { MCP_CORS, type McpServing, guardMcp, withMcpCors } from "./auth/mcp-guard";
import { servePage } from "./auth/page-routes";
import { PLANS_PATH } from "./billing/links";
import { servePlans } from "./billing/plans-routes";
import { WEBHOOK_PATH } from "./billing/stripe";
import { handleStripeWebhook } from "./billing/webhook";
import { type StoreOf, handleDeadEvents, handleEventBatches } from "./events/consumer";
import { refuseNameMismatch } from "./events/gate";
import { RELAY_CRON } from "./events/queue-names";
import { RELAY_ACTOR, runRelay } from "./events/relay";
import { handleDeadBatches, handleImportBatches } from "./imports/consumer";
import { recordAudit } from "./security/audit";
import { allowedOriginHosts, refuseOrigin } from "./security/origin";
import { refuseMissingScopes } from "./security/scope-gate";
import { createServer } from "./server";
import { queueNames } from "./shared/resource-names";
import { userState } from "./state/user-state-client";
import { refuseWithoutTasks } from "./tasks/gate";
import { GENERATE_TOOL } from "./tasks/names";
import { contextFrom } from "./tenant";

// Step 11: the Durable Object class that cloudflare.config.ts binds as USER_STATE. The runtime finds a
// class only among the Worker's exports, so it is exported here, beside the default handler.
export { UserState } from "./state/user-state";

// Step 20: the Durable Object class that counts each company's usage (COMPANY_USAGE).
export { CompanyUsage } from "./billing/usage";

// Step 13: the Workflow class that cloudflare.config.ts binds as SALES_REPORT, exported for the same reason.
export { SalesReportWorkflow } from "./reports/workflow";

// Created once, when the Worker loads, and reused for every request. That is safe because the
// handler holds no request data: it only checks the request and calls the factory to get a fresh
// McpServer for each one.
//
// Why not create one McpServer here and share it? One Worker serves many requests at the same
// time, and an McpServer can be connected to only one request's transport at a time (the SDK
// refuses a second connection until the first is closed). A shared server would make concurrent
// callers fail or wait, and any state it held would be visible to the next caller. A fresh
// server per request rules both out; test/persistence.test.ts proves it with 20 concurrent saves.
//
// The factory gets the tenant context from authInfo, which only the /mcp guard sets
// (src/auth/mcp-guard.ts). contextFrom throws without one, so no request reaches a tool without a
// verified caller and company.
//
// Step 16: the handler checks Origin too, by default allowing only localhost and a workers.dev host. It
// gets the same list as the check in front of the guard (src/security/origin.ts), so the two agree.
const handler = createMcpHandler((request) => createServer(contextFrom(request.authInfo)), {
  corsOptions: MCP_CORS,
  allowedOriginHostnames: allowedOriginHosts(env.BETTER_AUTH_URL),
});

// Step 14: what the /mcp guard hands a checked request to. A 2026-07-28 call of generate_sales_report
// from a client that didn't declare Tasks gets -32021 here, after the guard's checks and before the
// MCP handler, with the same CORS headers as the guard's own answers (src/tasks/gate.ts). Every
// other request goes on to the handler unchanged. It holds no request data, like the handler.
// The answer logs the tool's own line, because the call never reaches the tool, and
// `cf observability tail` is where a live check sees what each client declared (research R2).
// Step 15: before that, an events request whose Mcp-Name header doesn't repeat its params.name gets
// HTTP 400 and -32020 (src/events/gate.ts), because the SDK checks the header only for its own methods.
// Step 16: first of all, a tools/call whose token lacks the tool's scopes gets HTTP 403 insufficient_scope
// (src/security/scope-gate.ts), and an audit row, without reaching the tool.
const gated: McpServing = {
  async fetch(request, options) {
    const authInfo = options?.authInfo;
    const metadataUrl = new URL("/.well-known/oauth-protected-resource/mcp", authInfo?.resource ?? request.url).toString();
    const scoped = await refuseMissingScopes(request, authInfo, metadataUrl);
    if (scoped !== null) {
      await recordAudit(contextFrom(authInfo), scoped.tool, "insufficient_scope", 0);
      return withMcpCors(scoped.response);
    }
    const mismatch = await refuseNameMismatch(request);
    if (mismatch !== null) {
      const ctx = contextFrom(options?.authInfo);
      console.log(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, method: request.headers.get("Mcp-Method"), outcome: "name_mismatch" }));
      return withMcpCors(mismatch);
    }
    const refused = await refuseWithoutTasks(request);
    if (refused === null) return handler.fetch(request, options);
    const ctx = contextFrom(options?.authInfo);
    console.log(
      JSON.stringify({ org: ctx.orgId, request: ctx.requestId, method: "tools/call", tool: GENERATE_TOOL, tasks_declared: false, outcome: "needs_tasks" }),
    );
    return withMcpCors(refused);
  },
};

/** The shortest BETTER_AUTH_SECRET the server accepts (research R11). */
const MIN_SECRET_LENGTH = 32;

/** The sign-in pages this Worker serves itself, and the page that accepts invitations (step 07). */
const PAGE_PATHS = new Set(["/sign-in", "/sign-up", "/choose-company", "/consent", "/accept-invitation"]);

/** Where clients look for the protected-resource document (RFC 9728), answered by the mcp() plugin. */
const PROTECTED_RESOURCE_PATHS = new Set([
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
]);

/**
 * Where clients look for the authorization-server document. The issuer has a path (/api/auth), so
 * the path-inserted address comes first, as the MCP spec has clients try it first (research R17).
 */
const AUTH_SERVER_PATHS = new Set([
  "/.well-known/oauth-authorization-server/api/auth",
  "/.well-known/oauth-authorization-server",
]);

/** The OpenID configuration, at the path-inserted address. */
const OPENID_CONFIGURATION_PATH = "/.well-known/openid-configuration/api/auth";

/** Where every connection starts. */
const AUTHORIZE_PATH = "/api/auth/oauth2/authorize";

/**
 * Adds `consent` to an authorization request's prompt, so the consent page shows on every
 * connection (FR-005). Better Auth remembers an Allow per app, person and company, and skips the
 * page when the app doesn't ask for it, as ChatGPT doesn't (found in the T085 check). A request with
 * prompt=none is left as it is: it asks for no page at all, and refuseSilentCode answers it. Only GET
 * is changed, because Better Auth's authorize endpoint answers GET only.
 */
function withConsentPrompt(request: Request): Request {
  const url = new URL(request.url);
  const prompts = new Set((url.searchParams.get("prompt") ?? "").split(" ").filter(Boolean));
  if (request.method !== "GET" || prompts.has("none") || prompts.has("consent")) return request;
  prompts.add("consent");
  url.searchParams.set("prompt", [...prompts].join(" "));
  return new Request(url, request);
}

/**
 * A prompt=none request asks for no page, so it can't get the consent page FR-005 asks for before
 * every token. When Better Auth would still answer one with a code, from an Allow it remembers, the
 * server sends consent_required to the same return address instead, which Better Auth has already
 * checked against the app's registered ones. The code is never sent, and expires unused (found in
 * the T093 review).
 */
async function refuseSilentCode(request: Request, response: Response): Promise<Response> {
  const prompts = (new URL(request.url).searchParams.get("prompt") ?? "").split(" ");
  if (!prompts.includes("none")) return response;
  const location = response.headers.get("Location");
  if (location !== null) {
    const target = new URL(location, request.url);
    if (!target.searchParams.has("code")) return response;
    const headers = new Headers(response.headers);
    headers.set("Location", consentRequired(target));
    return new Response(null, { status: response.status, headers });
  }
  // A fetch from a page gets the redirect as JSON instead: { redirect: true, url }.
  if ((response.headers.get("Content-Type") ?? "").includes("application/json")) {
    const body: unknown = await response.clone().json().catch(() => null);
    const url = typeof body === "object" && body !== null && "url" in body ? body.url : undefined;
    if (typeof url === "string" && new URL(url).searchParams.has("code")) {
      return Response.json({ redirect: true, url: consentRequired(new URL(url)) }, { status: response.status });
    }
  }
  return response;
}

/** The return address with consent_required in place of the code, keeping state and iss. */
function consentRequired(target: URL): string {
  const url = new URL(target);
  url.searchParams.delete("code");
  url.searchParams.set("error", "consent_required");
  url.searchParams.set("error_description", "End-User consent is required");
  return url.toString();
}

/**
 * Why the server can't run sign-in yet, or null when it can. Workers set no NODE_ENV, so Better
 * Auth can't tell it runs in production and would fall back to a built-in secret. The server
 * refuses instead (FR-017).
 */
function configurationProblem(env: Env): string | null {
  if (typeof env.BETTER_AUTH_SECRET !== "string" || env.BETTER_AUTH_SECRET.length < MIN_SECRET_LENGTH) {
    return "BETTER_AUTH_SECRET is missing or too short";
  }
  if (typeof env.BETTER_AUTH_URL !== "string" || !URL.canParse(env.BETTER_AUTH_URL)) {
    return "BETTER_AUTH_URL is missing or not a URL";
  }
  return null;
}

/** Step 20: the plans page and the addresses its forms post to (src/billing/plans-routes.ts). */
const isPlansPath = (path: string) => path === PLANS_PATH || path.startsWith(`${PLANS_PATH}/`);

/** True for every path that needs the sign-in service, and so a configured secret. */
function needsSignIn(path: string): boolean {
  return path === "/mcp" || path.startsWith("/api/auth/") || path.startsWith("/.well-known/") || PAGE_PATHS.has(path) || isPlansPath(path);
}

function notFound(): Response {
  return new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

/**
 * The Worker's handlers, typed by name rather than inferred. Step 18: cloudflare.config.ts takes this
 * module's type for its entrypoint, and the generated Env comes from that config, so a type inferred
 * here would depend on itself. Each handler is required, so the tests can call it directly.
 */
interface StockroomWorker {
  fetch(request: Request<unknown, IncomingRequestCfProperties>, env: Env, ctx: ExecutionContext): Promise<Response>;
  queue(batch: MessageBatch, env: Env): Promise<void>;
  scheduled(controller: ScheduledController, env: Env): Promise<void>;
}

const worker: StockroomWorker = {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    // Step 20: Stripe's webhook has no person behind it. Its signature is its whole proof.
    if (path === WEBHOOK_PATH) return handleStripeWebhook(request, env);
    if (!needsSignIn(path)) return notFound();

    const problem = configurationProblem(env);
    if (problem !== null) {
      // One line, and never the value itself.
      console.error(problem);
      return new Response("Server is not configured.", {
        status: 500,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    if (request.method === "OPTIONS" && isCorsPath(path)) return preflight();

    // One sign-in service per request, so nothing stays in memory between requests (R15). It is
    // built only when it is about to be used: building it starts work that must finish inside this
    // request, or the next request that needs that work waits on it forever.
    let auth: Auth | undefined;
    const getAuth = () => (auth ??= createAuth(env));

    // /mcp: a browser's preflight carries no token, so the MCP handler answers it with its CORS
    // headers. Every other request goes through the guard first.
    if (path === "/mcp") {
      if (request.method === "OPTIONS") return handler(request, env, ctx);
      // Step 16: a browser request from a site that isn't allowed is refused before anything else
      // (src/security/origin.ts).
      const badOrigin = refuseOrigin(request, env.BETTER_AUTH_URL);
      if (badOrigin !== null) return withMcpCors(badOrigin);
      return guardMcp(request, env, getAuth(), gated);
    }

    // Discovery documents, readable from any origin.
    if (PROTECTED_RESOURCE_PATHS.has(path)) return withCors(await getAuth().handler(request));
    if (AUTH_SERVER_PATHS.has(path)) return withCors(await oauthProviderAuthServerMetadata(getAuth())(request));
    if (path === OPENID_CONFIGURATION_PATH) {
      return withCors(await oauthProviderOpenIdConfigMetadata(getAuth())(request));
    }

    // Better Auth: sign-in, OAuth (authorize, token, register, consent) and the signing keys.
    if (path.startsWith("/api/auth/")) {
      const response =
        path === AUTHORIZE_PATH
          ? await refuseSilentCode(request, await getAuth().handler(withConsentPrompt(request)))
          : await getAuth().handler(request);
      return isCorsPath(path) ? withCors(response) : response;
    }

    // The sign-in, company, consent and invitation pages.
    if (PAGE_PATHS.has(path)) return (await servePage(request, env, getAuth)) ?? notFound();

    // Step 20: the plans page, where an admin starts paying.
    if (isPlansPath(path)) return (await servePlans(request, env, getAuth)) ?? notFound();

    return notFound();
  },

  // Step 12: this Worker consumes its own order-import queue and its dead-letter queue
  // (contracts/order-import-queue.md). Step 15: and its events queue and that queue's dead-letter
  // queue (specs/step-15-events/contracts/event-delivery.md). Each person's subscriptions are in their
  // own object, named from the message's company and each current member, never from the message's
  // other content. Step 18: the queues' names start with this environment's Worker name (WORKER_NAME).
  async queue(batch, env) {
    const queues = queueNames(env.WORKER_NAME);
    if (batch.queue === queues.orderImports) return handleImportBatches(batch, env);
    if (batch.queue === queues.orderImportsDlq) return handleDeadBatches(batch, env);
    const storeOf: StoreOf = (person) => userState(person, env.USER_STATE);
    if (batch.queue === queues.events) return handleEventBatches(batch, env, storeOf, env.EVENTS);
    if (batch.queue === queues.eventsDlq) return handleDeadEvents(batch, env, storeOf);
    // No other queue is bound to this Worker. Log it and leave the messages to be retried.
    console.error(JSON.stringify({ org: null, request: null, event: "queue.unknown", queue: batch.queue }));
    batch.retryAll();
  },

  // Step 15: the outbox relay, at minute 7 of every hour (the scheduled trigger in cloudflare.config.ts). No person is
  // behind it: it runs as service:outbox-relay (src/events/relay.ts).
  async scheduled(controller, env) {
    if (controller.cron !== RELAY_CRON) {
      console.error(JSON.stringify({ org: null, request: null, actor: RELAY_ACTOR, event: "cron.unknown", cron: controller.cron }));
      return;
    }
    await runRelay(env, env.EVENTS);
  },
};

export default worker satisfies ExportedHandler<Env>;
