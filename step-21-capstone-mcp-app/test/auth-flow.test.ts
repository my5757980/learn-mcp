import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { connectClient } from "./helpers/mcp-client";
import {
  Browser,
  ISSUER,
  ORIGIN,
  REDIRECT_URI,
  RESOURCE,
  type TestClient,
  connect,
  decodeClaims,
  formField,
  newPerson,
  redirectTarget,
  refresh,
  registerTestClient,
  startAuthorization,
} from "./helpers/oauth-flow";

// Sign-in, consent and the personal company, through the server's own pages, the way an app and its person's browser go
// through them.

const WRONG_CREDENTIALS = "The email address or password is wrong.";
const TOO_MANY = "Too many attempts. Wait a minute and try again.";
const WRONG_ORIGIN = "This form must be sent from the Stockroom sign-in page.";
const CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'";

/** A person's companies and roles, read with SQL. */
async function companiesOf(userId: string) {
  const { results } = await env.DB.prepare(
    `SELECT o.id AS orgId, o.name AS name, o.slug AS slug, m.role AS role
     FROM member m JOIN organization o ON o.id = m.organizationId
     WHERE m.userId = ?1`,
  )
    .bind(userId)
    .all<{ orgId: string; name: string; slug: string; role: string }>();
  return results;
}

/** Starts a fresh authorization and opens the sign-in page it leads to. */
async function openSignIn(browser = new Browser(), client?: TestClient) {
  const authorization = await startAuthorization(browser, client ?? (await registerTestClient()));
  const page = await browser.get(redirectTarget(authorization.response));
  const html = await page.text();
  return { browser, authorization, page, html, oauthQuery: formField(html, "oauth_query") };
}

/** Signs a new person up from a fresh authorization, and stops at the consent page. */
async function signUpToConsent(client?: TestClient, person = newPerson()) {
  const { browser, authorization, oauthQuery } = await openSignIn(new Browser(), client);
  const answer = await browser.post("/sign-up", { ...person, oauth_query: oauthQuery });
  const consentUrl = redirectTarget(answer);
  expect(consentUrl.pathname).toBe("/consent");
  const page = await browser.get(consentUrl);
  return { browser, authorization, person, page, html: await page.text() };
}

describe("connecting through the sign-in pages", () => {
  it("connects a new person end to end, and the token lists the tools on /mcp", async () => {
    const connection = await connect({ person: newPerson(), mode: "sign-up" });
    const claims = decodeClaims(connection.accessToken);
    expect(claims.iss).toBe(ISSUER);
    expect([claims.aud].flat()).toContain(RESOURCE);
    expect(claims.sub).toBe(connection.userId);
    expect(claims.org_id).toBe(connection.orgId);
    expect(String(claims.scope).split(" ")).toEqual(expect.arrayContaining(["inventory:read", "inventory:write", "company:manage"]));

    const client = await connectClient("modern", { token: connection.accessToken });
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toContain("show_stock");
    await client.close();
  });

  it("creates exactly one personal company at sign-up, with the person as its manager, and none at sign-in", async () => {
    const person = newPerson("Bilal Khan");
    const first = await connect({ person, mode: "sign-up" });
    expect(await companiesOf(first.userId)).toEqual([
      { orgId: first.orgId, name: "Bilal Khan's company", slug: `personal-${first.userId}`, role: "manager" },
    ]);

    const second = await connect({ person, mode: "sign-in" });
    expect(second.userId).toBe(first.userId);
    expect(second.orgId).toBe(first.orgId);
    expect(await companiesOf(first.userId)).toHaveLength(1);
  });

  it("keeps the company in a refreshed token", async () => {
    const connection = await connect({ person: newPerson(), mode: "sign-up" });
    const refreshed = await refresh(connection);
    expect(decodeClaims(refreshed.access_token).org_id).toBe(connection.orgId);
  });

  it("repairs a missing personal company on the next connection", async () => {
    const person = newPerson("Repair Case");
    const first = await connect({ person, mode: "sign-up" });
    // As if the sign-up hook had failed after the account was created.
    await env.DB.batch([
      env.DB.prepare("DELETE FROM member WHERE organizationId = ?1").bind(first.orgId),
      env.DB.prepare("DELETE FROM organization WHERE id = ?1").bind(first.orgId),
    ]);

    const again = await connect({ person, mode: "sign-in" });
    const companies = await companiesOf(again.userId);
    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({ orgId: again.orgId, slug: `personal-${again.userId}`, role: "manager" });
  });
});

