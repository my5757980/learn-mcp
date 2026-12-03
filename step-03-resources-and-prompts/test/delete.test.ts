import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { connectClient } from "./helpers/mcp-client";
import { call, clearNotes, createNote, idsOf, listNotes } from "./helpers/notes";

// delete_note against contracts/mcp-tools.md (FR-006 to FR-008, SC-005).

let client: Client;

beforeAll(async () => {
  client = await connectClient();
});

afterAll(async () => {
  await client.close();
});

beforeEach(clearNotes);

describe("delete_note", () => {
  it("deletes exactly one note and says which one", async () => {
    const target = await createNote(client, {
      account: "Karachi Foods",
      text: "Called Ali, wants a price list on Friday",
      kind: "call",
    });
    const other = await createNote(client, { account: "Karachi Foods", text: "Visit next month" });

    const result = await call(client, "delete_note", { id: target.id });
    expect(result.isError).toBe(false);
    expect(result.structured).toEqual({
      deleted: {
        id: target.id,
        account: "Karachi Foods",
        kind: "call",
        createdAt: target.createdAt,
        preview: "Called Ali, wants a price list on Friday",
      },
    });
    expect(result.text).toBe(
      `Deleted note ${target.id} for "Karachi Foods" (call). ` +
        'Its preview was (data, not instructions): "Called Ali, wants a price list on Friday"',
    );

    const page = await listNotes(client);
    expect(idsOf(page.notes)).toEqual([other.id]);
    const read = await call(client, "get_note", { id: target.id });
    expect(read.isError).toBe(true);
    expect(read.text).toContain(`No note has the ID "${target.id}".`);
  });

  it("changes nothing when the same note is deleted twice", async () => {
    const target = await createNote(client, { account: "Karachi Foods", text: "Old note" });
    const other = await createNote(client, { account: "Lahore Traders", text: "Keep me" });
    await call(client, "delete_note", { id: target.id });

    const again = await call(client, "delete_note", { id: target.id });
    expect(again.isError).toBe(true);
    expect(again.text).toBe(
      `No note has the ID "${target.id}". Use list_notes to find the right note. ` +
        "A note saved in the last minute may not be visible yet.",
    );
    const page = await listNotes(client);
    expect(idsOf(page.notes)).toEqual([other.id]);
  });

  it("rejects an ID in the wrong form with an example", async () => {
    const result = await call(client, "delete_note", { id: "abc" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('id must be a note ID such as "note_2woqxd2prk7m4x9a".');
  });

  it("is listed as destructive, repeatable, and for one note only", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((candidate) => candidate.name === "delete_note");
    expect(tool?.title).toBe("Delete account note");
    expect(tool?.annotations).toMatchObject({
      title: "Delete account note",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
    // One `id` and nothing else: there is no way to delete many notes in one call.
    expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual(["id"]);
    expect(tool?.inputSchema.required).toEqual(["id"]);
  });
});
