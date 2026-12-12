import { beforeAll, describe, expect, it } from "vitest";
import { ISSUER, ORIGIN, RESOURCE, send } from "./helpers/oauth-flow";
import { DEFAULT_IDENTITY, addMembership, defaultToken, seedPerson } from "./helpers/seed";
import { alteredToken, foreignToken, serverSignedToken } from "./helpers/tokens";

// /mcp answers only to a valid token for this server, and tells clients where to sign in
// (FR-001, FR-002, SC-001; specs/step-04-auth/contracts/http-and-mcp.md, sections 2 to 4).

const METADATA_URL = `${ORIGIN}/.well-known/oauth-protected-resource/mcp`;
const NO_COMPANY = "This token names no company. Connect the server again.";
const NOT_A_MEMBER =
  "You are not a member of this company any more. Disconnect the Stockroom server and connect it again.";

/** A tools/list request to /mcp, as an MCP client sends it, with an optional Authorization value. */
function callMcp(authorization?: string): Promise<Response> {
  const headers = new Headers({ "Content-Type": "application/json", Accept: "application/json, text/event-stream" });
  if (authorization !== undefined) headers.set("Authorization", authorization);
  return send("/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
}

/** The default person's identity claims, so a refused token differs from a good one in one way. */
const person = { sub: DEFAULT_IDENTITY.userId, org_id: DEFAULT_IDENTITY.orgId };

/** Company data that a refused request must never show: a second member's ID and name. */
const secret = { id: "secret_member", text: "Saleem Secret-Margin" };

beforeAll(async () => {
  await defaultToken(); // seeds the default person, their company and membership
  await seedPerson({ userId: secret.id, orgId: DEFAULT_IDENTITY.orgId, name: secret.text });
});

describe("/mcp without a valid token", () => {
  const presented: [string, () => Promise<string>][] = [
    ["an expired token", () => serverSignedToken({ ...person, iat: now() - 7200, exp: now() - 3600 })],
    ["a malformed token", async () => "not-a-jwt"],
    ["a token altered after it was issued", async () => alteredToken(await serverSignedToken(person))],
    ["a token for another server", () => serverSignedToken({ ...person, aud: "https://other.example/mcp" })],
    ["a token from another sign-in service", () => foreignToken(person)],
  ];

  it("answers no token with 401 and the discovery challenge, without error codes", async () => {
    const response = await callMcp();
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe(
      `Bearer resource_metadata="${METADATA_URL}", scope="sales sales:write company:admin"`,
    );
    await expectChallengeBody(response);
  });

  it.each(presented)("answers %s with 401 invalid_token and the discovery challenge", async (_, make) => {
    const response = await callMcp(`Bearer ${await make()}`);
    expect(response.status).toBe(401);
    const challenge = response.headers.get("WWW-Authenticate") ?? "";
    expect(challenge.startsWith("Bearer ")).toBe(true);
    expect(challenge).toContain(`error="invalid_token"`);
    expect(challenge).toContain(`error_description="`);
    expect(challenge).toContain(`resource_metadata="${METADATA_URL}"`);
    expect(challenge).toContain(`scope="sales sales:write company:admin"`);
    await expectChallengeBody(response);
  });

  it("answers a token without the sales scope with 403 insufficient_scope", async () => {
    const response = await callMcp(`Bearer ${await serverSignedToken({ ...person, scope: "openid profile" })}`);
    expect(response.status).toBe(403);
    expect(response.headers.get("WWW-Authenticate")).toContain(`error="insufficient_scope"`);
    expect(await response.text()).not.toContain(secret.text);
  });

  it.each([
    ["no company", { ...person, org_id: undefined }],
    ["a company ID outside the pattern", { ...person, org_id: "test_org:user:x" }],
    ["a user ID outside the pattern", { ...person, sub: "test user" }],
  ])("answers a token with %s with 401 invalid_token and the contract's description", async (_, claims) => {
    const response = await callMcp(`Bearer ${await serverSignedToken(claims)}`);
    expect(response.status).toBe(401);
    const challenge = response.headers.get("WWW-Authenticate") ?? "";
    expect(challenge).toContain(`error="invalid_token"`);
    expect(challenge).toContain(`error_description="${NO_COMPANY}"`);
    expect(challenge).toContain(`resource_metadata="${METADATA_URL}"`);
    await expectChallengeBody(response);
  });
});

describe("/mcp with a valid token but no current membership", () => {
  it("answers 403 with the contract's JSON-RPC body when the person isn't a member", async () => {
    const token = await serverSignedToken({ sub: "stranger_1", org_id: DEFAULT_IDENTITY.orgId });
    const response = await callMcp(`Bearer ${token}`);
    expect(response.status).toBe(403);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(await response.json()).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32001, message: NOT_A_MEMBER },
    });
  });

  it("answers the same when the stored role is neither member nor admin", async () => {
    const { token } = await seedPerson({ userId: "owner_1", orgId: DEFAULT_IDENTITY.orgId, role: "owner" });
    const response = await callMcp(`Bearer ${token}`);
    expect(response.status).toBe(403);
    expect(((await response.json()) as { error: { code: number } }).error.code).toBe(-32001);
  });

  it("lets the person in again on the next request once they are a member", async () => {
    const token = await serverSignedToken({ sub: "returning_1", org_id: DEFAULT_IDENTITY.orgId });
    await seedPerson({ userId: "returning_1", orgId: "elsewhere" }); // a person, but not in test_org
    expect((await callMcp(`Bearer ${token}`)).status).toBe(403);
    await addMembership("returning_1", DEFAULT_IDENTITY.orgId, "member");
    expect((await callMcp(`Bearer ${token}`)).status).toBe(200);
  });
});

