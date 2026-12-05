import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Note } from "../src/notes/schemas";
import type { NewNote } from "../src/notes/store";
import { connectClient } from "./helpers/mcp-client";
import { call, clearNotes, createNote, idsOf, seedNotes } from "./helpers/notes";

// Notes as resources (FR-002 to FR-006, SC-001 and SC-005), checked through a real client against
// the texts in specs/step-03-resources-and-prompts/contracts/mcp-resources-and-prompts.md.
//
// The client keeps a response cache for lists and reads, so every call here passes
// `cacheMode: "bypass"` and always sees what the server holds now.

const fresh = { cacheMode: "bypass" } as const;

const TEMPLATE = {
  name: "note",
  uriTemplate: "note://{id}",
  title: "Account note",
  description:
    "One saved account note, as plain text. The address is note:// plus the note's ID, for example note://note_2woqxd2prk7m4x9a.",
  mimeType: "text/plain",
};

const BAD_CURSOR =
  "That page marker is not valid. Ask for the resource list again without a cursor to start from the newest note.";

/** The contract's message for an address that matches note://{id} but holds no note ID. */
function notANoteAddress(quoted: string): string {
  return (
    `${quoted} is not a note address. A note address is note:// plus a note ID, for example ` +
    "note://note_2woqxd2prk7m4x9a. List the resources to see the saved notes."
  );
}

/** The contract's message for a well-formed note address with no saved note. */
function noSavedNote(quoted: string): string {
  return (
    `No saved note has the address ${quoted}. It may have been deleted, or, if it was saved in ` +
    "the last minute, it may not have reached this server yet. List the resources again to see " +
    "the saved notes."
  );
}

/** The list entry the contract promises for a note. */
function entryFor(note: Note) {
  return {
    uri: `note://${note.id}`,
    name: note.id,
    title: `${note.account} (${note.kind}, ${note.createdAt.slice(0, 10)})`,
    description: note.text,
    mimeType: "text/plain",
  };
}

/** Builds `count` new notes, numbered so each one is easy to tell apart. */
function manyNotes(count: number): NewNote[] {
  return Array.from({ length: count }, (_, index) => ({
    account: `Account ${index + 1}`,
    text: `Note number ${index + 1}`,
    kind: "call",
  }));
}

let client: Client;

/**
 * Fetches one raw page of resources/list. The client's own listResources() walks every page for
 * you when no cursor is given, so the first page has to be asked for directly to see its
 * nextCursor.
 */
function firstPage() {
  return client.request({ method: "resources/list", params: {} });
}

beforeAll(async () => {
  client = await connectClient();
});

afterAll(async () => {
  await client.close();
});

beforeEach(async () => {
  await clearNotes();
});

describe("resources/templates/list", () => {
  it("lists exactly one template, note://{id}, with the contract's texts", async () => {
    const { resourceTemplates } = await client.listResourceTemplates(undefined, fresh);
    expect(resourceTemplates).toEqual([TEMPLATE]);
  });
});

describe("resources/list", () => {
  it("lists nothing, and no next page, when there are no notes", async () => {
    const page = await firstPage();
    expect(page.resources).toEqual([]);
    expect(page.nextCursor).toBeUndefined();
  });

  it("lists one note with its address, ID, title, preview and type", async () => {
    const note = await createNote(client, {
      account: "Karachi Foods",
      text: "Called Ali, wants a price list on Friday",
      kind: "call",
      followUpDate: "2026-12-04",
    });
    const page = await firstPage();
    expect(page.resources).toEqual([entryFor(note)]);
    expect(page.nextCursor).toBeUndefined();
  });

  it("shows a long note as a preview of at most 120 characters, ending in …", async () => {
    await createNote(client, { account: "Karachi Foods", text: "word ".repeat(60) + "end" });
    const [entry] = (await firstPage()).resources;
    expect(entry?.description?.length).toBeLessThanOrEqual(120);
    expect(entry?.description?.endsWith("…")).toBe(true);
  });

  it("lists 25 notes on one page, newest first, each once", async () => {
    const seeded = await seedNotes(manyNotes(25));
    const page = await firstPage();
    expect(page.resources.map((resource) => resource.name)).toEqual(idsOf(seeded));
    expect(page.nextCursor).toBeUndefined();
  });

  it("pages 60 notes as 50 and then 10, newest first, each exactly once", async () => {
    const seeded = await seedNotes(manyNotes(60));

    const page1 = await firstPage();
    expect(page1.resources).toHaveLength(50);
    // The cursor is the last ID on the page, so the next page starts just after it.
    expect(page1.nextCursor).toBe(page1.resources.at(-1)?.name);

    const page2 = await client.listResources({ cursor: page1.nextCursor }, fresh);
    expect(page2.resources).toHaveLength(10);
    expect(page2.nextCursor).toBeUndefined();

    const names = [...page1.resources, ...page2.resources].map((resource) => resource.name);
    expect(names).toEqual(idsOf(seeded));
    expect(new Set(names).size).toBe(60);

    // A client that walks the pages itself (listResources with no cursor) gets the same 60.
    const all = await client.listResources(undefined, fresh);
    expect(all.resources.map((resource) => resource.name)).toEqual(idsOf(seeded));
  });

  it("refuses a page marker that is not a note ID", async () => {
    await expect(client.listResources({ cursor: "abc" }, fresh)).rejects.toMatchObject({
      code: -32602,
      message: BAD_CURSOR,
    });
  });
});

