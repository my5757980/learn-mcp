// Step 16: the Origin check on /mcp (spec.md US5, FR-009; book lesson 17.8).
//
// A browser adds an Origin header to every request a page sends. The MCP transport spec asks servers to
// refuse an Origin they don't expect, so a page on another site can't use a browser as a stepping stone
// (DNS rebinding). Tokens travel in the Authorization header, never in cookies, so the risk here is
// small, but the check is cheap. The SDK's originValidationResponse lets a request with no Origin
// through: claude.ai and ChatGPT call from their servers and send none.

import { localhostAllowedOrigins, originValidationResponse } from "@modelcontextprotocol/server";

/** The hosts of the browser-based clients that may call /mcp, besides localhost and this server. */
export const CLIENT_ORIGIN_HOSTS = ["claude.ai", "claude.com", "chatgpt.com", "chat.openai.com"] as const;

/** Every allowed Origin host: localhost (the MCP Inspector), this server's own host, and the clients. */
export function allowedOriginHosts(serverUrl: string): string[] {
  return [...localhostAllowedOrigins(), new URL(serverUrl).hostname, ...CLIENT_ORIGIN_HOSTS];
}

/** HTTP 403 for a request from an Origin that isn't allowed, or null when it may go on. */
export function refuseOrigin(request: Request, serverUrl: string): Response | null {
  return originValidationResponse(request, allowedOriginHosts(serverUrl)) ?? null;
}
