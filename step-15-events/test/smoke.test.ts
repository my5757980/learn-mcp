import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { connectClient } from "./helpers/mcp-client";

describe("worker entry", () => {
  it("serves MCP 2026-07-28 clients at /mcp", async () => {
    const client = await connectClient("modern");
    expect(client.getServerVersion()?.name).toBe("learn-mcp-step-15");
    expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    await client.close();
  });

  it("also serves stateless 2025-era clients at /mcp", async () => {
    const client = await connectClient("legacy");
    expect(client.getServerVersion()?.name).toBe("learn-mcp-step-15");
    expect(client.getNegotiatedProtocolVersion()).toBe("2025-11-25");
    await client.close();
  });

  it("answers 404 on any other path", async () => {
    const response = await exports.default.fetch("http://example.com/");
    expect(response.status).toBe(404);
  });
});
