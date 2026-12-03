import { beforeEach, describe, expect, it } from "vitest";
import { connectClient } from "./helpers/mcp-client";
import { call, clearNotes, createNote, idsOf, listNotes } from "./helpers/notes";

// Notes must survive between requests (FR-011, SC-003). Every request gets a brand-new McpServer,
// so the only thing that can carry a note from one request to the next is Workers KV.

beforeEach(clearNotes);

describe("notes across requests", () => {
  it("reads a note saved through a different connection", async () => {
    const writer = await connectClient();
    const saved = await createNote(writer, { account: "Karachi Foods", text: "Price list on Friday" });
    await writer.close();

    const reader = await connectClient();
    const result = await call(reader, "get_note", { id: saved.id });
    expect(result.structured).toEqual(saved);
    const page = await listNotes(reader, { account: "Karachi Foods" });
    expect(idsOf(page.notes)).toContain(saved.id);
    await reader.close();
  });

  it("keeps every note when 20 are saved at the same moment", async () => {
    const client = await connectClient();
    const accounts = Array.from({ length: 20 }, (_, i) => `acct-${String(i + 1).padStart(2, "0")}`);
    const saved = await Promise.all(
      accounts.map((account) => createNote(client, { account, text: `Hello from ${account}` })),
    );

    // Each call got its own note back: no request saw another request's data.
    expect(saved.map((note) => note.account)).toEqual(accounts);
    expect(new Set(idsOf(saved)).size).toBe(20);

    // And none overwrote another: all 20 are in the store.
    const page = await listNotes(client, { limit: 50 });
    expect(idsOf(page.notes).sort()).toEqual(idsOf(saved).sort());
    await client.close();
  });
});
