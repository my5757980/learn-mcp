# Contract: the `UserState` object (RPC)

The Worker reaches a person's object only through `userState(ctx, env.USER_STATE)`, which calls
`getByName(tenantObjectName(ctx))` (research R2). The methods take and return plain values. Every
method does its storage work synchronously, so calls for one person run one after another and never
interleave (research R4). The object reads its own clock (`Date.now()`); the Worker passes no time.

The types are in data-model.md: `Draft`, `DraftLine`, `DraftChange`.

## `takeWriteSlot(): { allowed: true } | { allowed: false; retryAfterSeconds: number }`

- Applies `takeSlot` (research R5) to `recent_writes`, stores the result, and calls `scheduleWake()`.
- `retryAfterSeconds` is a whole number from 1 to 60.
- A refused call stores nothing.

## `getDraft(): Draft | null`

- Reads only. It doesn't change `updated_at` or the alarm.
- A draft whose 24 hours ran out is `null`, even before the alarm deletes it, because an alarm can
  run late (end-of-step review, round 2). The methods below treat it the same way, as no draft:
  `addToDraft` starts a new draft over it, `clearFromDraft` deletes it, and `beginSend` answers
  `empty`. The exception is a draft whose send began less than 60 seconds ago: as in the alarm, that
  send's end decides.

## `addToDraft(change: { customer_id?: number; lines?: DraftLine[] }): AddResult`

```ts
type AddResult =
  | { ok: true; draft: Draft; changes: DraftChange[] }
  | { ok: false; reason: "sending" }
  | { ok: false; reason: "too_many_lines"; current: number; adding: number };
```

- The Worker has already checked the input's shape (the tool's schema) and that the customer and
  products are the company's (research R9). The object re-checks only what depends on the stored
  draft: the 20-line total, and that no send is under way.
- A send is under way while its `sending` mark is younger than 60 seconds (`SEND_TIMEOUT_MS`). An
  older mark (an interrupted send) doesn't block changes: it stays, so the next `beginSend` still
  warns, until that warning or until the draft is deleted.
- A product already in the draft gets the new quantity (`quantity` change, old and new); a new one is
  appended (`added`). A new customer replaces the old (`customer`).
- When something changed: stores the draft with `updated_at = now`, then calls `scheduleWake()`. A call
  that changes nothing stores nothing, so the 24 hours don't restart.

## `clearFromDraft(codes?: string[]): ClearResult`

```ts
type ClearResult =
  | { ok: true; draft: Draft | null; changes: DraftChange[] }
  | { ok: false; reason: "sending" };
```

- With no codes: deletes the draft; `changes` lists every removed line.
- With codes: removes those lines (`removed`), and lists codes that weren't there (`not_in_draft`). A
  draft left with no lines and no customer is deleted; otherwise `updated_at = now`. Either way it ends
  with `scheduleWake()`.
- When the draft is deleted, an interrupted send's mark is deleted with it: nothing is left that
  could be sent twice.
- An empty or missing draft gives `{ ok: true, draft: null, changes: [] }`.

## `beginSend(): BeginResult`

```ts
type BeginResult =
  | { ok: true; token: string; draft: Draft & { customer_id: number } }
  | { ok: false; reason: "empty" | "no_customer" | "no_lines" | "busy" | "interrupted" };
```

- `busy`: a `sending` mark younger than 60 seconds exists.
- `interrupted`: a `sending` mark of 60 seconds or more existed; it is removed, and this call is
  refused so the person checks `list_orders` before sending again (research R10).
- Otherwise stores `sending = { token: crypto.randomUUID(), since: now }`.

## `finishSend(token: string): { cleared: boolean }`

- If `sending.token` is `token` and the mark is younger than 60 seconds: deletes `draft` and
  `sending`, then calls `scheduleWake()`; `cleared: true`.
- Otherwise (the mark was cleared as interrupted, or ran out, so the person may have changed the
  draft since): changes nothing; `cleared: false`. A change is never lost to a late answer; the tool
  tells the person to clear the draft.

## `abortSend(token: string): { released: boolean; expired: boolean }`

- If `sending.token` is `token`: deletes `sending`; the draft stays, unless its 24 hours ran out
  during the send: then it is deleted too, as the alarm would at once, and `expired` is true, so the
  tool never calls it kept (end-of-step review, round 1). Otherwise changes nothing.

## The alarm

Every method above that changes storage ends with `scheduleWake()` (private):

- the next wake is the earlier of `newest change time + 60 s` (when there are change times) and
  `draft.updated_at + 24 h` (when a draft is stored, even one past its 24 hours, so that the alarm
  still comes to delete it);
- a draft that is already due while a send began less than 60 seconds ago waits for
  `sending.since + 60 s` instead;
- with neither, the alarm is deleted.

### `alarm(): void`

- Drops change times older than 60 seconds (deleting `recent_writes` when none is left).
- A draft whose `updated_at` is 24 hours old or more is deleted, with any `sending` mark, unless a
  send began less than 60 seconds ago. A mark never outlives its draft: every path that deletes the
  draft deletes the mark too.
- Ends with `scheduleWake()`.
- It throws nothing when there is nothing to clean, so the runtime never retries it for that.
