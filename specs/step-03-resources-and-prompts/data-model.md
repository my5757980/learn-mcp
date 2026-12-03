# Data Model: Step 03 Resources and Prompts

Step 03 stores nothing new. The only stored entity is step 02's **Note**, in this step's own KV
namespace. A note resource, a page of resources, the summary prompt and the change event are all
views of notes, or signals about them. They are built per request and never stored.

## Note (stored, unchanged from step 02)

The note is the same as in step 02's `data-model.md`. It holds:
- `id`: `note_` plus 16 base36 characters, time-reversed so that newer notes sort first
- `account`
- `text`
- `kind`: `call`, `meeting`, `email`, `visit` or `other`
- `followUpDate`, optional
- `createdAt`, an ISO time in UTC

**Storage**: the KV namespace `learn-mcp-step-03-notes`, bound as `NOTES`. Each note is one key,
`note:<id>`, holding the note as JSON. Its metadata is
`{ account, kind, followUpDate?, createdAt, preview }`, so a list never reads the values. Step
02's notes are not carried over (FR-015).

## Note resource (derived per request)

| Field | Value | Rule |
| --- | --- | --- |
| `uri` | `note://<id>` | one address per note (FR-002) |
| `name` | `<id>` | the programmatic name |
| `title` | `<account> (<kind>, <YYYY-MM-DD>)` | for example `Karachi Foods (call, 2026-12-03)`. The date is `createdAt`'s UTC day. |
| `description` | the note's preview | at most 120 characters, from the metadata, ending in `…` when cut |
| `mimeType` | `text/plain` | |

**Content, from `resources/read`**: one item, `{ uri: "note://<id>", mimeType: "text/plain",
text: <note.text> }`. The text is exactly as saved, including Urdu and emoji. A list entry needs
only the metadata. A read is one KV `get`.

## Resource template

| Field | Value |
| --- | --- |
| `name` | `note` |
| `uriTemplate` | `note://{id}` |
| `title` | `Account note` |
| `description` | `One saved account note, as plain text. The address is note:// plus the note's ID, for example note://note_2woqxd2prk7m4x9a.` |
| `mimeType` | `text/plain` |

## Resource page (derived per request)

- `resources`: at most 50 note resources, newest first.
- `nextCursor`: present only while more notes exist. It is the ID of the last note on the page,
  the same cursor rule as step 02's `list_notes`.
- A cursor must match `^note_[0-9a-z]{16}$`. Any other cursor is an invalid-params error.

## Summary prompt (derived per request)

- `name`: `summarize_notes`
- `title`: `Summarize this week's notes`
- **Argument**: `tag`, which is optional. Its value is cleaned in this order:
  1. Trim it and lowercase it.
  2. `""` means no tag.
  3. Anything else must be `call`, `meeting`, `email`, `visit` or `other`.

  Any other value is an invalid-params error.
- **Window**: `start = now − 7 days` and `end = now`, both in UTC, where `now` is the moment the
  prompt is fetched. A note is in the window when `start <= createdAt <= end`.
- **Result**: a `description` and one `user` message of plain text (the contract has the exact
  text). It holds no note data, only instructions.

## Change event (a signal, never stored)

- **Kind**: `resources_list_changed`. It goes out as `notifications/resources/list_changed`.
- **Emitted**: after a successful `create_note` (the KV `put` succeeded) or a successful
  `delete_note` (the note existed, and the KV `delete` succeeded).
- **Not emitted**:
  - when input is invalid
  - when a delete names an unknown ID
  - when KV fails
- **Reach**: only `subscriptions/listen` streams on the same handler, in the same Worker isolate,
  that asked for `resourcesListChanged` (research R1, R2).
- **Best effort**: a failure to publish never fails the tool call.

## Lifecycle of a note, as clients see it

1. **Saved** with `create_note`:
   - The KV key is written.
   - Listeners on the same isolate get a list-changed event.
   - The next `resources/list` shows the note first.
   - Other regions see it within about a minute, because KV is eventually consistent.
2. **Read** through `note://<id>` or `get_note`: the same text either way.
3. **Deleted** with `delete_note`:
   - The key is removed, and the event is sent.
   - Later lists leave the note out.
   - Reading `note://<id>` gives the not-found error, which names the address and suggests
     listing again.
