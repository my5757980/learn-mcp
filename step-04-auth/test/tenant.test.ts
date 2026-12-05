import { describe, expect, it } from "vitest";
import { type Identity, identityFrom, isSafeId, noteKey, notesPrefix } from "../src/tenant";

// Every note key is built from the caller's identity, by src/tenant.ts alone
// (specs/step-04-auth/data-model.md, "KV: notes per person").

const rep: Identity = { userId: "user_A1", orgId: "org-1", role: "member", clientId: "client-1" };
const NOTE_ID = "note_2woqxd2prk7m4x9a";

describe("tenant keys", () => {
  it("put the company, then the person, then the note in every key", () => {
    expect(noteKey(rep, NOTE_ID)).toBe(`org:org-1:user:user_A1:note:${NOTE_ID}`);
  });

  it("list only one person's notes in one company", () => {
    expect(notesPrefix(rep)).toBe("org:org-1:user:user_A1:note:");
    expect(noteKey(rep, NOTE_ID).startsWith(notesPrefix(rep))).toBe(true);
    // The same person in another company gets a separate set of notes.
    expect(notesPrefix({ ...rep, orgId: "org-2" })).not.toBe(notesPrefix(rep));
  });

  it("refuse an ID that could reach another person's prefix", () => {
    for (const bad of ["", "a".repeat(65), "org:2", "a b", "a/b", "ü", "user_A1:note"]) {
      expect(isSafeId(bad)).toBe(false);
      expect(() => notesPrefix({ ...rep, orgId: bad })).toThrow();
      expect(() => notesPrefix({ ...rep, userId: bad })).toThrow();
      expect(() => noteKey(rep, bad)).toThrow();
    }
  });

  it("accept the ID forms the sign-in service and the notes store make", () => {
    for (const good of ["a", "a".repeat(64), "nb4dFq8GxYz1KpL0aBcDeFgHiJkLmNoP", "3f6c2a1e-7b9d-4c5e-8f10-2a3b4c5d6e7f", NOTE_ID]) {
      expect(isSafeId(good)).toBe(true);
    }
  });
});

describe("identityFrom", () => {
  it("reads the identity the /mcp guard put in authInfo", () => {
    expect(identityFrom({ extra: { identity: rep } })).toEqual(rep);
  });

  it("throws when a request carries no identity, so no tool can run unscoped", () => {
    expect(() => identityFrom(undefined)).toThrow();
    expect(() => identityFrom({})).toThrow();
    expect(() => identityFrom({ extra: {} })).toThrow();
  });

  it("throws for a malformed identity, including a role other than member or admin", () => {
    for (const identity of [
      { ...rep, role: "owner" },
      { ...rep, userId: "a:b" },
      { ...rep, orgId: "" },
      { ...rep, clientId: 42 },
      "not an object",
    ]) {
      expect(() => identityFrom({ extra: { identity } })).toThrow();
    }
  });
});