describe("the sign-in page", () => {
  it("shows one message for a wrong password and for an unknown email address", async () => {
    const person = newPerson();
    await connect({ person, mode: "sign-up" });
    const unknown = `nobody.${crypto.randomUUID().slice(0, 8)}@stockroom.test`;
    for (const email of [person.email, unknown]) {
      const { browser, oauthQuery } = await openSignIn();
      const answer = await browser.post("/sign-in", { email, password: "wrong-password-1", oauth_query: oauthQuery });
      expect(answer.status).toBe(400);
      const html = await answer.text();
      expect(html).toContain(WRONG_CREDENTIALS);
      // The page comes back with the same signed query, so the person can try again.
      expect(formField(html, "oauth_query")).toBe(oauthQuery);
    }
  });

  it("refuses the eleventh sign-in attempt in a minute from one address with 429", async () => {
    const { browser, oauthQuery } = await openSignIn();
    const attempt = () =>
      browser.post("/sign-in", { email: "nobody@stockroom.test", password: "wrong-password-1", oauth_query: oauthQuery });
    for (let count = 1; count <= 10; count++) expect((await attempt()).status).toBe(400);
    const eleventh = await attempt();
    expect(eleventh.status).toBe(429);
    expect(await eleventh.text()).toContain(TOO_MANY);
  });
});

describe("the consent page", () => {
  it("shows the app's name, its web address and the company, all escaped", async () => {
    const client = await registerTestClient({ client_name: "<script>x</script>" });
    const { page, html } = await signUpToConsent(client, newPerson("Sara O'Neil"));
    expect(page.status).toBe(200);
    expect(html).toContain(
      "&lt;script&gt;x&lt;/script&gt; wants to read your company's stock, suppliers and purchase orders, and to record changes to them.",
    );
    expect(html).not.toContain("<script");
    expect(html).toContain("From: client.test");
    expect(html).toContain("Company: Sara O&#39;Neil&#39;s company");
  });

  // The page promises nothing that a tool breaks: it says what staff can do, and what only managers can.
  it("says what the app can do for staff and for managers, and that the history stays", async () => {
    const { html } = await signUpToConsent();
    expect(html).toContain("the app can do what you can do here.");
    expect(html).toContain("Staff can see this company's stock, suppliers and orders, record stock and make orders.");
    expect(html).toContain("Managers can also change products, prices and settings, approve orders, and invite and remove people.");
    expect(html).toContain("What was recorded stays in the history.");
  });

  // Better Auth remembers an Allow per app, person and company, and skips this page when the app doesn't send
  // prompt=consent, as ChatGPT doesn't. This server asks on every connection.
  it("shows the consent page on every connection, even for an app and company already allowed", async () => {
    const client = await registerTestClient();
    const { browser, html } = await signUpToConsent(client);
    const allowed = await browser.post("/consent", {
      accept: "true",
      oauth_query: formField(html, "oauth_query"),
      organizationId: formField(html, "organizationId"),
    });
    expect(redirectTarget(allowed).searchParams.has("code")).toBe(true);

    // The same browser, still signed in, the same app and company, and no prompt=consent.
    const again = await startAuthorization(browser, client);
    expect(redirectTarget(again.response).pathname).toBe("/consent");
  });

  // prompt=none asks for no page, so an earlier Allow must not bring a code without one.
  it("answers prompt=none with consent_required and no code, even after an Allow", async () => {
    const client = await registerTestClient();
    const { browser, html } = await signUpToConsent(client);
    const allowed = await browser.post("/consent", {
      accept: "true",
      oauth_query: formField(html, "oauth_query"),
      organizationId: formField(html, "organizationId"),
    });
    expect(redirectTarget(allowed).searchParams.has("code")).toBe(true);

    const silent = await startAuthorization(browser, client, { prompt: "none" });
    const back = redirectTarget(silent.response);
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT_URI);
    expect(back.searchParams.get("error")).toBe("consent_required");
    expect(back.searchParams.has("code")).toBe(false);
    expect(back.searchParams.get("state")).toBe(silent.state);
  });

  // The page looks the app's name up through Better Auth, and that lookup is rate limited. Without the visitor's
  // address, Better Auth counts every visitor in one shared "no-trusted-ip" bucket, so a busy minute would turn the name
  // into the bare host.
  it("counts the app-name lookup against the visitor's own address, never one shared bucket", async () => {
    const { browser, page } = await signUpToConsent();
    expect(page.status).toBe(200);
    const { results } = await env.DB.prepare(`SELECT key FROM rateLimit WHERE key LIKE ?1`)
      .bind("%|/oauth2/public-client")
      .all<{ key: string }>();
    const keys = results.map((row) => row.key);
    expect(keys).toContain(`${browser.ip}|/oauth2/public-client`);
    expect(keys).not.toContain("no-trusted-ip|/oauth2/public-client");
  });

  it("returns to the app with error=access_denied and no code when the person denies", async () => {
    const { browser, authorization, html } = await signUpToConsent();
    const answer = await browser.post("/consent", { accept: "false", oauth_query: formField(html, "oauth_query") });
    const back = redirectTarget(answer);
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT_URI);
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("state")).toBe(authorization.state);
    expect(back.searchParams.has("code")).toBe(false);
  });
});

