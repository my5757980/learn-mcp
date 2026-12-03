import { describe, expect, it } from "vitest";
import { NOTE_ID_PATTERN, newNoteId, noteKey } from "../src/notes/ids";

// Note IDs double as KV keys, so their order is the list order (research R3).

describe("note IDs", () => {
  it("are note_ followed by 16 lowercase base36 characters", () => {
    const id = newNoteId();
    expect(id).toMatch(/^note_[0-9a-z]{16}$/);
    expect(NOTE_ID_PATTERN.test(id)).toBe(true);
  });

  it("sort newest first in a plain string comparison", () => {
    const now = Date.UTC(2026, 11, 3, 10, 15);
    const older = newNoteId(now);
    const newer = newNoteId(now + 1);
    expect(newer < older).toBe(true);
  });

  it("keep a 9-character time part from 1970 to today", () => {
    for (const now of [0, Date.UTC(2026, 11, 3), Date.now()]) {
      const id = newNoteId(now);
      expect(id).toMatch(NOTE_ID_PATTERN);
      expect(id.slice(5, 14)).toBe((9_999_999_999_999 - now).toString(36).padStart(9, "0"));
    }
  });

  it("differ even when made in the same millisecond", () => {
    const now = Date.now();
    const ids = new Set(Array.from({ length: 1000 }, () => newNoteId(now)));
    expect(ids.size).toBe(1000);
  });

  it("map to the KV key note:<id>", () => {
    expect(noteKey("note_2woqxd2prk7m4x9a")).toBe("note:note_2woqxd2prk7m4x9a");
  });
});