describe("resources/read", () => {
  it("returns the note's exact text, as plain text, at its address", async () => {
    const note = await createNote(client, {
      account: "Karachi Foods",
      text: "Called Ali, wants a price list on Friday",
      kind: "call",
    });
    const uri = `note://${note.id}`;
    const result = await client.readResource({ uri }, fresh);
    expect(result.contents).toEqual([{ uri, mimeType: "text/plain", text: note.text }]);
  });

  it("returns Urdu text and emoji unchanged, and lists the Urdu account name", async () => {
    const note = await createNote(client, {
      account: "کراچی فوڈز",
      text: "قیمتوں کی فہرست بھیجنی ہے 📦 جمعہ تک\nدوسری لائن ✅",
      kind: "meeting",
    });
    const uri = `note://${note.id}`;
    const result = await client.readResource({ uri }, fresh);
    expect(result.contents).toEqual([{ uri, mimeType: "text/plain", text: note.text }]);
    const [entry] = (await firstPage()).resources;
    expect(entry?.title).toBe(`کراچی فوڈز (meeting, ${note.createdAt.slice(0, 10)})`);
  });

  it("says no saved note has an unknown address, and how to recover", async () => {
    const uri = "note://note_0000000000000000";
    await expect(client.readResource({ uri }, fresh)).rejects.toMatchObject({
      code: -32602,
      message: noSavedNote(JSON.stringify(uri)),
      data: { uri },
    });
  });

  it("says a deleted note is no longer saved", async () => {
    const note = await createNote(client, { account: "Lahore Traders", text: "Visited the shop" });
    const removed = await call(client, "delete_note", { id: note.id });
    expect(removed.isError).toBe(false);
    const uri = `note://${note.id}`;
    await expect(client.readResource({ uri }, fresh)).rejects.toMatchObject({
      code: -32602,
      message: noSavedNote(JSON.stringify(uri)),
      data: { uri },
    });
  });

  it("says note://abc is not a note address", async () => {
    const uri = "note://abc";
    await expect(client.readResource({ uri }, fresh)).rejects.toMatchObject({
      code: -32602,
      message: notANoteAddress(JSON.stringify(uri)),
      data: { uri },
    });
  });

  it("cuts a very long address to 120 characters in the message", async () => {
    const uri = `note://${"x".repeat(200)}`;
    await expect(client.readResource({ uri }, fresh)).rejects.toMatchObject({
      code: -32602,
      message: notANoteAddress(JSON.stringify(`${uri.slice(0, 119)}…`)),
      data: { uri },
    });
  });

  it.each(["note://", "file:///etc/passwd"])(
    "leaves %s, which no template matches, to the SDK's standard not-found error",
    async (uri) => {
      await expect(client.readResource({ uri }, fresh)).rejects.toMatchObject({
        code: -32602,
        message: `Resource not found: ${uri}`,
      });
    },
  );
});

describe("2025-era clients", () => {
  it("can list and read note resources too", async () => {
    const legacy = await connectClient("legacy");
    try {
      const note = await createNote(legacy, { account: "Islamabad Mart", text: "Emailed the catalogue", kind: "email" });
      const { resources } = await legacy.listResources(undefined, fresh);
      expect(resources).toEqual([entryFor(note)]);
      const uri = `note://${note.id}`;
      const result = await legacy.readResource({ uri }, fresh);
      expect(result.contents).toEqual([{ uri, mimeType: "text/plain", text: note.text }]);
    } finally {
      await legacy.close();
    }
  });
});