describe("refusals", () => {
  it("never redirects to a return address that wasn't registered (0 of 3)", async () => {
    const client = await registerTestClient();
    const unregistered = [
      "https://evil.example/callback", // another host
      "https://client.test/other", // another path
      "https://client.test/callback?x=1", // an added query
    ];
    let redirectedThere = 0;
    for (const redirectUri of unregistered) {
      const { response } = await startAuthorization(new Browser(), client, { redirectUri });
      const target = redirectTarget(response);
      if (target.href.startsWith(redirectUri)) redirectedThere++;
      // The browser stays on this server: its error page, never sign-in.
      expect(`${target.origin}${target.pathname}`).toBe(`${ISSUER}/error`);
      expect(target.searchParams.get("error")).toBe("invalid_redirect");
    }
    expect(redirectedThere).toBe(0);
  });

  it.each(["/sign-in", "/sign-up", "/consent"])(
    "refuses a POST to %s from another site, or with no Origin, with 403",
    async (path) => {
      for (const origin of ["https://evil.example", null]) {
        const answer = await new Browser().post(path, { email: "a@stockroom.test", password: "x", oauth_query: "x" }, origin);
        expect(answer.status).toBe(403);
        expect(await answer.text()).toContain(WRONG_ORIGIN);
      }
    },
  );

  // Referrer-Policy is same-origin, never no-referrer: under no-referrer a real browser sends `Origin: null` on the form
  // post, and the Origin check refuses it. These tests set Origin themselves, so only the header's value shows that.
  it("sends the security headers on every page, with no form-action", async () => {
    const { page: signIn } = await openSignIn();
    const { page: consent } = await signUpToConsent();
    const { browser, oauthQuery } = await openSignIn();
    const wrong = await browser.post("/sign-in", { email: "nobody@stockroom.test", password: "x", oauth_query: oauthQuery });
    const refused = await new Browser().post("/sign-in", {}, "https://evil.example");
    for (const page of [signIn, consent, wrong, refused]) {
      expect(page.headers.get("Content-Security-Policy")).toBe(CSP);
      expect(page.headers.get("X-Frame-Options")).toBe("DENY");
      expect(page.headers.get("Referrer-Policy")).toBe("same-origin");
      expect(page.headers.get("Cache-Control")).toBe("no-store");
      expect(page.headers.get("Content-Type")).toContain("text/html");
    }
  });
});

describe("a server without its secret", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["missing", undefined],
    ["too short", "only-twenty-characters"],
  ])("refuses sign-in and /mcp when the secret is %s", async (_, secret) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { ...env, BETTER_AUTH_SECRET: secret } as unknown as Env;
    for (const path of ["/mcp", "/api/auth/ok", "/sign-in", "/.well-known/oauth-protected-resource/mcp"]) {
      const request = new Request<unknown, IncomingRequestCfProperties>(`${ORIGIN}${path}`);
      const response = await worker.fetch(request, broken, createExecutionContext());
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("Server is not configured.");
    }
    // One line naming the problem, never the value.
    expect(logged).toHaveBeenCalledWith("BETTER_AUTH_SECRET is missing or too short");
  });
});
