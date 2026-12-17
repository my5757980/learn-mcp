import { env } from "cloudflare:workers";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { READ_SCOPE } from "../../src/security/scopes";
import { type Logs, watchLogs } from "../helpers/logs";
import { call, callOnce, confirmationIn, connectClient } from "../helpers/mcp-client";
import { ORIGIN, connect, newPerson, refresh, send } from "../helpers/oauth-flow";
import { rawClient } from "../helpers/raw-client";
import { callerFor, closeCallers, data, newShop, refusal } from "../helpers/shop";
import { serverSignedToken } from "../helpers/tokens";

// Passwords, tokens and keys stay where they belong: in no log line, and in no answer.

let logs: Logs;
beforeEach(() => {
  logs = watchLogs();
});
afterEach(() => logs.restore());
afterAll(closeCallers);

describe("the log", () => {
  it("holds no password, email or token of a whole connection, not even when something goes wrong", async () => {
    // Sign-up, consent, the tokens, a refresh, a tool call, a broken token and a wrong password.
    const person = newPerson("Log Check");
    const connection = await connect({ person, mode: "sign-up" });
    const refreshed = await refresh(connection);
    const client = await connectClient("modern", { token: connection.accessToken });
    try {
      data(await call(client, "list_company_members"));
    } finally {
      await client.close();
    }
    expect((await rawClient(`${connection.accessToken}x`).request("tools/list")).status).toBe(401);
    const wrongPassword = `wrong-${crypto.randomUUID()}`;
    const failed = await send("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify({ email: person.email, password: wrongPassword }),
    });
    expect(failed.status).toBe(401);

    // The log was really being read: the sign-in service's own warning about the password is there.
    expect(logs.text()).toContain("Invalid password");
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
    for (const secret of secrets) expect(logs.text()).not.toContain(secret);
  });
});

describe("answers and log lines about a confirmation", () => {
  it("hold neither the key that seals it nor anybody's token, also when it is refused", async () => {
    const shop = await newShop();
    const manager = await callerFor(shop.manager, callOnce);
    const args = { email: `${shop.staff.identity.userId}@stockroom.test` };
    const asked = await manager("remove_member", args);
    const confirmation = confirmationIn(asked);
    const tampered = await manager("remove_member", { ...args, confirmation: `${confirmation}x` });
    refusal(tampered);
    const done = await manager("remove_member", { ...args, confirmation });
    data(done);
    const narrow = await serverSignedToken({ sub: shop.manager.identity.userId, org_id: shop.orgId, scope: READ_SCOPE });
    const refused = await rawClient(narrow).callTool("remove_member", args);
    expect(refused.status).toBe(403);

    expect(logs.lines().some((line) => line.event === "confirmation.refused")).toBe(true);
    const seen = [logs.text(), ...asked.texts, ...tampered.texts, ...done.texts, refused.raw].join("\n");
    for (const secret of [shop.manager.token, narrow, env.CONFIRM_STATE_KEY, env.BETTER_AUTH_SECRET]) expect(seen).not.toContain(secret);
  });
});
