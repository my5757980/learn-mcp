// A company's tier: where its business rows live (research R3; data-model.md).
//
// The answer is in the tenants table of the shared database (migration 0011). A company with no row
// is shared, so every company made at sign-up is shared with no setup. The answer is cached in KV
// under org:<orgId>:tier for 5 minutes, which saves a query on most calls. Moving a company between
// tiers is out of scope for this step, so a 5-minute-old answer is always still right.

import { z } from "zod";
import { sql } from "../sales/db";
import { BINDING_PATTERN, type Tier, tenantKey } from "../tenant";
import { type SharedDatabaseEnv, withSharedDatabase } from "./router";

/** How long a cached tier is kept, in seconds. */
export const TIER_CACHE_SECONDS = 300;

/** A tier the lookup can answer: the guard turns a failed lookup into "unknown" itself. */
export type KnownTier = Exclude<Tier, { kind: "unknown" }>;

/** What the tier lookup needs: the shared database and the cache. */
export interface TierEnv extends SharedDatabaseEnv {
  CACHE: KVNamespace;
}

/** The cached value, as data-model.md gives it. Anything else in the cache is ignored. */
const CachedTier = z.discriminatedUnion("tier", [
  z.strictObject({ tier: z.literal("shared") }),
  z.strictObject({ tier: z.literal("dedicated"), binding: z.string().regex(BINDING_PATTERN) }),
]);
type CachedTier = z.infer<typeof CachedTier>;

/** The company's row, if it has one. The rules show each company only its own row anyway. */
const TIER_OF_COMPANY = sql`SELECT tier, database_binding FROM public.tenants WHERE org_id = $1`;

/**
 * The company's tier, from the cache or the tenants table. It throws if the company ID isn't safe
 * (before any lookup), and passes on forTenant's DatabaseUnavailableError when the shared database
 * can't answer, already logged with the company and the request.
 */
export async function resolveTier(env: TierEnv, scope: { orgId: string; requestId: string }): Promise<KnownTier> {
  const key = tenantKey(scope, "tier");
  const cached = CachedTier.safeParse(await readCache(env.CACHE, key));
  if (cached.success) return tierOf(cached.data);

  const rows = await withSharedDatabase(scope, env, ({ query }) =>
    query<{ tier: string; database_binding: string | null }>(TIER_OF_COMPANY),
  );
  const row = rows[0];
  // The table's checks make a bad row impossible; parse() would still refuse one, loudly.
  const record = CachedTier.parse(
    row === undefined || row.tier === "shared" ? { tier: "shared" } : { tier: row.tier, binding: row.database_binding },
  );
  await env.CACHE.put(key, JSON.stringify(record), { expirationTtl: TIER_CACHE_SECONDS }).catch(() => {
    // A failed cache write only costs the next call a query.
  });
  return tierOf(record);
}

/**
 * The cached value, or undefined when there is none, it isn't JSON, or the cache didn't answer.
 * The company settings (src/tenancy/settings.ts) read their copy the same way.
 */
export async function readCache(cache: KVNamespace, key: string): Promise<unknown> {
  try {
    const text = await cache.get(key);
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

function tierOf(record: CachedTier): KnownTier {
  return record.tier === "shared" ? { kind: "shared" } : { kind: "dedicated", binding: record.binding };
}
