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

type TimeNow = { timezone: string; iso: string; utcOffset: string; readable: string };

/** Calls get_time and returns the result, its first text block and its structured content. */
async function getTime(args: Record<string, unknown>) {
  const result = await client.callTool({ name: "get_time", arguments: args });
  const first = result.content[0];
  return {
    result,
    text: first?.type === "text" ? first.text : "",
    data: result.structuredContent as TimeNow | undefined,
  };
}

describe("get_time", () => {
  it("returns the current time in a named zone", async () => {
    const { result, text, data } = await getTime({ timezone: "Asia/Karachi" });
    expect(result.isError).toBeFalsy();
    expect(data?.timezone).toBe("Asia/Karachi");
    expect(data?.utcOffset).toBe("+05:00");
    expect(data?.iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:00$/);
    // Within one minute of the real time (SC-003).
    expect(Math.abs(Date.parse(data?.iso ?? "") - Date.now())).toBeLessThan(60_000);
    expect(text).toContain("Asia/Karachi");
  });

  it("uses UTC when no zone is given, and says so", async () => {
    const { data, text } = await getTime({});
    expect(data?.timezone).toBe("UTC");
    expect(data?.utcOffset).toBe("Z");
    expect(data?.iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(text).toContain("UTC");
  });

  it("handles half-hour offsets", async () => {
    const { data } = await getTime({ timezone: "Asia/Kolkata" });
    // Only the offset is checked, because the zone's canonical name differs between ICU versions.
    expect(data?.utcOffset).toBe("+05:30");
  });

  it("explains an unknown zone and suggests a valid one", async () => {
    const { result, text } = await getTime({ timezone: "Mars/Olympus" });
    expect(result.isError).toBe(true);
    expect(text).toContain('Unknown time zone "Mars/Olympus"');
    expect(text).toContain("Asia/Karachi");
  });

  it.each([
    ["an empty zone", "", "Asia/Karachi"],
    ["a zone over 64 characters", "A".repeat(65), "64 characters or fewer"],
  ])("rejects %s with a clear message", async (_case, timezone, message) => {
    const { result, text } = await getTime({ timezone });
    expect(result.isError).toBe(true);
    expect(text).toContain(message);
  });

  it("is listed with its title, read-only annotations and an output schema", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((candidate) => candidate.name === "get_time");
    expect(tool?.title).toBe("Get the current time");
    expect(tool?.annotations).toMatchObject({
      title: "Get the current time",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    });
    expect(tool?.outputSchema).toBeDefined();
  });
});