describe("discovery documents", () => {
  it.each(["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"])(
    "serve the protected-resource document at %s",
    async (path) => {
      const response = await send(path);
      expect(response.status).toBe(200);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(await response.json()).toMatchObject({
        resource: RESOURCE,
        authorization_servers: [ISSUER],
        bearer_methods_supported: ["header"],
        // Step 16: the three scopes the tools need (src/security/scopes.ts).
        scopes_supported: ["sales", "sales:write", "company:admin"],
      });
    },
  );

  it.each(["/.well-known/oauth-authorization-server/api/auth", "/.well-known/oauth-authorization-server"])(
    "serve the authorization-server document at %s",
    async (path) => {
      const response = await send(path);
      expect(response.status).toBe(200);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
      const document = (await response.json()) as Record<string, unknown>;
      expect(document.issuer).toBe(ISSUER);
      expect(document.authorization_endpoint).toBe(`${ISSUER}/oauth2/authorize`);
      expect(document.token_endpoint).toBe(`${ISSUER}/oauth2/token`);
      expect(document.registration_endpoint).toBe(`${ISSUER}/oauth2/register`);
      expect(document.client_id_metadata_document_supported).toBe(true);
      expect(document.code_challenge_methods_supported).toContain("S256");
      expect(document.authorization_response_iss_parameter_supported).toBe(true);
      expect(document.scopes_supported).toEqual(expect.arrayContaining(["sales", "offline_access"]));
    },
  );

  it("serves the OpenID configuration at the path-inserted address", async () => {
    const response = await send("/.well-known/openid-configuration/api/auth");
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const document = (await response.json()) as Record<string, unknown>;
    expect(document.issuer).toBe(ISSUER);
    expect(document.jwks_uri).toBe(`${ISSUER}/jwks`);
  });

  it("answers a browser's preflight for discovery and the token endpoint", async () => {
    for (const path of ["/.well-known/oauth-protected-resource/mcp", "/api/auth/oauth2/token"]) {
      const response = await send(path, {
        method: "OPTIONS",
        headers: { Origin: "https://inspector.example", "Access-Control-Request-Method": "POST" },
      });
      expect(response.status).toBe(204);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(response.headers.get("Access-Control-Allow-Credentials")).toBeNull();
    }
  });

  it("gives the session-cookie routes no CORS", async () => {
    const response = await send("/api/auth/get-session", { headers: { Origin: "https://evil.example" } });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("keeps the organization paths it doesn't use turned off", async () => {
    const response = await send("/api/auth/organization/create", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify({ name: "Mine", slug: "mine" }),
    });
    expect(response.status).toBe(404);
  });
});

/** A 401's body: a JSON-RPC error with code -32000, id null, and none of the company's data. */
async function expectChallengeBody(response: Response): Promise<void> {
  expect(response.headers.get("Content-Type")).toContain("application/json");
  const text = await response.text();
  expect(text).not.toContain(secret.id);
  expect(text).not.toContain(secret.text);
  const body = JSON.parse(text) as { jsonrpc: string; id: unknown; error: { code: number } };
  expect(body.jsonrpc).toBe("2.0");
  expect(body.id).toBeNull();
  expect(body.error.code).toBe(-32000);
}

function now(): number {
  return Math.floor(Date.now() / 1000);
}
