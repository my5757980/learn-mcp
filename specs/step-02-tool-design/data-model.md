# Data Model: Step 02 Account Notes

The server stores one thing: the **Note**. Previews, list pages and delete receipts are all built
from it. The rules come from spec FR-002 to FR-006, and the storage choices from research R2 to R4.

## Note (stored)

| Field | Type | Rules | Set by |
| --- | --- | --- | --- |
| `id` | string | `note_` followed by 16 lowercase base36 characters (`/^note_[0-9a-z]{16}$/`): 9 for the inverted creation time, then 7 random. Example: `note_2woqxd2prk7m4x9a` | server |
| `account` | string | 1 to 100 characters, cleaned before saving (see below). It must still have at least one character after cleaning | user (required) |
| `text` | string | 1 to 2,000 characters. Surrounding spaces are removed; line breaks inside are kept. It must not be empty or only spaces. Any script and emoji are kept unchanged | user (required) |
| `kind` | enum | `call`, `meeting`, `email`, `visit` or `other`; defaults to `other` | user (optional) |
| `followUpDate` | string | A real calendar date in `YYYY-MM-DD` form (Zod `z.iso.date()`). Past dates are allowed. Left out when not given | user (optional) |
| `createdAt` | string | ISO 8601 UTC time with milliseconds, e.g. `2026-12-03T10:15:00.000Z` | server |

**Cleaning one-line values (`cleanLine`).** Every run of whitespace, control characters or broken
characters (lone surrogates) becomes one space, then the ends are trimmed. The account is stored
cleaned, so `"  Karachi\nFoods "` is saved as `"Karachi Foods"`. Previews use the same rule.

**Matching an account.** `matchKey(a)` is `cleanLine(a)`, normalized to Unicode NFC and lowercased.
`list_notes` compares the match keys of the filter and of each note's account, so `"karachi foods "`
finds `"Karachi Foods"`. The match key is worked out when needed and never stored.

## Note preview (derived)

`{ id, account, kind, followUpDate?, createdAt, preview }`

`preview` is `cleanLine(text)` cut to at most 120 characters (UTF-16 code units, which is what Zod's
`max` counts). When the text is longer, the first 119 units are kept, a trailing half of an emoji is
dropped so no character is split, and `…` is added.

## Derived results

- **Note list** (`list_notes`): `{ notes: NotePreview[], count, hasMore, nextCursor? }`.
  - Notes come newest first.
  - `nextCursor` is present only when `hasMore` is true, and is the ID of the last note returned.
- **Delete receipt** (`delete_note`): `{ deleted: NotePreview }`, the note as it was before deletion.

## Storage layout (Workers KV, binding `NOTES`)

| Part | Content | Why |
| --- | --- | --- |
| Key | `note:<id>`, e.g. `note:note_2woqxd2prk7m4x9a` | KV lists keys in UTF-8 byte order, and the inverted time makes the newest note come first (R3) |
| Value | The full note as JSON | `get_note` is one read |
| Metadata | `{ account, kind, followUpDate?, createdAt, preview }` | Lists return metadata with each key, so a list page reads no values (R2) |

**Metadata size.** KV allows 1,024 bytes of serialized metadata.
- After cleaning, every UTF-16 unit is at most 3 bytes in JSON.
- So the worst case is about 110 bytes of field names and fixed values, plus 300 for the account
  and 360 for the preview: about 770 bytes.
- As a safety net, the store measures the JSON with `TextEncoder`. If it would pass 1,000 bytes, it
  shortens the preview.

## Lifecycle

```text
(none) --create_note--> saved --delete_note--> gone
```

- There is no editing in this step (out of scope).
- Deleting removes the key, so there is no soft delete. A second delete, or a read after delete,
  gets the "No note has the ID" error, and nothing else changes.

## Ordering, consistency and budgets

- **Order.** Newest first by key. Notes created in the same millisecond are ordered by their random
  suffix.
- **Consistency (R5).**
  - A change is usually visible at once where it was made.
  - Elsewhere it can take up to about 60 seconds. That includes a "not found" for a note that was
    just created somewhere else.
  - The not-found message says so, so the model can retry instead of giving up.
- **Free plan.** Each `create_note` and `delete_note` costs one write, out of 1,000 writes a day.
  `get_note` costs one read, and `delete_note` adds one more read. A list page costs one list call
  per 1,000 keys scanned.

## Later steps (not built here)

- Step 4 makes notes per-user, behind sign-in.
- From step 7, keys start with `org:<orgId>:`, built by the tenant helpers (constitution III).
- Notes stay in KV through step 4. Business data moves to Neon from step 5.
