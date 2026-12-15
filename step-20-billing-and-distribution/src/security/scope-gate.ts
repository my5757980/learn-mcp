// Step 16: the per-tool scope check, in front of the MCP handler (spec.md US2, FR-001; plan.md, decision 1).
//
// What the SDK's requireScopes checks: that the token's scopes (authInfo.scopes, set by the /mcp guard
// from the verified token) include every scope the tool's row in src/security/scopes.ts names. Nothing
// more: it doesn't know who the person is, which company the token is for, or what role they have.
// That is left to us: the guard reads the membership and role from D1 on every request, and each tool
// refuses an action the role doesn't allow (needsAdmin in src/tools/results.ts). The gate answers with
// the SDK's bearerAuthChallengeResponse: HTTP 403, `WWW-Authenticate: Bearer error="insufficient_scope"`,
// the scopes to ask for, and where the protected-resource document is, so a client can ask the person
// again (step-up) instead of failing.

import {
  type AuthInfo,
  type JSONRPCRequest,
  OAuthError,
  OAuthErrorCode,
  bearerAuthChallengeResponse,
  requireScopes,
} from "@modelcontextprotocol/server";
import { TOOL_SCOPES, scopesFor } from "./scopes";

/** A tools/call that the token's scopes don't cover: the tool, the scopes to ask for and the answer. */
export interface ScopeRefusal {
  tool: string;
  scopes: readonly string[];
  response: Response;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The JSON-RPC message and tool of a tools/call, read from a copy of the body; undefined for anything else. */
async function toolCall(request: Request): Promise<{ message: JSONRPCRequest; tool: string } | undefined> {
  if (request.method !== "POST") return undefined;
  let message: unknown;
  try {
    message = await request.clone().json();
  } catch {
    // Not JSON: the MCP handler answers it with its own parse error.
    return undefined;
  }
  if (!isObject(message) || message.method !== "tools/call" || !isObject(message.params)) return undefined;
  const tool = message.params.name;
  if (typeof tool !== "string") return undefined;
  // The SDK checks the rest of the message's shape; requireScopes reads only its method and params.
  return { message: message as JSONRPCRequest, tool };
}

/**
 * The refusal for a tools/call whose token lacks the tool's scopes, or null when the call may go on
 * (any other method, or a token with the scopes). `resourceMetadataUrl` is this server's
 * protected-resource document, which the challenge names.
 */
export async function refuseMissingScopes(
  request: Request,
  authInfo: AuthInfo | undefined,
  resourceMetadataUrl: string,
): Promise<ScopeRefusal | null> {
  const call = await toolCall(request);
  // No authInfo means the guard didn't run, which can't happen on /mcp; requireScopes leaves that case
  // to the authentication gate too.
  if (call === undefined || authInfo === undefined) return null;
  const needed = scopesFor(call.tool);
  const challenge = await requireScopes(...needed)({ request: call.message, authInfo });
  if (challenge === undefined) return null;
  // A name that isn't one of the tools is called unknown_tool: no text the caller made up goes into the
  // challenge header or the log.
  const tool = Object.hasOwn(TOOL_SCOPES, call.tool) ? call.tool : "unknown_tool";
  const description =
    challenge.errorDescription ??
    `${tool} needs the scopes ${needed.join(", ")}, and this connection wasn't given all of them. Connect the server again and allow them.`;
  return {
    tool,
    scopes: challenge.scopes,
    response: bearerAuthChallengeResponse(new OAuthError(OAuthErrorCode.InsufficientScope, description), {
      requiredScopes: [...challenge.scopes],
      resourceMetadataUrl,
    }),
  };
}
