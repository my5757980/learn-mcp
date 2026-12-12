// A company's settings (FR-021 to FR-027; research R9 and R10; data-model.md).
//
// They live in the company_settings table of the company's own database (migration 0012), under the
// rules like every company row, so a dedicated company's settings stay in its dedicated database. A
// company with no row gets the defaults. Every tool that shows an amount reads them, so they are
// cached in KV under org:<orgId>:settings for 60 seconds, KV's shortest expiry. An update deletes
// that copy once its transaction has ended, so the next read, by anyone in the company, fetches the
// new values.
//
// The currency is only a label. No amount is ever converted: the same numbers show with a new code.

import { z } from "zod";
import { type TenantDb, sql } from "../sales/db";
import { type TenantContext, tenantKey } from "../tenant";
import { type RouterEnv, withTenant } from "./router";
import { readCache } from "./tier";

/** The currencies a company can label its amounts with. */
export const CURRENCIES = ["PKR", "USD", "EUR", "GBP", "AED", "SAR"] as const;
export type Currency = (typeof CURRENCIES)[number];

/** The months, by number less one: MONTH_NAMES[0] is January. */
export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** A sales threshold as the tool takes it: up to 12 digits, then up to 2 decimals. */
export const THRESHOLD_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;

/** The settings, as stored. A threshold has two decimals, as numeric(14,2) gives it, or is null. */
export interface CompanySettings {
  currency: Currency;
  fiscal_year_start: number;
  sales_threshold: string | null;
}

/** What a company with no row gets: PKR, a fiscal year from July, and no threshold. */
export const DEFAULT_SETTINGS: Readonly<CompanySettings> = { currency: "PKR", fiscal_year_start: 7, sales_threshold: null };

/** How long the cached copy is kept, in seconds: KV's shortest expiry. */
export const SETTINGS_CACHE_SECONDS = 60;

/** What the settings need: the company's database, through the router, and the cache. */
export interface SettingsEnv extends RouterEnv {
  CACHE: KVNamespace;
}

/** The settings as the cache and the database hold them. Anything else in the cache is ignored. */
const StoredSettings = z.strictObject({
  currency: z.enum(CURRENCIES),
  fiscal_year_start: z.int().min(1).max(12),
  sales_threshold: z.string().regex(/^\d{1,12}\.\d{2}$/).nullable(),
});

/** The company's row, if it has one. The rules show each company only its own row anyway. */
const SETTINGS_OF_COMPANY = sql`
  SELECT currency, fiscal_year_start, sales_threshold::text AS sales_threshold
  FROM public.company_settings WHERE org_id = $1`;

/** The same row, locked until the update's transaction ends, so two updates can't interleave. */
const LOCK_SETTINGS = sql`
  SELECT currency, fiscal_year_start, sales_threshold::text AS sales_threshold
  FROM public.company_settings WHERE org_id = $1 FOR UPDATE`;

/**
 * Adds the company's row, or changes it. $2 to $4 are the new values, the defaults for a field not
 * sent; $6 to $8 say which fields were sent, so a field not sent keeps its stored value even when
 * another update added the row first.
 */
const SAVE_SETTINGS = sql`
  INSERT INTO public.company_settings AS s (org_id, currency, fiscal_year_start, sales_threshold, updated_by)
  VALUES ($1, $2, $3, $4::numeric, $5)
  ON CONFLICT (org_id) DO UPDATE SET
    currency = CASE WHEN $6::boolean THEN EXCLUDED.currency ELSE s.currency END,
    fiscal_year_start = CASE WHEN $7::boolean THEN EXCLUDED.fiscal_year_start ELSE s.fiscal_year_start END,
    sales_threshold = CASE WHEN $8::boolean THEN EXCLUDED.sales_threshold ELSE s.sales_threshold END,
    updated_at = now(),
    updated_by = EXCLUDED.updated_by
  RETURNING currency, fiscal_year_start, sales_threshold::text AS sales_threshold`;

/** The company's settings, in a transaction the caller opened: its row, or the defaults. */
export async function settingsFrom(db: TenantDb): Promise<CompanySettings> {
  const [row] = await db.query(SETTINGS_OF_COMPANY);
  // The table's checks make a bad row impossible; parse() would still refuse one, loudly.
  return row === undefined ? { ...DEFAULT_SETTINGS } : StoredSettings.parse(row);
}

