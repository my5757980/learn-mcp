import { describe, expect, it, vi } from "vitest";
import { DISABLED_PATHS } from "../src/auth/auth";
import { connectClient } from "./helpers/mcp-client";
import { call } from "./helpers/notes";
import { ISSUER, ORIGIN, RESOURCE, base64Url, connect, newPerson, refresh, send } from "./helpers/oauth-flow";
import { createCompany, seedMembers } from "./helpers/seed";
import { TEST_CLIENT_ID, serverSignedToken } from "./helpers/tokens";

// The security review's findings that code can check (README prompt 8; tasks T046 and T047). The
// review itself, with the evidence for each finding, is in specs/step-04-auth/notes-drafts.md.

/**
 * The provider's API for signed-in people to make and change OAuth apps. Apps register here only
 * with a client ID metadata document or dynamic registration, so the review turned it off.
 */
const CLIENT_MANAGEMENT_PATHS = [
  "/oauth2/create-client",
  "/oauth2/get-client",
  "/oauth2/get-clients",
  "/oauth2/update-client",
  "/oauth2/client/rotate-secret",
  "/oauth2/delete-client",
];

/** The provider's admin API, which only server code may call. It is never reachable over HTTP. */
const SERVER_ONLY_PATHS = ["/admin/oauth2/create-client", "/admin/oauth2/update-client", "/admin/oauth2/resources"];

/** The statuses of a GET and a POST to a Better Auth path, sent from this server's own origin. */
async function statuses(path: string): Promise<number[]> {
  const target = `/api/auth${path}`;
  const get = await send(target, { headers: { Origin: ORIGIN } });
  const post = await send(target, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: "{}",
  });
  return [get.status, post.status];
}

/** One tools/list request to /mcp with this token. */
function listTools(token: string): Promise<Response> {
  return send("/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
}

/** A token with this header and these claims, signed with HMAC-SHA256 under `secret`, or unsigned. */
async function handMadeToken(header: object, claims: object, secret?: Uint8Array): Promise<string> {
  const encode = (value: unknown) => base64Url(new TextEncoder().encode(JSON.stringify(value)));
  const input = `${encode(header)}.${encode(claims)}`;
  if (secret === undefined) return `${input}.`;
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(input));
  return `${input}.${base64Url(new Uint8Array(signature))}`;
}

describe("access tokens", () => {
  it("are refused unsigned, signed with HMAC under the server's public key, or without azp", async () => {
    const company = await createCompany("Token Checks Co");
    const [userId] = await seedMembers(company, [{ name: "Token Admin", role: "admin", joinedAt: new Date().toISOString() }]);
    const person = { sub: userId!, org_id: company };
    // The same person with a real token gets in, so each refusal below is about the token alone.
    expect((await listTools(await serverSignedToken(person))).status).toBe(200);

    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: ISSUER, aud: RESOURCE, azp: TEST_CLIENT_ID, scope: "notes", iat: now, exp: now + 3600, ...person };
    const { keys } = (await (await send("/api/auth/jwks")).json()) as { keys: { kid: string }[] };
    const publicKey = keys[0]!;
    const refused = [
      await handMadeToken({ alg: "none", typ: "JWT" }, claims),
      await handMadeToken({ alg: "HS256", typ: "JWT", kid: publicKey.kid }, claims, new TextEncoder().encode(JSON.stringify(publicKey))),
      await serverSignedToken({ ...person, azp: undefined }),
    ];
    for (const token of refused) {
      const answer = await listTools(token);
      expect(answer.status).toBe(401);
      expect(answer.headers.get("WWW-Authenticate")).toContain('error="invalid_token"');
    }
  });
});

describe("paths this step doesn't use", () => {
  it("turns off the API for making and changing OAuth apps", async () => {
    expect(DISABLED_PATHS).toEqual(expect.arrayContaining(CLIENT_MANAGEMENT_PATHS));
    for (const path of CLIENT_MANAGEMENT_PATHS) expect(await statuses(path), path).toEqual([404, 404]);
  });

  it("answers 404 on every turned-off path and on the server-only admin paths", async () => {
    for (const path of [...DISABLED_PATHS, ...SERVER_ONLY_PATHS]) {
      expect(await statuses(path), path).toEqual([404, 404]);
    }
  });

  it("keeps a turned-off path off when it is spelled differently", async () => {
    for (const path of ["/oauth2/create-client/", "//oauth2/create-client", "/OAuth2/Create-Client", "/oauth2/create-client%2F"]) {
      expect(await statuses(path), path).toEqual([404, 404]);
    }
  });
});

describe("log lines", () => {
  it("never hold a password, an email address or a token", async () => {
    const lines: string[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((arg) => (typeof arg === "string" ? arg : String(JSON.stringify(arg) ?? arg))).join(" "));
      }),
    );
    try {
      // A whole connection, a refresh, a tool call, a broken token and a wrong password.
      const person = newPerson("Log Check");
      const connection = await connect({ person, mode: "sign-up" });
      const refreshed = await refresh(connection);
      const client = await connectClient("modern", { token: connection.accessToken });
      try {
        expect((await call(client, "list_notes")).isError).toBe(false);
      } finally {
        await client.close();
      }
      expect((await listTools(`${connection.accessToken}x`)).status).toBe(401);
      const wrongPassword = `wrong-${crypto.randomUUID()}`;
      const failed = await send("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: ORIGIN },
        body: JSON.stringify({ email: person.email, password: wrongPassword }),
      });
      expect(failed.status).toBe(401);

      // The capture works: Better Auth's warning about the wrong password is there, on its own.
      expect(lines.some((line) => line.includes("Invalid password"))).toBe(true);
      const secrets = [
        person.password,
        wrongPassword,
        person.email,
        connection.accessToken,
        connection.refreshToken,
        refreshed.access_token,
        refreshed.refresh_token,
      ].filter((value): value is string => typeof value === "string" && value !== "");
      expect(secrets.length).toBeGreaterThanOrEqual(6);
      for (const secret of secrets) expect(lines.filter((line) => line.includes(secret))).toEqual([]);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
