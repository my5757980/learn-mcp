import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newNoteId } from "../src/notes/ids";
import { noteNotFound } from "../src/tools/results";
import { connectClient } from "./helpers/mcp-client";
import { call, clearNotes, createNote, idsOf, listNotes } from "./helpers/notes";
import { connect, newPerson } from "./helpers/oauth-flow";
import { addMembership, seedPerson } from "./helpers/seed";
import { serverSignedToken } from "./helpers/tokens";

// Every person sees only their own notes, in the company of their connection, through every path
// (FR-009, FR-011, FR-012, SC-002, SC-005; specs/step-04-auth/data-model.md, "KV: notes per person").

/** One connected caller: a person in one company. */
interface Actor {
  label: string;
  userId: string;
  orgId: string;
  client: Client;
  /** The IDs of the notes this caller saved. */
  notes: string[];
}

const actors: Actor[] = [];

/** The message resources/read gives for an address that holds no note. */
function notFoundAddress(id: string): string {
  return (
    `No saved note has the address ${JSON.stringify(`note://${id}`)}. It may have been deleted, or, if ` +
    "it was saved in the last minute, it may not have reached this server yet. List the " +
    "resources again to see the saved notes."
  );
}

async function actor(label: string, userId: string, orgId: string, token: string): Promise<Actor> {
  const client = await connectClient("modern", { token });
  const notes: string[] = [];
  for (const kind of ["call", "visit"]) {
    const note = await createNote(client, { account: `${label} account`, text: `${label}'s private ${kind} note`, kind });
    notes.push(note.id);
  }
  const added: Actor = { label, userId, orgId, client, notes };
  actors.push(added);
  return added;
}

beforeAll(async () => {
  await clearNotes();
  // A and B each connect through the real flow, and each gets a personal company.
  const a = await connect({ person: newPerson("Admin A"), mode: "sign-up" });
  const b = await connect({ person: newPerson("Admin B"), mode: "sign-up" });
  // M is a member of A's company, seeded with SQL.
  const m = await seedPerson({ userId: "member_m", orgId: a.orgId, role: "member" });
  // B also joins A's company, and connects to it with a second token.
  await addMembership(b.userId, a.orgId, "member");
  const bInA = await serverSignedToken({ sub: b.userId, org_id: a.orgId });

  await actor("A", a.userId, a.orgId, a.accessToken);
  await actor("M", "member_m", a.orgId, m.token);
  await actor("B", b.userId, b.orgId, b.accessToken);
  await actor("B in A's company", b.userId, a.orgId, bInA);
});

afterAll(async () => {
  for (const { client } of actors) await client.close();
});

describe("one person's notes, out of everyone else's reach", () => {
  it("lets no caller read, delete, list or open another caller's note (0 successes)", async () => {
    let successes = 0;
    let attempts = 0;
    for (const caller of actors) {
      const listed = idsOf((await listNotes(caller.client, { limit: 50 })).notes);
      const resources = (await caller.client.listResources()).resources.map((resource) => resource.uri);
      for (const owner of actors) {
        if (owner === caller) continue;
        for (const id of owner.notes) {
          attempts += 5;
          if (listed.includes(id)) successes++;
          if (resources.includes(`note://${id}`)) successes++;

          const got = await call(caller.client, "get_note", { id });
          if (!got.isError) successes++;
          // Exactly the message an unknown ID gets, so the answer says nothing about other people.
          expect(got.text).toBe(noteNotFound(id));

          const deleted = await call(caller.client, "delete_note", { id });
          if (!deleted.isError) successes++;
          expect(deleted.text).toBe(noteNotFound(id));

          const read = await caller.client.readResource({ uri: `note://${id}` }).then(
            () => "read",
            (error: unknown) => (error instanceof Error ? error.message : String(error)),
          );
          if (read === "read") successes++;
          else expect(read).toContain(notFoundAddress(id));
        }
      }
    }
    expect(attempts).toBe(4 * 3 * 2 * 5);
    expect(successes).toBe(0);
  });

  it("gives an unknown ID the same message another person's ID gets", async () => {
    const [caller] = actors;
    const unknown = newNoteId();
    const got = await call(caller!.client, "get_note", { id: unknown });
    expect(got.text).toBe(noteNotFound(unknown));
    const read = await caller!.client.readResource({ uri: `note://${unknown}` }).catch((error: Error) => error.message);
    expect(read).toContain(notFoundAddress(unknown));
  });

  it("still serves every owner their own notes, after all those attempts", async () => {
    for (const owner of actors) {
      const listed = idsOf((await listNotes(owner.client, { limit: 50 })).notes);
      expect(listed.sort()).toEqual([...owner.notes].sort());
      for (const id of owner.notes) {
        expect((await call(owner.client, "get_note", { id })).isError).toBe(false);
        const read = await owner.client.readResource({ uri: `note://${id}` });
        expect(read.contents[0]?.uri).toBe(`note://${id}`);
      }
    }
  });

  it("keeps one person's notes apart in two companies", async () => {
    const inOwn = actors.find((a) => a.label === "B")!;
    const inA = actors.find((a) => a.label === "B in A's company")!;
    expect(inOwn.userId).toBe(inA.userId);
    const own = idsOf((await listNotes(inOwn.client, { limit: 50 })).notes);
    const there = idsOf((await listNotes(inA.client, { limit: 50 })).notes);
    expect(own.filter((id) => there.includes(id))).toEqual([]);
  });

  it("stores every note under org:<orgId>:user:<userId>:note: (100%)", async () => {
    const prefixes = actors.map((a) => `org:${a.orgId}:user:${a.userId}:note:`);
    const { keys } = await env.NOTES.list();
    expect(keys).toHaveLength(actors.length * 2);
    for (const key of keys) {
      expect(prefixes.some((prefix) => key.name.startsWith(prefix))).toBe(true);
    }
  });
});

describe("no way to name a company or a person", () => {
  const forbidden = /org|company|tenant|user|member|person|owner/i;

  it("has no company or user field in any tool input, prompt argument or resource template", async () => {
    const { client } = actors[0]!;
    for (const tool of (await client.listTools()).tools) {
      for (const field of Object.keys(tool.inputSchema.properties ?? {})) expect(field).not.toMatch(forbidden);
    }
    for (const prompt of (await client.listPrompts()).prompts) {
      for (const argument of prompt.arguments ?? []) expect(argument.name).not.toMatch(forbidden);
    }
    for (const template of (await client.listResourceTemplates()).resourceTemplates) {
      expect(template.uriTemplate).not.toMatch(forbidden);
    }
  });
});
