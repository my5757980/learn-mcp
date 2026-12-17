// A company's settings: the currency on its amounts, and the largest purchase order that needs no approval.
//
// They are rows of the company like any other, read in the same transaction as the work that uses them. There is no
// cache, so a change counts from the next call, and a limit can't be out of date while an order is being made. The
// company's name isn't here: people and companies are in D1 (src/auth/companies.ts).

import { z } from "zod";
import { CURRENCIES, type Currency, compareAmounts, formatMoney } from "../shared/money";
import { type TenantDb, sql } from "./db";

/** The settings as stored. The limit has two decimals, as numeric(14, 2) gives it. */
const Settings = z.strictObject({
  currency: z.enum(CURRENCIES),
  approval_limit: z.string().regex(/^\d{1,12}\.\d{2}$/),
});
export type CompanySettings = z.infer<typeof Settings>;

/** What a company gets that never changed a setting: PKR, and every order waits for a manager. */
export const DEFAULT_SETTINGS: Readonly<CompanySettings> = { currency: "PKR", approval_limit: "0.00" };

const SETTINGS_OF_COMPANY = sql`
  SELECT currency, approval_limit::text AS approval_limit FROM public.company_settings WHERE org_id = $1`;

/** Adds the row, or changes it. A NULL keeps what is there, or takes the default in a new row. */
const SAVE_SETTINGS = sql`
  INSERT INTO public.company_settings AS s (org_id, currency, approval_limit)
  VALUES ($1, coalesce($2, 'PKR'), coalesce($3::numeric, 0))
  ON CONFLICT (org_id) DO UPDATE SET
    currency = coalesce($2, s.currency),
    approval_limit = coalesce($3::numeric, s.approval_limit)
  RETURNING currency, approval_limit::text AS approval_limit`;

/** The company's settings, in a transaction the caller opened. */
export async function readSettings(db: TenantDb): Promise<CompanySettings> {
  const [row] = await db.query(SETTINGS_OF_COMPANY);
  return row === undefined ? { ...DEFAULT_SETTINGS } : Settings.parse(row);
}

/** What an update can change. A field left out keeps its value. */
export interface SettingsChanges {
  currency?: Currency | undefined;
  approval_limit?: string | undefined;
}

/** Saves the fields given, and returns the settings as they are after it. */
export async function saveSettings(db: TenantDb, changes: SettingsChanges): Promise<CompanySettings> {
  const [row] = await db.query(SAVE_SETTINGS, changes.currency ?? null, changes.approval_limit ?? null);
  return Settings.parse(row);
}

/** Whether an order of `total` is above the limit, so that it waits for a manager. Compared exactly. */
export function isAboveLimit(total: string, settings: CompanySettings): boolean {
  return compareAmounts(total, settings.approval_limit) > 0;
}

/** What the limit means, in a sentence. */
export function describeLimit(settings: CompanySettings): string {
  return /[1-9]/.test(settings.approval_limit)
    ? `A purchase order above ${formatMoney(settings.approval_limit, settings.currency)} waits for a manager's approval.`
    : "Every purchase order waits for a manager's approval.";
}
