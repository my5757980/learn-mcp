# Contract: Step 12 MCP Tools

**Feature**: [../spec.md](../spec.md) | **Data model**: [../data-model.md](../data-model.md)

Two new tools. Both take a strict Zod object: an unknown key such as `org_id`, `user_id` or
`company` is refused before the tool runs. Both return a short text and `structuredContent` checked
by an output schema. Every step 11 tool, skill, resource and screen is unchanged.

## `bulk_import_orders`

**Description (for the model)**: "Imports past orders from CSV text in the background, for this
company. Only an admin can. The first line must name the columns order_date, customer_id,
product_code and quantity, in any order. Each row is one order of one product: an order with
several products is several rows. Dates are YYYY-MM-DD, not after today (UTC). At most 1,000 rows.
The answer comes at once with an import ID; the rows are written over the next minute or so. Rows
that can't be imported are reported by get_import_status with their row number and reason. Importing
the same file again imports its rows again."

**Input**:

```ts
z.object({
  csv: z.string().min(1).max(100_000)
    .describe("The CSV text, header first: order_date,customer_id,product_code,quantity. At most 1,000 rows."),
}).strict()
```

**Annotations**: `readOnlyHint: false`, `destructiveHint: false` (it only adds orders),
`idempotentHint: false` (each call imports again), `openWorldHint: false`.

**Order of checks** (research R6): the step 11 change limit; the role; the header and rows; the size
of the batches; then the import is saved and its batches sent.

**Success** (`isError` absent):

- Text: "Import `<import_id>` started: 120 rows queued in 3 batches. The orders are written in the
  background, usually within a minute. Ask for its progress with get_import_status."
- `structuredContent`:

```ts
z.object({
  import_id: z.uuid(),
  status: z.literal("queued"),
  rows_queued: z.int().min(1).max(1000),
  batches: z.int().min(1).max(20),
})
```

**Refusals** (`isError: true`; nothing recorded or queued unless stated):

| Case | Text |
| --- | --- |
| Over the step 11 change limit | Step 11's limit refusal, unchanged |
| A member | `needsAdmin("import orders", role)`, as the other admin tools |
| Wrong header | "The CSV's first line must name the four columns order_date, customer_id, product_code and quantity, once each, in any order. Its first line is: `<first 100 characters>`" |
| No rows | "The CSV has a header but no rows. Add one row per order under it." |
| Over 1,000 rows | "The CSV has 1,204 rows; one import takes at most 1,000. Split the file and import each part." |
| Batches too large to queue | "The CSV is too large to queue in one go (`<n>` KB of batches; the most is 250 KB), because some values are very long. Split the file and import each part." |
| The company's database didn't answer | The same recoverable database error as the other write tools; nothing was queued |
| The send failed (import saved) | "Import `<import_id>` couldn't be queued, so it was marked failed. Check get_import_status for it before you try again: it shows any rows that were imported anyway." |

## `get_import_status`

**Description (for the model)**: "Shows how one of your imports is going: whether it has finished,
how many rows were imported and which rows failed and why. Give the import ID that
bulk_import_orders returned, or leave it out for your latest import. Shows only imports you started,
in this company."

**Input**:

```ts
z.object({
  import_id: z.uuid().optional()
    .describe("The import ID from bulk_import_orders. Leave it out for your latest import."),
}).strict()
```

**Annotations**: `readOnlyHint: true`, `openWorldHint: false`. Not counted against the change limit.

**Success**:

- Text, for example:
  - "Import `<id>`, started 2026-12-09 10:15 UTC, has finished: 117 of 120 rows imported, 3 failed.
    Row 4: customer 99 isn't one of this company's customers. Row 9: quantity must be a whole number
    from 1 to 1,000. Row 12: order_date 2027-01-05 is after today (2026-12-09, UTC)."
  - "… is running: 50 of 120 rows recorded so far (48 imported, 2 failed). Ask again in a minute."
  - "… was stopped: The person who started this import is no longer an admin of this company. 50
    rows were imported before it stopped; 70 weren't."
  - "… couldn't be queued, so it failed. 0 rows were imported."
- More than 10 failures: the first 10 by row number, then "and 32 more: 20 unknown product, 12 bad
  quantity".
- `structuredContent`:

```ts
z.object({
  import_id: z.uuid(),
  status: z.enum(["queued", "running", "finished", "stopped", "failed"]),
  started_at: z.iso.datetime(),
  finished_at: z.iso.datetime().nullable(),
  rows_total: z.int(),
  rows_done: z.int(),
  rows_failed: z.int(),
  rows_waiting: z.int(),          // rows_total - rows_done - rows_failed
  stop_reason: z.string().nullable(),
  failures: z.array(z.object({ row: z.int(), reason: z.string() })).max(10),
  failures_by_reason: z.array(z.object({ code: z.string(), count: z.int() })),
})
```

**Errors** (`isError: true`):

| Case | Text |
| --- | --- |
| An ID of another person's import, another company's, or none at all | "No import with that ID was found among your imports in this company." (one text for every case) |
| No ID, and the caller has no imports | "You haven't started any imports in this company." |
| The company's database didn't answer | The same recoverable database error as the other read tools |

## Who sees which tool

Both tools are listed for every member, as the step 10 and 11 admin tools are. A member who calls
`bulk_import_orders` gets the admin refusal. `get_import_status` works for every member and shows
only their own imports.
