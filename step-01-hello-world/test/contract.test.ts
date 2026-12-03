import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectClient } from "./helpers/mcp-client";

// Checks tools/list against the contract in specs/step-01-hello-world/contracts/mcp-tools.md.
let client: Client;

beforeAll(async () => {
  client = await connectClient();
});

afterAll(async () => {
  await client.close();
});

const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

describe("tools/list contract", () => {
  it("lists exactly greet and get_time", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(["get_time", "greet"]);
  });

  it("matches the greet contract", async () => {
    const { tools } = await client.listTools();
    const greet = tools.find((tool) => tool.name === "greet");
    expect(greet?.inputSchema).toMatchObject({
      type: "object",
      properties: { name: { type: "string", minLength: 1, maxLength: 100 } },
      required: ["name"],
    });
    expect(greet?.outputSchema).toMatchObject({
      type: "object",
      properties: { name: { type: "string" }, greeting: { type: "string" } },
      required: ["name", "greeting"],
    });
    expect(greet?.annotations).toMatchObject({ title: "Greet someone", ...readOnly });
  });

  it("matches the get_time contract", async () => {
    const { tools } = await client.listTools();
    const getTime = tools.find((tool) => tool.name === "get_time");
    expect(getTime?.inputSchema).toMatchObject({
      type: "object",
      properties: { timezone: { type: "string", minLength: 1, maxLength: 64 } },
    });
    // The time zone is optional: without it, get_time answers in UTC.
    expect(getTime?.inputSchema.required ?? []).not.toContain("timezone");
    expect(getTime?.outputSchema).toMatchObject({
      type: "object",
      required: ["timezone", "iso", "utcOffset", "readable"],
    });
    expect(getTime?.annotations).toMatchObject({ title: "Get the current time", ...readOnly });
  });
});
