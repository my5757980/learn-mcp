// The guard in front of /mcp (research R4 and R6; specs/step-04-auth/contracts/http-and-mcp.md,
// sections 2 and 3). A request reaches the MCP server only when:
// 1. its access token is valid for this server: signature, issuer, audience <origin>/mcp, expiry,
//    the `azp` claim and the `sales` scope (requireMcpAuth, from @better-auth/mcp)
// 2. the token names a person and a company with safe IDs
// 3. the person is a member or admin of that company right now, read from D1 on this request, so
//    a removal or demotion takes effect on the next call
// It then builds the tenant context once (step 07; research R4): the company and the person from the
// token, that role, the company's tier, a new request ID and the connected app, and hands it to the
// MCP server as authInfo.extra.context. Nothing after this point reads the token again.

import { requireMcpAuth } from "@better-auth/mcp";
import { createResourceServerChallenge } from "@better-auth/oauth-provider";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { APIError } from "better-auth/api";
import { DatabaseUnavailableError } from "../sales/db";
import { type TierEnv, resolveTier } from "../tenancy/tier";
import { type TenantContext, type Tier, isSafeId } from "../tenant";
import { TOOL_SCOPE_SET } from "../security/scopes";
import { type Auth, type AuthEnv, SALES_SCOPE } from "./auth";
import { lookupRole } from "./companies";

export const NO_COMPANY_IN_TOKEN = "This token names no company. Connect the server again.";
export const NOT_A_MEMBER =
  "You are not a member of this company any more. Disconnect the Stockroom server and connect it again.";

/**
 * CORS for /mcp, the Agents wrapper's defaults plus WWW-Authenticate, so a browser-based client
 * (such as the MCP Inspector) can read the challenge on a 401 and start signing in. Tokens travel
 * in the Authorization header, never in cookies, so allowing any origin exposes nothing.
 */
export const MCP_CORS = {
  origin: "*",
  headers: "Content-Type, Accept, Authorization, mcp-session-id, MCP-Protocol-Version, Mcp-Method, Mcp-Name",
  methods: "GET, POST, DELETE, OPTIONS",
  exposeHeaders: "mcp-session-id, WWW-Authenticate",
  maxAge: 86400,
};

/** The MCP handler's per-request entry point (createMcpHandler's `fetch`). */
export interface McpServing {
  fetch(request: Request, options?: { authInfo?: AuthInfo }): Promise<Response>;
}

/** Checks one /mcp request and passes it to the MCP handler, or answers the refusal. */
export async function guardMcp(request: Request, env: AuthEnv & TierEnv, auth: Auth, mcp: McpServing): Promise<Response> {
  const resource = `${env.BETTER_AUTH_URL}/mcp`;
  let served = false;
  const guarded = requireMcpAuth(
    auth,
    async (verified, claims) => {
      const userId = claims.sub;
      const orgId = claims.org_id;
      if (!isSafeId(userId) || !isSafeId(orgId)) return noCompany(resource, verified);

      const role = await lookupRole(env.DB, userId, orgId);
      if (role === null) return notAMember();

      const requestId = crypto.randomUUID();
      const tier = await tierFor(env, { orgId, requestId });
      const clientId = typeof claims.azp === "string" ? claims.azp : "";
      const context: TenantContext = { orgId, userId, role, tier, requestId, clientId };
      served = true;
      return mcp.fetch(verified, {
        authInfo: {
          token: presentedToken(verified),
          clientId,
          scopes: scopeList(claims.scope),
          expiresAt: typeof claims.exp === "number" ? claims.exp : undefined,
          resource: new URL(resource),
          extra: { context },
        },
      });
    },
    // Every request needs `sales`. The 401 challenge names all three scopes (step 16), so a client that
    // connects asks for everything the tools may need, and the scope gate checks each tool's own.
    { resource, requiredScopes: [SALES_SCOPE], challengeScopes: TOOL_SCOPE_SET },
  );
  const response = await guarded(request);
  // The MCP handler adds its own CORS headers. A refusal from the guard gets the same ones.
  return served ? response : withMcpCors(response);
}

/**
 * The company's tier, or "unknown" with a reference when it can't be read. The request still goes
 * on, so sign-in and the tools that only read D1 keep working, and every database call is refused by
 * the router with step 06's retryable message. No database is ever guessed. list_my_companies, which
 * reads D1 but also reports the tier, gives that same message rather than guess one.
 *
 * forTenant has already logged an unreachable shared database, with the company, the request and
 * this reference. Any other failure is logged here, the same way.
 */
async function tierFor(env: TierEnv, scope: { orgId: string; requestId: string }): Promise<Tier> {
  try {
    return await resolveTier(env, scope);
  } catch (error) {
    if (error instanceof DatabaseUnavailableError) return { kind: "unknown", reference: error.reference };
    const reference = crypto.randomUUID();
    console.error(
      JSON.stringify({
        org: scope.orgId,
        request: scope.requestId,
        event: "tier_error",
        ref: reference,
        kind: error instanceof Error ? error.name : typeof error,
      }),
    );
    return { kind: "unknown", reference };
  }
}

/**
 * 401 invalid_token for a valid token that names no company, or an unsafe ID. The challenge is
 * built by the same library function requireMcpAuth uses, so its format matches the other 401s.
 */
function noCompany(resource: string, request: Request): Response {
  const error = new APIError("UNAUTHORIZED", { error: "invalid_token", error_description: NO_COMPANY_IN_TOKEN });
  const challenge = createResourceServerChallenge(error, resource, { challengeScopes: TOOL_SCOPE_SET, request });
  const headers = new Headers(challenge?.headers);
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: NO_COMPANY_IN_TOKEN }, id: null }), {
    status: 401,
    headers,
  });
}

/**
 * 403 for a person who is no longer a member of the token's company, or whose stored role is
 * neither member nor admin. Connecting again can't fix it, so there is no challenge to sign in.
 */
function notAMember(): Response {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: NOT_A_MEMBER } }, { status: 403 });
}

/** The same response with the /mcp CORS headers; step 14's Tasks gate answers with them too. */
export function withMcpCors(response: Response): Response {
  const answer = new Response(response.body, response);
  answer.headers.set("Access-Control-Allow-Origin", MCP_CORS.origin);
  answer.headers.set("Access-Control-Allow-Headers", MCP_CORS.headers);
  answer.headers.set("Access-Control-Allow-Methods", MCP_CORS.methods);
  answer.headers.set("Access-Control-Expose-Headers", MCP_CORS.exposeHeaders);
  answer.headers.set("Access-Control-Max-Age", String(MCP_CORS.maxAge));
  return answer;
}

/** The access token itself, as the client sent it (Bearer, or DPoP for proof-bound tokens). */
function presentedToken(request: Request): string {
  const match = /^(?:Bearer|DPoP)\s+(\S+)$/i.exec(request.headers.get("Authorization") ?? "");
  return match?.[1] ?? "";
}

/** The token's scopes: a space-separated string in these tokens, or a list. */
function scopeList(scope: unknown): string[] {
  if (typeof scope === "string") return scope.split(" ").filter((s) => s !== "");
  if (Array.isArray(scope)) return scope.filter((s): s is string => typeof s === "string");
  return [];
}
