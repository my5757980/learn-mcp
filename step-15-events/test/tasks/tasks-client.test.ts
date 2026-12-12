// The raw tasks client (specs/step-14-tasks/research.md R14): its tools/list must give the same tools
// as the SDK client's, so its 2026-07-28 headers and `_meta` envelope are right.
import { afterEach, describe, expect, it } from "vitest";
import { connectClient } from "../helpers/mcp-client";
import { tasksClient } from "../helpers/tasks-client";

const opened: { close(): Promise<void> }[] = [];

afterEach(async () => {
  for (const client of opened.splice(0)) await client.close().catch(() => {});
});

describe("the raw tasks client", () => {
  it("lists the same tools as the SDK client, with the same declarations", async () => {
    const sdk = await connectClient("modern", {
      capabilities: { extensions: { "io.modelcontextprotocol/tasks": {} }, elicitation: { form: {} } },
    });
    opened.push(sdk);
    const listed = await sdk.listTools();
    const raw = await (await tasksClient()).listTools();
    expect(raw.status, raw.raw).toBe(200);
    expect(raw.error).toBeUndefined();
    expect(raw.result?.nextCursor).toBeUndefined();
    const names = (raw.result?.tools as { name: string }[]).map((tool) => tool.name).sort();
    expect(names).toEqual(listed.tools.map((tool) => tool.name).sort());
  });

  it("lists the same tools without the declarations too, as tools/list doesn't depend on them", async () => {
    const sdk = await connectClient("modern");
    opened.push(sdk);
    const listed = await sdk.listTools();
    const raw = await (await tasksClient({ withoutTasks: true, withoutForms: true })).listTools();
    expect(raw.status, raw.raw).toBe(200);
    expect((raw.result?.tools as { name: string }[]).map((tool) => tool.name).sort()).toEqual(
      listed.tools.map((tool) => tool.name).sort(),
    );
  });
});
