// A company's playbook (step 10; data-model.md; research R4, R5 and R9).
//
// It lives in two tables of the company's own database (migration 0015), under the rules like every
// company row: company_playbooks holds the two monthly targets, and company_playbook_entries the
// product terms and sign-off steps, one row per item, in position order. A company with no row has
// never set a playbook.
//
// The company-playbook skill reads it straight from the database on every request, with no cached
// copy, so an admin's change shows on the very next request, and the currency label comes from the
// same read, so the text can't mix an old copy with a new one (research R5).

import { z } from "zod";
import { type TenantDb, sql } from "../sales/db";
import type { TenantContext } from "../tenant";
import { type RouterEnv, withTenant } from "./router";
import { type Currency, minorUnits, settingsFrom } from "./settings";

/** The limits, for the tool's input schema and the tests (data-model.md). */
export const PLAYBOOK_LIMITS = {
  productTerms: 10,
  signOffSteps: 8,
  entryCharacters: 200,
  orderTarget: 100_000,
} as const;

/** A company's playbook, as the skill shows it and the tool returns it. */
export interface CompanyPlaybook {
  /** Two decimals, as numeric(14,2) gives it, in the company's currency; null when not set. */
  monthly_revenue_target: string | null;
  monthly_order_target: number | null;
  /** In position order. */
  product_terms: string[];
  /** In position order. */
  sign_off_steps: string[];
  /** The UTC date (YYYY-MM-DD) of the last change; null when the company never set a playbook. */
  updated_at: string | null;
}

/** The playbook of a company that never set one: nothing set, never changed. */
export function emptyPlaybook(): CompanyPlaybook {
  return { monthly_revenue_target: null, monthly_order_target: null, product_terms: [], sign_off_steps: [], updated_at: null };
}

