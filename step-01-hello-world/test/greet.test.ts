import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectClient } from "./helpers/mcp-client";

let client: Client;

beforeAll(async () => {
  client = await connectClient();
});

afterAll(async () => {
  await client.close();
});

/** Calls greet and returns the full result plus the text of its first content block. */
async function greet(args: Record<string, unknown>) {
  const result = await client.callTool({ name: "greet", arguments: args });
  const first = result.content[0];
  return { result, text: first?.type === "text" ? first.text : "" };
}

describe("greet", () => {
  it("greets by name, with a text summary and structured content", async () => {
    const { result, text } = await greet({ name: "Ayesha" });
    expect(result.isError).toBeFalsy();
    expect(text).toBe("Hello, Ayesha! Welcome to Stockroom.");
    expect(result.structuredContent).toEqual({
      name: "Ayesha",
      greeting: "Hello, Ayesha! Welcome to Stockroom.",
    });
  });

  it.each(["یاسین", "Zoë 🎉"])("returns the name %s unchanged", async (name) => {
    const { result } = await greet({ name });
    expect(result.structuredContent).toEqual({
      name,
      greeting: `Hello, ${name}! Welcome to Stockroom.`,
    });
  });

  it("accepts a name of exactly 100 characters", async () => {
    const { result } = await greet({ name: "a".repeat(100) });
    expect(result.isError).toBeFalsy();
  });

  it.each([
    ["a missing name", {}, "A name is required"],
    ["an empty name", { name: "" }, "A name is required"],
    ["a name of only spaces", { name: "   " }, "can't be only spaces"],
    ["a name over 100 characters", { name: "a".repeat(101) }, "100 characters or fewer"],
  ])("rejects %s with a clear message", async (_case, args, message) => {
    const { result, text } = await greet(args);
    expect(result.isError).toBe(true);
    expect(text).toContain(message);
  });

  it("is listed with its title, read-only annotations and an output schema", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((candidate) => candidate.name === "greet");
    expect(tool?.title).toBe("Greet someone");
    expect(tool?.annotations).toMatchObject({
      title: "Greet someone",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    });
    expect(tool?.outputSchema).toBeDefined();
  });
});