/**
 * The company's settings: the cached copy, or the company's database, whose answer is then cached.
 * It passes on the router's errors, such as DatabaseUnavailableError, already logged.
 */
export async function readSettings(ctx: TenantContext, env: SettingsEnv): Promise<CompanySettings> {
  const key = tenantKey(ctx, "settings");
  const cached = StoredSettings.safeParse(await readCache(env.CACHE, key));
  if (cached.success) return cached.data;

  const settings = await withTenant(ctx, env, "read", settingsFrom);
  await env.CACHE.put(key, JSON.stringify(settings), { expirationTtl: SETTINGS_CACHE_SECONDS }).catch(() => {
    // A failed cache write only costs the next call a query.
  });
  return settings;
}

/** The fields an update can change. A field left out keeps its value; a null threshold clears it. */
export interface SettingsChanges {
  currency?: Currency;
  fiscal_year_start?: number;
  sales_threshold?: string | null;
}

/** The settings before and after an update, and the fields whose value changed, in order. */
export interface SavedSettings {
  before: CompanySettings;
  settings: CompanySettings;
  changed: (keyof CompanySettings)[];
}

const FIELDS = ["currency", "fiscal_year_start", "sales_threshold"] as const;

/**
 * Saves the fields given, in one write transaction, as `ctx.userId`. When no value would change,
 * nothing is written. After the transaction, whatever its outcome, the cached copy is deleted, so
 * the next read goes to the database. The old values can still show for up to 60 seconds, the
 * cache's expiry, in two cases: a read that began before the update committed caches them again just
 * after the delete, or the delete fails, which is logged with the company and the request.
 */
export async function saveSettings(ctx: TenantContext, env: SettingsEnv, changes: SettingsChanges): Promise<SavedSettings> {
  try {
    return await withTenant(ctx, env, "write", async (db) => {
      const [row] = await db.query(LOCK_SETTINGS);
      const before = row === undefined ? { ...DEFAULT_SETTINGS } : StoredSettings.parse(row);
      const changed = FIELDS.filter((field) => changes[field] !== undefined && !sameValue(field, before, changes));
      if (changed.length === 0) return { before, settings: before, changed };

      const [after] = await db.query(
        SAVE_SETTINGS,
        changes.currency ?? DEFAULT_SETTINGS.currency,
        changes.fiscal_year_start ?? DEFAULT_SETTINGS.fiscal_year_start,
        changes.sales_threshold === undefined ? DEFAULT_SETTINGS.sales_threshold : changes.sales_threshold,
        ctx.userId,
        changes.currency !== undefined,
        changes.fiscal_year_start !== undefined,
        changes.sales_threshold !== undefined,
      );
      return { before, settings: StoredSettings.parse(after), changed };
    });
  } finally {
    await env.CACHE.delete(tenantKey(ctx, "settings")).catch((error: unknown) => {
      console.error(
        JSON.stringify({
          org: ctx.orgId,
          request: ctx.requestId,
          event: "settings_cache_not_cleared",
          kind: error instanceof Error ? error.name : typeof error,
        }),
      );
    });
  }
}

/** Whether the value sent for `field` is the stored one. Thresholds compare as amounts: 10000 is 10000.00. */
function sameValue(field: (typeof FIELDS)[number], stored: CompanySettings, sent: SettingsChanges): boolean {
  if (field === "sales_threshold" && stored.sales_threshold !== null && typeof sent.sales_threshold === "string") {
    return minorUnits(stored.sales_threshold) === minorUnits(sent.sales_threshold);
  }
  return stored[field] === sent[field];
}

/** The month's name, for a month number from 1 to 12. */
export function monthName(month: number): string {
  return MONTH_NAMES[month - 1];
}

/**
 * Whether an order counts as large: the company has a threshold, and the order's total is at or
 * above it. Both are compared exactly, as whole hundredths in BigInt, never as floating point, so
 * 9999.99 is never rounded up to 10000.00 (research R10).
 */
export function isLarge(total: string, threshold: string | null): boolean {
  return threshold !== null && minorUnits(total) >= minorUnits(threshold);
}

/**
 * An amount with up to two decimals, such as "10000.5", as whole hundredths: 1000050n. Exported for
 * the playbook's revenue target (src/tenancy/playbook.ts), which compares amounts the same way.
 */
export function minorUnits(amount: string): bigint {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * 100n + BigInt(`${fraction}00`.slice(0, 2));
}
