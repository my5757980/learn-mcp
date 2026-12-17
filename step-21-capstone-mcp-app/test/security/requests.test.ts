import { exports } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DISABLED_PATHS } from "../../src/auth/auth";
import { auditRows } from "../helpers/logs";
import { callOnce } from "../helpers/mcp-client";
import { ISSUER, ORIGIN, RESOURCE, base64Url, send } from "../helpers/oauth-flow";
import { rawClient } from "../helpers/raw-client";
import { SCOPES } from "../helpers/scopes";
import { type Shop, callerFor, closeCallers, newShop, refusal } from "../helpers/shop";
import { TEST_CLIENT_ID, serverSignedToken } from "../helpers/tokens";

// What is turned away at the door: tokens this server didn't sign, pages on other sites, input that no tool takes, and
// the parts of the sign-in service that this server doesn't use. test/auth-unauthorized.test.ts has the rest of the
// token checks: no token, an expired one, and one made for another server.

let shop: Shop;
beforeAll(async () => {
  shop = await newShop();
});
afterAll(closeCallers);

describe("access tokens", () => {
  /** A token with this header and these claims, signed with HMAC-SHA256 under `secret`, or not signed at all. */
  async function handMade(header: object, claims: object, secret?: Uint8Array<ArrayBuffer>): Promise<string> {
    const encode = (value: unknown) => base64Url(new TextEncoder().encode(JSON.stringify(value)));
    const input = `${encode(header)}.${encode(claims)}`;
    if (secret === undefined) return `${input}.`;
    const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return `${input}.${base64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(input))))}`;
  }

  it("are refused unsigned, signed under the server's public key, or naming no app", async () => {
    const person = { sub: shop.staff.identity.userId, org_id: shop.orgId };
    // The same person gets in with a real token, so each refusal below is about the token alone.
    expect((await rawClient(await serverSignedToken(person)).request("tools/list")).status).toBe(200);

    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: ISSUER, aud: RESOURCE, azp: TEST_CLIENT_ID, scope: SCOPES, iat: now, exp: now + 3600, ...person };
    const { keys } = (await (await send("/api/auth/jwks")).json()) as { keys: { kid: string }[] };
    const publicKey = keys[0]!;
    for (const token of [
      await handMade({ alg: "none", typ: "JWT" }, claims),
      await handMade({ alg: "HS256", typ: "JWT", kid: publicKey.kid }, claims, new TextEncoder().encode(JSON.stringify(publicKey))),
      await serverSignedToken({ ...person, azp: undefined }),
    ]) {
      const refused = await rawClient(token).request("tools/list");
      expect(refused.status).toBe(401);
      expect(refused.headers.get("WWW-Authenticate")).toContain('error="invalid_token"');
    }
  });
});

describe("the Origin check", () => {
  /** tools/list as a browser sends it from a page on `origin`, or as a server sends it, with no Origin. */
  async function listFrom(origin: string | null): Promise<number> {
    const built = rawClient(shop.staff.token).build("tools/list");
    const headers = new Headers(built.headers);
    if (origin !== null) headers.set("Origin", origin);
    return (await exports.default.fetch(new Request(built, { headers }))).status;
  }

  it("refuses a page on another site, and lets the clients' own sites and servers in", async () => {
    for (const origin of ["https://attacker.example", "https://claude.ai.attacker.example", "null"]) expect(await listFrom(origin), origin).toBe(403);
    for (const origin of ["https://claude.ai", "https://chatgpt.com", null]) expect(await listFrom(origin), String(origin)).toBe(200);
  });
});

describe("input that is too long or not what a tool takes", () => {
  it("never reaches a tool, so nothing runs and nothing is recorded", async () => {
    const manager = await callerFor(shop.manager, callOnce);
    const line = { product: "RICE", counted: 1 };
    for (const [tool, args] of [
      ["remove_member", { email: `${"a".repeat(5_000)}@example.com` }],
      ["remove_member", { email: "not an email" }],
      ["approve_purchase_order", { order_number: 1, confirmation: `v1.${"a".repeat(2_000)}` }],
      ["approve_purchase_order", { order_number: "1; DROP TABLE products" }],
      ["create_purchase_order", { supplier: "1", lines: [] }],
      ["record_stock_count", { lines: Array.from({ length: 101 }, () => line) }],
      ["add_supplier", { name: "x".repeat(81) }],
      ["show_inventory_dashboard", { parts: ["everything"] }],
    ] as const) {
      refusal(await manager(tool, args));
    }
    expect(await auditRows(shop.orgId, shop.manager.identity.userId)).toEqual([]);
  });
});

describe("the sign-in service's other paths", () => {
  /** The provider's API to make and change OAuth apps. Apps register here with a document or dynamically, never so. */
  const APP_MANAGEMENT = [
    "/oauth2/create-client",
    "/oauth2/get-client",
    "/oauth2/get-clients",
    "/oauth2/update-client",
    "/oauth2/client/rotate-secret",
    "/oauth2/delete-client",
  ];
  /** The provider's admin API, which only server code may call. */
  const SERVER_ONLY = ["/admin/oauth2/create-client", "/admin/oauth2/update-client", "/admin/oauth2/resources"];

  /** The statuses of a GET and a POST to one of its paths, sent from this server's own pages. */
  async function statuses(path: string): Promise<number[]> {
    const target = `/api/auth${path}`;
    const get = await send(target, { headers: { Origin: ORIGIN } });
    const post = await send(target, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: "{}" });
    return [get.status, post.status];
  }

  it("are turned off: nobody can make or change an app, or reach the admin API", async () => {
    expect(DISABLED_PATHS).toEqual(expect.arrayContaining(APP_MANAGEMENT));
    for (const path of [...DISABLED_PATHS, ...SERVER_ONLY]) expect(await statuses(path), path).toEqual([404, 404]);
  });

  it("stay off when they are spelled another way", async () => {
    for (const path of ["/oauth2/create-client/", "//oauth2/create-client", "/OAuth2/Create-Client", "/oauth2/create-client%2F"]) {
      expect(await statuses(path), path).toEqual([404, 404]);
    }
  });
});
