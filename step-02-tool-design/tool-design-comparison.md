# Tool design: a bad "add" tool vs `create_note`

Both tools do the same job: save a note about a customer account. The live server offers only the
good one.

- `src/tools/bad-notes-tool.ts`: the bad one, written badly on purpose. It is never registered, so
  no client ever sees it.
- `src/tools/create-note.ts`: the good one, which the live server offers.

## The differences

| | Bad: `add` | Good: `create_note` | Why it changes what the model does |
| --- | --- | --- | --- |
| **Name** | `add` | `create_note` | claude.ai loads connector tools on demand, by searching their names and descriptions for the user's words. In step 01 a bare prompt was answered without the tool. A rep says "note", "log" and "customer", and `add` shares none of those words, so it is rarely found. `create_note` is found. |
| **Description** | none | "Save a note about a customer account: a call, meeting, email or visit… Use when the user wants to log, record or remember what happened with a customer. Returns the saved note with its ID." | The description is all the model reads before choosing. With none, `add` could mean adding a user, a product or a cart item. The good one says what it saves, when to use it and what comes back, and gives more words to match ("log", "call", "meeting", "visit"). |
| **Input schema** | `name`, `info`, `type?`, `date?`: four plain strings, with no limits, enum, format or descriptions | `account` (1–100) and `text` (1–2,000) required; `kind` an enum with default `other`; `followUpDate` a real `YYYY-MM-DD` date; every field described | Loose fields let wrong calls through: `"Friday"` as a date, `"phone call"` as a type, a 5,000-character dump, an empty name. All of it is saved as junk. The tight schema catches each one before anything is saved. The field descriptions also guide the model ("Turn words like "Friday" into a date first"). |
| **Output** | the text `ok` | the saved note with its ID, as a one-line text and as `structuredContent` that matches `outputSchema` | After `ok`, the model can't confirm what was saved, show it, or delete it later, because it has no ID. With the ID, the next step (`get_note`, `delete_note`) works at once. |
| **Annotations and title** | none | title "Save account note"; `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: false` | With no hints, a host must assume the worst. The spec defaults treat an unmarked tool as possibly destructive and open-world. The good tool tells hosts that it writes but never destroys, and it shows a readable title instead of `add`. |
| **Errors** | throws `Error("failed")` | an `isError` result naming the field, the rule and an example, such as `kind must be one of: call, meeting, email, visit, other. Example: "call".` | "failed" is a dead end: the model can only give up or guess. A field-level message lets the model fix its own call and retry, often without asking the user. |

## Evidence

- **Automated** (`test/bad-vs-good.test.ts`): the same request goes through both schemas: an empty
  account, a 5,000-character text, the kind `"phone call"` and the date `"Friday"`.
  - The bad schema accepts all four.
  - The good schema rejects all four, with one clear message for each field.
  - The same test checks that `add` has no description, title, annotations or output schema, and
    that the live server never lists it.
- **Live** (2026-12-03, details in `NOTES.md`): the bad tool was kept off the server so it couldn't
  confuse the tests. The results therefore show the good design's parts at work, not a side-by-side
  race. Claude and ChatGPT picked the right tool for 10 of 10 prompts, proven by the server log:
  - **Name and description.** "Add a note…" and "Log my meeting…" never say "create", yet both
    clients chose `create_note` both times. The description's words matched: note, log, meeting,
    customer.
  - **Field descriptions.** Claude turned "Friday" into `2026-12-04`, as the `followUpDate`
    description asks. It left the date out for "50 cartons by 15 December", because the
    description says the field is "The date to follow up with the customer", and that date is a
    delivery deadline.
  - **Output with an ID.** For prompts 3 to 5, both clients went from `list_notes` straight to
    `get_note` or `delete_note`, using the IDs in its result. A bare `ok` would break that chain.
  - **Annotations.** Claude sorted the tools into read-only and write/delete groups. ChatGPT ran the
    read tools without asking, and asked before `delete_note`. OpenAI's docs say "Tools without
    this hint are treated as write actions", so the bad `add` tool would get no such sorting.
  - **Errors.** No live prompt caused an error. The local Inspector run showed the field-level
    messages for kind `"phone call"`, limit `0` and ID `"abc"`.
