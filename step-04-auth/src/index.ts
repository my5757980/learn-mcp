import { oauthProviderAuthServerMetadata, oauthProviderOpenIdConfigMetadata } from "@better-auth/oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { type Auth, createAuth } from "./auth/auth";
import { isCorsPath, preflight, withCors } from "./auth/cors";
import { MCP_CORS, guardMcp } from "./auth/mcp-guard";
import { servePage } from "./auth/page-routes";
import { createServer } from "./server";
import { identityFrom } from "./tenant";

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
// The factory gets the caller from authInfo, which only the /mcp guard sets (src/auth/mcp-guard.ts).
// identityFrom throws without one, so no request reaches a tool without a verified caller.
const handler = createMcpHandler((ctx) => createServer(identityFrom(ctx.authInfo)), { corsOptions: MCP_CORS });

/** The shortest BETTER_AUTH_SECRET the server accepts (research R11). */
const MIN_SECRET_LENGTH = 32;

/** The sign-in pages this Worker serves itself. */
const PAGE_PATHS = new Set(["/sign-in", "/sign-up", "/choose-company", "/consent"]);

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

/** True for every path that needs the sign-in service, and so a configured secret. */
function needsSignIn(path: string): boolean {
  return path === "/mcp" || path.startsWith("/api/auth/") || path.startsWith("/.well-known/") || PAGE_PATHS.has(path);
}

function notFound(): Response {
  return new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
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
      return guardMcp(request, env, getAuth(), handler);
    }

    // Discovery documents, readable from any origin.
    if (PROTECTED_RESOURCE_PATHS.has(path)) return withCors(await getAuth().handler(request));
    if (AUTH_SERVER_PATHS.has(path)) return withCors(await oauthProviderAuthServerMetadata(getAuth())(request));
    if (path === OPENID_CONFIGURATION_PATH) {
      return withCors(await oauthProviderOpenIdConfigMetadata(getAuth())(request));
    }

    // Better Auth: sign-in, OAuth (authorize, token, register, consent) and the signing keys.
    if (path.startsWith("/api/auth/")) {
      const response = await getAuth().handler(request);
      return isCorsPath(path) ? withCors(response) : response;
    }

    // The sign-in and consent pages.
    if (PAGE_PATHS.has(path)) return (await servePage(request, env, getAuth)) ?? notFound();

    return notFound();
  },
} satisfies ExportedHandler<Env>;
