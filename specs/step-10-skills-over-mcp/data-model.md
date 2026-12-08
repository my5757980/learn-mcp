# Data Model: Step 10 Skills over MCP

One migration, `db/migrations/0015_company_playbooks.sql`, adds two company tables in every tenant
database: the shared branch, and Saffron's own database. Nothing else in the schema changes. This
file also describes the playbook as the code holds it, and the generated module.

## `public.company_playbooks`: one row per company that has set a playbook

| Column | Type | Rule |
| --- | --- | --- |
| `org_id` | text | Primary key; `^[A-Za-z0-9_-]{1,64}$` |
| `monthly_revenue_target` | numeric(14,2) | NULL (not set) or > 0, in the company's currency |
| `monthly_order_target` | integer | NULL (not set) or 1 to 100,000 |
| `updated_at` | timestamptz | NOT NULL, default `now()`, set on every write |
| `updated_by` | text | NOT NULL, `^[A-Za-z0-9_-]{1,64}$`: the admin, from the verified token |

## `public.company_playbook_entries`: one row per product term or sign-off step

| Column | Type | Rule |
| --- | --- | --- |
| `org_id` | text | NOT NULL; foreign key to `company_playbooks (org_id)` |
| `kind` | text | `product_term` or `sign_off_step` |
| `position` | smallint | 1 to 10 for a product term, 1 to 8 for a sign-off step |
| `text` | text | 1 to 200 characters; no control characters (`!~ '[[:cntrl:]]'`) |

- The primary key is `(org_id, kind, position)`. Positions run from 1 with no gaps because the save,
  the only writer, rewrites a whole list. The table checks each position's range and that it is
  unique, not the gaps, and a test pins the save's part (review round 2).
- The database's checks back up the tool's. The tool's rules are stricter: trimmed values,
  well-formed Unicode, no line or paragraph separators, no bidirectional controls, no invisible
  tag characters, and no duplicates within a list (research R9).

## The rules on both tables (as migrations 0010 to 0013)

- Row-level security is enabled and forced.
- One `company_rows` policy, `FOR ALL TO PUBLIC`, `USING` and `WITH CHECK` on
  `org_id = current_setting('app.tenant_id', true)`.
- TRUNCATE is revoked from the owner.
- What `stockroom_app` may do:

  | Table | Rights |
  | --- | --- |
  | `company_playbooks` | `SELECT`, `INSERT`; `UPDATE` only on the two targets, `updated_at` and `updated_by` |
  | `company_playbook_entries` | `SELECT`, `INSERT`, `DELETE` |

  It never updates `org_id`, deletes a playbook row, or updates an entry in place (a list is
  rewritten instead).
- `test/helpers/company-tables.ts` adds both tables, so the existing row-level-security and data
  matrix tests try every statement on them for both companies:
  - `company_playbooks` goes in `APP_MAY_CHANGE`;
  - `company_playbook_entries` goes in `APP_MAY_REMOVE`.

## The playbook in code (`src/tenancy/playbook.ts`)

```ts
interface CompanyPlaybook {
  monthly_revenue_target: string | null; // two decimals, as numeric(14,2)::text gives it
  monthly_order_target: number | null;
  product_terms: string[];               // in position order, at most 10
  sign_off_steps: string[];              // in position order, at most 8
  updated_at: string | null;             // UTC date (YYYY-MM-DD) of the last change; null when never set
}
```

- A company with no row gets the empty playbook: no targets, no entries, `updated_at: null`.
- **`playbookFrom(db)`** reads the row and the entries in a transaction the caller opened.
- **`readPlaybook(ctx, env)`** opens one read transaction with `withTenant` and returns the
  playbook and the company's currency, both from the database (research R5). Read transactions
  run at REPEATABLE READ, so all three queries see one moment.
- **`savePlaybook(ctx, env, changes)`**:
  1. Opens one write transaction.
  2. Takes the company's playbook lock, `pg_advisory_xact_lock(10, hashtext(org_id))`, which works
     even before the company has a row.
  3. Compares, and returns `changed: []` without writing when nothing differs.
  4. Otherwise adds or updates the row, with `updated_by` set to `ctx.userId`.
  5. For each list given, deletes the company's entries of that kind and inserts the new ones at
     positions 1 to n.

## Limits (one module, used by the tool's schema and the tests)

| Limit | Value |
| --- | --- |
| Product terms | 0 to 10 |
| Sign-off steps | 0 to 8 |
| One term or step | 1 to 200 characters after trimming, one line, no duplicates in its list |
| Revenue target | text `^\d{1,12}(\.\d{1,2})?$`, above 0 (as the sales threshold) |
| Order target | whole number, 1 to 100,000 |

## The skills as served

| Skill | Address of its only file | Built from | Same for every caller? |
| --- | --- | --- | --- |
| `monthly-sales-review` | `skill://stockroom/monthly-sales-review/SKILL.md` | `src/skills/monthly-sales-review/SKILL.md`, through the generated module | Yes, byte for byte |
| `company-playbook` | `skill://stockroom/company-playbook/SKILL.md` | `renderPlaybook(playbook, currency)` on each request | No: the caller's company |

Each entry's `resources` list holds one file, its `SKILL.md`, with `digest` (`sha256:<hex>`) and
`size`, from the SDK's `skillEntry`.

## The generated module (`src/skills/shared-skills.generated.ts`)

- `npm run build:skills` writes it, and it is git-ignored, as step 09's screens module is.
- It holds each skill folder's files, by folder and then by path inside it:
  `{ "monthly-sales-review": { "SKILL.md": "<text with LF line endings>" } }`.
- The build checks every skill with `skillEntry` before writing, and fails on a bad frontmatter.

## Changed while building

- **Review round 1 (T038, a second Claude agent, read-only, 2026-12-08).**
  - The save took a row lock (`FOR UPDATE`), which locks nothing before the company's first save.
    Two first saves at once could then mix: the second skipped a list that matched the stale empty
    playbook. The save now takes an advisory lock per company first, as create_order does for order
    numbers, and a test holds one save open while another waits.
  - `readPlaybook` ran its queries at READ COMMITTED, so a save committing between them could give
    one request the old targets with the new entries. Every read transaction (`src/sales/db.ts`)
    now runs at REPEATABLE READ, and a test commits a save in the middle of a read.
  - The item rules now also refuse every Unicode bidirectional control (U+061C, U+200E and U+200F
    were missing) and the invisible tag characters, U+E0000 to U+E007F.

- **Review round 2 (T039, Codex CLI, review only, 2026-12-08).** The entries table doesn't check
  that positions have no gaps, though this file said so without naming who keeps them. The save, the
  only writer, rewrites a whole list at 1 to n, and the skill numbers entries itself, so a gap
  couldn't show. The rule above now says which part keeps them, and a test stores a shorter list
  and finds positions 1 to n with nothing left over. Migration 0015 is unchanged.