/** The playbook row as the database gives it. The table's checks make a bad row impossible. */
const StoredRow = z.strictObject({
  monthly_revenue_target: z.string().regex(/^\d{1,12}\.\d{2}$/).nullable(),
  monthly_order_target: z.int().min(1).max(PLAYBOOK_LIMITS.orderTarget).nullable(),
  updated_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const StoredEntry = z.strictObject({ kind: z.enum(["product_term", "sign_off_step"]), text: z.string() });

/** The company's playbook row, if it has one. The rules show each company only its own row anyway. */
const PLAYBOOK_OF_COMPANY = sql`
  SELECT monthly_revenue_target::text AS monthly_revenue_target, monthly_order_target,
         to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS updated_at
  FROM public.company_playbooks WHERE org_id = $1`;

/** The company's terms and steps, each list in its own order. */
const ENTRIES_OF_COMPANY = sql`
  SELECT kind, text FROM public.company_playbook_entries WHERE org_id = $1 ORDER BY kind, position`;

/** The company's playbook, in a transaction the caller opened: its rows, or the empty playbook. */
export async function playbookFrom(db: TenantDb): Promise<CompanyPlaybook> {
  const [row] = await db.query(PLAYBOOK_OF_COMPANY);
  if (row === undefined) return emptyPlaybook();
  const stored = StoredRow.parse(row);
  const entries = (await db.query(ENTRIES_OF_COMPANY)).map((entry) => StoredEntry.parse(entry));
  return {
    ...stored,
    product_terms: entries.filter((entry) => entry.kind === "product_term").map((entry) => entry.text),
    sign_off_steps: entries.filter((entry) => entry.kind === "sign_off_step").map((entry) => entry.text),
  };
}

/** A playbook with the currency its revenue target is labelled in. */
export interface PlaybookRead {
  playbook: CompanyPlaybook;
  currency: Currency;
}

/**
 * The company's playbook and currency, from its own database, in one read transaction. It passes on
 * the router's errors, such as DatabaseUnavailableError, already logged.
 */
export function readPlaybook(ctx: TenantContext, env: RouterEnv): Promise<PlaybookRead> {
  return withTenant(ctx, env, "read", async (db) => ({ playbook: await playbookFrom(db), currency: (await settingsFrom(db)).currency }));
}

/** The four parts an admin can change, in the order answers list them. */
export const PLAYBOOK_PARTS = ["monthly_revenue_target", "monthly_order_target", "product_terms", "sign_off_steps"] as const;
export type PlaybookPart = (typeof PLAYBOOK_PARTS)[number];

/** What a save changes: a part left out keeps its value; null clears a target and [] a list. */
export interface PlaybookChanges {
  monthly_revenue_target?: string | null;
  monthly_order_target?: number | null;
  product_terms?: string[];
  sign_off_steps?: string[];
}

/** The playbook before and after a save, its currency, and the parts whose value changed, in order. */
export interface SavedPlaybook {
  before: CompanyPlaybook;
  playbook: CompanyPlaybook;
  currency: Currency;
  changed: PlaybookPart[];
}

/**
 * The company's lock for its playbook, held until the save's transaction ends, so two saves never
 * interleave: not even a company's first two, when there is no row yet to lock (review round 1).
 * Its first key, 10, stands for playbooks, as 6 does for order numbers; its second is the company.
 */
const LOCK_PLAYBOOK = sql`SELECT pg_advisory_xact_lock(10, hashtext($1))`;

/**
 * Adds the company's row, or changes it. $2 and $3 are the new targets, null for a part not sent;
 * $5 and $6 say which were sent, so a target not sent keeps its stored value even when another save
 * added the row first.
 */
const SAVE_PLAYBOOK = sql`
  INSERT INTO public.company_playbooks AS p (org_id, monthly_revenue_target, monthly_order_target, updated_by)
  VALUES ($1, $2::numeric, $3::integer, $4)
  ON CONFLICT (org_id) DO UPDATE SET
    monthly_revenue_target = CASE WHEN $5::boolean THEN EXCLUDED.monthly_revenue_target ELSE p.monthly_revenue_target END,
    monthly_order_target = CASE WHEN $6::boolean THEN EXCLUDED.monthly_order_target ELSE p.monthly_order_target END,
    updated_at = now(),
    updated_by = EXCLUDED.updated_by`;

/** Removes one of the company's lists: $2 is the kind. */
const REMOVE_ENTRIES = sql`DELETE FROM public.company_playbook_entries WHERE org_id = $1 AND kind = $2`;

/** Adds one list, at positions 1 to n, in the order given: $2 is the kind, $3 the items. */
const ADD_ENTRIES = sql`
  INSERT INTO public.company_playbook_entries (org_id, kind, position, text)
  SELECT $1, $2, item.position::smallint, item.text
  FROM unnest($3::text[]) WITH ORDINALITY AS item(text, position)`;

/** The kind each list is stored under. */
const KIND = { product_terms: "product_term", sign_off_steps: "sign_off_step" } as const;

/**
 * Saves the parts given, in one write transaction, as `ctx.userId`. When no value would change,
 * nothing is written, so the time of the last change stays. The lists given are rewritten whole.
 */
export function savePlaybook(ctx: TenantContext, env: RouterEnv, changes: PlaybookChanges): Promise<SavedPlaybook> {
  return withTenant(ctx, env, "write", async (db) => {
    await db.query(LOCK_PLAYBOOK);
    const before = await playbookFrom(db);
    const { currency } = await settingsFrom(db);
    const changed = PLAYBOOK_PARTS.filter((part) => changes[part] !== undefined && !samePart(part, before, changes));
    if (changed.length === 0) return { before, playbook: before, currency, changed };

    await db.query(
      SAVE_PLAYBOOK,
      changes.monthly_revenue_target ?? null,
      changes.monthly_order_target ?? null,
      ctx.userId,
      changes.monthly_revenue_target !== undefined,
      changes.monthly_order_target !== undefined,
    );
    for (const part of ["product_terms", "sign_off_steps"] as const) {
      const items = changes[part];
      if (items === undefined || !changed.includes(part)) continue;
      await db.query(REMOVE_ENTRIES, KIND[part]);
      if (items.length > 0) await db.query(ADD_ENTRIES, KIND[part], items);
    }
    return { before, playbook: await playbookFrom(db), currency, changed };
  });
}

/** Whether the value sent for `part` is the stored one. Amounts compare as amounts: 2500 is 2500.00. */
function samePart(part: PlaybookPart, stored: CompanyPlaybook, sent: PlaybookChanges): boolean {
  if (part === "monthly_revenue_target") {
    const [was, now] = [stored.monthly_revenue_target, sent.monthly_revenue_target ?? null];
    return was === null || now === null ? was === now : minorUnits(was) === minorUnits(now);
  }
  if (part === "monthly_order_target") return stored.monthly_order_target === (sent.monthly_order_target ?? null);
  const [was, now] = [stored[part], sent[part] ?? []];
  return was.length === now.length && was.every((item, index) => item === now[index]);
}
