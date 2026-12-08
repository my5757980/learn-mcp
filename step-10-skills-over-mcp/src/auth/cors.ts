// Cross-origin access, kept as narrow as possible (specs/step-04-auth/research.md, R13).
//
// Browser-based MCP clients, such as the MCP Inspector, read the discovery documents and call the
// token, registration and key endpoints from another origin, so those answers carry
// `Access-Control-Allow-Origin: *`. Nothing else does: the sign-in pages and the other
// /api/auth routes use the session cookie, and no other site may read their answers. Credentials
// are never allowed cross-origin. /mcp keeps the Agents wrapper's own CORS and origin checks.

const CORS_AUTH_PATHS = new Set(["/api/auth/oauth2/token", "/api/auth/oauth2/register", "/api/auth/jwks"]);

/** True for the paths whose answers other origins may read. */
export function isCorsPath(pathname: string): boolean {
  return pathname.startsWith("/.well-known/") || CORS_AUTH_PATHS.has(pathname);
}

/** Returns a copy of `response` that any origin may read, without credentials. */
export function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.delete("Access-Control-Allow-Credentials");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** The answer to a browser's preflight (OPTIONS) request for one of those paths. */
export function preflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, dpop",
      "Access-Control-Max-Age": "86400",
    },
  });
}
