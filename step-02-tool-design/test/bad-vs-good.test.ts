import { describe, expect, it } from "vitest";
import { BadAddInput, badAddTool } from "../src/tools/bad-notes-tool";
import { CreateNoteInput } from "../src/tools/create-note";
import { connectClient } from "./helpers/mcp-client";

// Evidence for tool-design-comparison.md (FR-013, SC-007): the same intent, sent through the
// deliberately bad tool's schema and through create_note's schema.

describe("bad vs good design of the same tool", () => {
  it("the bad schema accepts an invalid call that the good schema rejects, field by field", () => {
    const tooLong = "x".repeat(5000);

    const bad = BadAddInput.safeParse({ name: "", info: tooLong, type: "phone call", date: "Friday" });
    expect(bad.success).toBe(true);

    const good = CreateNoteInput.safeParse({
      account: "",
      text: tooLong,
      kind: "phone call",
      followUpDate: "Friday",
    });
    expect(good.success).toBe(false);
    const messages = new Map<string, string[]>();
    for (const issue of good.error?.issues ?? []) {
      const field = String(issue.path[0]);
      messages.set(field, [...(messages.get(field) ?? []), issue.message]);
    }
    expect([...messages.keys()].sort()).toEqual(["account", "followUpDate", "kind", "text"]);
    expect(messages.get("account")).toContain(
      'account must not be empty or only spaces. Example: "Karachi Foods".',
    );
    expect(messages.get("text")).toContain(
      "text must be at most 2,000 characters. Shorten it or split it into two notes.",
    );
    expect(messages.get("kind")).toContain(
      'kind must be one of: call, meeting, email, visit, other. Example: "call".',
    );
    expect(messages.get("followUpDate")).toContain(
      'followUpDate must be a real date in YYYY-MM-DD form, such as "2026-12-11". Turn words like "Friday" into a date first.',
    );
  });

  it("the bad tool tells the model nothing: no description, title, annotations or output shape", () => {
    expect(badAddTool.name).toBe("add");
    expect(badAddTool.config).not.toHaveProperty("description");
    expect(badAddTool.config).not.toHaveProperty("title");
    expect(badAddTool.config).not.toHaveProperty("annotations");
    expect(badAddTool.config).not.toHaveProperty("outputSchema");
  });

  it("the bad tool is never offered by the live server", async () => {
    const client = await connectClient();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).not.toContain("add");
    await client.close();
  });
});
