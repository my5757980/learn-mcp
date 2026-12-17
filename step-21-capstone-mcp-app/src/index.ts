// The Worker's front door: which address goes where, and what is checked before anything else runs. And its back door:
// the queues whose messages it works through.

import { oauthProviderAuthServerMetadata, oauthProviderOpenIdConfigMetadata } from "@better-auth/oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { env } from "cloudflare:workers";
import { refuseSilentCode, withConsentPrompt } from "./auth/always-ask";
import { type Auth, createAuth } from "./auth/auth";
import { isCorsPath, preflight, withCors } from "./auth/cors";
import { MCP_CORS, type McpServing, guardMcp, withMcpCors } from "./auth/mcp-guard";
import { servePage } from "./auth/page-routes";
import { handleDeadPieces, handlePieces } from "./imports/consumer";
import { recordAudit } from "./security/audit";
import { allowedOriginHosts, refuseOrigin } from "./security/origin";
import { refuseMissingScopes } from "./security/scope-gate";
import { createServer } from "./server";
import { queueNames } from "./shared/resource-names";
import { contextFrom } from "./tenant";

// Created once, when the Worker loads, and reused for every request. That is safe because the handler holds no
// request data: it only checks the request and calls the factory, which builds a fresh McpServer for each one. One
// shared McpServer would mix callers, because a Worker serves many requests at the same time.
//
// The factory gets the tenant context from authInfo, which only the /mcp guard sets (src/auth/mcp-guard.ts).
// contextFrom throws without one, so no request reaches a tool without a verified caller and company.
const handler = createMcpHandler((request) => createServer(contextFrom(request.authInfo)), {
  corsOptions: MCP_CORS,
  allowedOriginHostnames: allowedOriginHosts(env.BETTER_AUTH_URL),
});

/**
 * What the /mcp guard hands a checked request to. A tools/call whose token lacks the tool's scopes is refused here,
 * with an audit row, and never reaches the tool (src/security/scope-gate.ts). Everything else goes on to the handler.
 */
const gated: McpServing = {
  async fetch(request, options) {
    const authInfo = options?.authInfo;
    const metadataUrl = new URL("/.well-known/oauth-protected-resource/mcp", authInfo?.resource ?? request.url).toString();
    const refused = await refuseMissingScopes(request, authInfo, metadataUrl);
    if (refused === null) return handler.fetch(request, options);
    await recordAudit(contextFrom(authInfo), refused.tool, "insufficient_scope", 0);
    return withMcpCors(refused.response);
  },
};

/** The shortest BETTER_AUTH_SECRET the server accepts. */
const MIN_SECRET_LENGTH = 32;

/** The pages this Worker serves itself. */
const PAGE_PATHS = new Set(["/sign-in", "/sign-up", "/choose-company", "/consent", "/accept-invitation"]);

/** Where clients look for the protected-resource document (RFC 9728), answered by Better Auth's mcp() plugin. */
const PROTECTED_RESOURCE_PATHS = new Set([
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
]);

/**
 * Where clients look for the authorization-server document. The issuer has a path (/api/auth), so the address with the
 * path in it comes first, as the MCP spec has clients try it first.
 */
const AUTH_SERVER_PATHS = new Set([
  "/.well-known/oauth-authorization-server/api/auth",
  "/.well-known/oauth-authorization-server",
]);

/** The OpenID configuration, at the address with the issuer's path in it. */
const OPENID_CONFIGURATION_PATH = "/.well-known/openid-configuration/api/auth";

/** Where every connection starts. */
const AUTHORIZE_PATH = "/api/auth/oauth2/authorize";

/**
 * Why the server can't run sign-in yet, or null when it can. Workers set no NODE_ENV, so Better Auth can't tell it
 * runs in production and would fall back to a built-in secret. The server refuses instead.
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

/** True for every path this server answers. All of them need the sign-in service, and so a configured secret. */
function isServed(path: string): boolean {
  return path === "/mcp" || path.startsWith("/api/auth/") || path.startsWith("/.well-known/") || PAGE_PATHS.has(path);
}

function textResponse(text: string, status: number): Response {
  return new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

const notFound = () => textResponse("Not Found", 404);

/**
 * The Worker's handlers, typed by name rather than inferred: cloudflare.config.ts takes this module's type for its
 * entrypoint, and the generated Env comes from that config, so a type inferred here would depend on itself. Each
 * handler is required, so the tests can call it directly.
 */
interface InventoryWorker {
  fetch(request: Request<unknown, IncomingRequestCfProperties>, env: Env, ctx: ExecutionContext): Promise<Response>;
  queue(batch: MessageBatch, env: Env): Promise<void>;
}

const worker: InventoryWorker = {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (!isServed(path)) return notFound();

    const problem = configurationProblem(env);
    if (problem !== null) {
      // One line, and never the value itself.
      console.error(problem);
      return textResponse("Server is not configured.", 500);
    }

    if (request.method === "OPTIONS" && isCorsPath(path)) return preflight();

    // One sign-in service per request, so nothing stays in memory between requests. It is built only when it is about
    // to be used: building it starts work that must finish inside this request, or the next request that needs that
    // work waits on it forever.
    let auth: Auth | undefined;
    const getAuth = () => (auth ??= createAuth(env));

    if (path === "/mcp") {
      // A browser's preflight carries no token, so the MCP handler answers it with its CORS headers.
      if (request.method === "OPTIONS") return handler(request, env, ctx);
      // A browser request from a site that isn't allowed is refused before anything else (src/security/origin.ts).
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

    if (PAGE_PATHS.has(path)) return (await servePage(request, env, getAuth)) ?? notFound();
    return notFound();
  },

  // The pieces of imports, and the ones that failed on every try.
  async queue(batch, env) {
    const queues = queueNames(env.WORKER_NAME);
    if (batch.queue === queues.imports) return handlePieces(batch, env);
    if (batch.queue === queues.importsDlq) return handleDeadPieces(batch);
    // Thrown, so that the messages stay on their queue. This Worker consumes no other one.
    throw new Error("Messages came from a queue that this Worker doesn't know.");
  },
};

export default worker satisfies ExportedHandler<Env>;
