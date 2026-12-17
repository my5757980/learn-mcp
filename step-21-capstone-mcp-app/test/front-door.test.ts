import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { watchLogs } from "./helpers/logs";
import { RESOURCE } from "./helpers/oauth-flow";
import { workerWith } from "./helpers/worker-with";

// What the Worker answers before any tool, page or database is involved (src/index.ts).

const at = (path: string) => new URL(path, RESOURCE).toString();

describe("an address that nothing is at", () => {
  it.each(["/", "/favicon.ico", "/mcp/", "/MCP", "/mcp/tools", "/api", "/admin", "/.well-known/security.txt"])("answers 404 at %s", async (path) => {
    const response = await exports.default.fetch(at(path));
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("Not Found");
  });
});

describe("a server that isn't set up", () => {
  it.each<[string, Partial<Cloudflare.Env>, string]>([
    ["no secret", { BETTER_AUTH_SECRET: undefined }, "BETTER_AUTH_SECRET is missing or too short"],
    ["a secret that is too short", { BETTER_AUTH_SECRET: "only-31-characters-long-1234567" }, "BETTER_AUTH_SECRET is missing or too short"],
    ["no address", { BETTER_AUTH_URL: undefined }, "BETTER_AUTH_URL is missing or not a URL"],
    ["an address that isn't one", { BETTER_AUTH_URL: "stockroom" }, "BETTER_AUTH_URL is missing or not a URL"],
  ])("with %s does nothing, and only its log says what is missing", async (_what, changed, line) => {
    const send = workerWith(changed);
    const logs = watchLogs();
    try {
      for (const path of ["/mcp", "/sign-in", "/consent", "/api/auth/get-session", "/.well-known/oauth-protected-resource/mcp"]) {
        const response = await send(new Request(at(path)));
        expect(response.status, path).toBe(500);
        expect(await response.text(), path).toBe("Server is not configured.");
      }
      expect((await send(new Request(at("/")))).status).toBe(404);
    } finally {
      logs.restore();
    }
    // The setting's name, and never its value.
    expect(new Set(logs.text().split("\n"))).toEqual(new Set([line]));
  });
});
