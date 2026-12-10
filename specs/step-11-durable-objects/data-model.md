# Data Model: Step 11 Per-User State with Durable Objects

Step 11 adds no table and no Neon migration: drafts and change times live in each person's object.
Orders are still recorded by `create_order`'s logic in the company's own database, as in step 10.

## The person's object: `UserState`

- **One per person per company.** Its name is `org:<orgId>:user:<userId>`, from `tenantObjectName(ctx)`
  (research R2). The name is the only key: nothing inside the object says which company or person it
  belongs to, and the object never reads the business database.
- **Storage**: three values in the object's synchronous KV storage (research R4), plus one alarm.

| Key | Value | When it exists |
| --- | --- | --- |
| `draft` | `Draft` (below) | from the first change until it is sent, cleared or 24 hours old |
| `sending` | `{ token: string; since: number }` | from `beginSend` until `finishSend` or `abortSend`; treated as interrupted after 60 seconds |
| `recent_writes` | `number[]`: times (ms since the epoch) of accepted changes, oldest first, at most 20 | from a change until one minute after the newest; older times are dropped at each change |

**The alarm** is set to the earlier of the newest change time plus 60 seconds and the draft's
`updated_at` plus 24 hours, and deleted when nothing is stored (research R11).

### Draft

```ts
type DraftLine = { product_code: string; quantity: number }; // P-01 style code, 1 to 1,000

type Draft = {
  customer_id: number | null; // 1 to 2,147,483,647, or not set yet
  lines: DraftLine[];         // in the order first added; each product once; at most 20
  updated_at: number;         // ms since the epoch, of the last change
};
```

- **Rules** (from `src/shared/order-rules.ts`, shared with `create_order` and the order form): at most
  20 lines (`MAX_LINES`), each product once, quantities from 1 to 1,000 (`MAX_QUANTITY`), codes that
  match `PRODUCT_CODE_PATTERN`, customer numbers from 1 to `MAX_CUSTOMER_ID`.
- **No prices, names or company data.** Names and prices are read from the company's database
  whenever the draft is shown (research R9).
- **An empty draft is no draft**: clearing the last line with no customer set, or clearing the
  whole draft, deletes the `draft` key.

### What a change returns

```ts
type DraftChange =
  | { kind: "customer"; from: number | null; to: number | null } // to null: the whole draft was cleared
  | { kind: "added"; product_code: string; quantity: number }
  | { kind: "quantity"; product_code: string; from: number; to: number }
  | { kind: "removed"; product_code: string; quantity: number }
  | { kind: "not_in_draft"; product_code: string };
```

Every answer that changes the draft lists its changes, so a mistake can be undone.

## State of a draft

```text
          add_to_draft                     submit_draft: beginSend
 (none) ───────────────▶ building ─────────────────────────────▶ sending
   ▲                     │  ▲  │                                  │
   │  clear_draft (all)  │  │  │ add_to_draft, clear_draft (some) │ order saved: finishSend
   ├─────────────────────┘  └──┘                                  ├──────────────────────▶ (none)
   │  alarm: 24 hours without a change                            │ failed or unknown: abortSend
   └──────────────────────────── building ◀───────────────────────┘
```

- **building**: changes apply one at a time. Viewing changes nothing, not even `updated_at`.
- **sending**: changes are refused with "the draft is being sent right now"; a second `beginSend` is
  refused as busy. After 60 seconds the mark counts as an interrupted send: changes are accepted
  again, `finishSend` no longer clears, and the next `beginSend` clears the mark and refuses once,
  telling the person to check `list_orders` before sending again (research R10). Deleting the whole
  draft deletes the mark too.
- **The alarm** deletes a draft whose `updated_at` is at least 24 hours old, unless a send began less
  than 60 seconds ago (it then waits for that send). It also deletes change times older than 60
  seconds, then sets itself for whatever goes stale next (research R11). An alarm can run late, so
  until it does, every call treats such a draft as no draft (contracts/user-state.md).

## The change limit

- **Rule**: at most 20 accepted changes in any 60 seconds, per object, so per person per company
  (research R5).
- **Check** (`takeSlot(times, now)`, pure):
  1. Keep only the times newer than `now − 60,000`.
  2. With 20 left: refuse, with `retryAfterSeconds = max(1, ceil((oldest + 60,000 − now) / 1,000))`.
  3. Otherwise add `now`, store the times, and accept.
- **What counts**: every call to a write tool that passed the SDK's input check (research R6). A
  refused call isn't added.
- **Write tools** (nine): `add_to_draft`, `clear_draft`, `submit_draft`, `create_order`,
  `update_company_settings`, `update_company_playbook`, `invite_member`, `remove_member`,
  `add_policy_document`. Read-only tools, skills, resources and screens never touch the object.

## The object's methods (RPC)

The full contract is in [contracts/user-state.md](contracts/user-state.md). In short:

| Method | Changes | Returns |
| --- | --- | --- |
| `takeWriteSlot()` | `recent_writes` | `{ allowed: true }` or `{ allowed: false, retryAfterSeconds }` |
| `getDraft()` | nothing | `Draft` or `null` |
| `addToDraft(change)` | `draft`, the alarm | the new draft and its changes, or a refusal |
| `clearFromDraft(codes?)` | `draft`, the alarm | the new draft (or `null`) and its changes, or a refusal |
| `beginSend()` | `sending` | the draft and a token, or why not |
| `finishSend(token)` | `draft`, `sending`, the alarm | whether the token matched |
| `abortSend(token)` | `sending`, and a draft whose 24 hours ran out during the send | whether the token matched, and whether the draft expired |
| `alarm()` | `draft`, `recent_writes`, the alarm | nothing |

## What the tools show

```ts
type DraftView = {
  customer: { customer_id: number; customer: string | null; city: string | null } | null;
  lines: {
    product_code: string;
    product: string | null;     // null: no longer in the catalog
    quantity: number;
    unit_price: string | null;  // today's catalog price, two decimals
    line_total: string | null;
  }[];
  estimated_total: string;      // of the lines with a price, two decimals
  currency: Currency;           // the company's, from its settings
  updated_at: string | null;    // ISO 8601, or null for an empty draft
};
```

`add_to_draft` and `clear_draft` return `{ draft: DraftView, changes: DraftChange[] }`; `view_draft`
returns `{ draft: DraftView }`; `submit_draft` returns `create_order`'s `CreatedOrderOutput`.
