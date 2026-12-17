// The tenant router (research R5; TENANCY.md): the only file that reads a Hyperdrive binding.
//
// Tools never pick a database. They call withTenant with the request's tenant context, and the
// router picks the connection from the context's tier:
// - shared: the shared database (HYPERDRIVE), where row-level security keeps companies apart
// - dedicated: the company's own database, through the binding its tier record names, looked up in
//   the fixed list below. A name the list doesn't have is an error, never the shared database.
// - unknown: the tier couldn't be read on this request, so no database is guessed.
//
// Either way the work runs through forTenant (src/sales/db.ts): one transaction with the company
// set, so the rules apply in a dedicated database too, as a second guard.
//
// Step 17: each transaction runs in a `neon.transaction` span (src/observability/spans.ts) that says
// which company, which tier, read or write, and the request, so a trace shows every trip to Neon.

import { inSpan } from "../observability/spans";
import { DatabaseUnavailableError, type TenantDb, forTenant, lookUpCheckoutCompany } from "../sales/db";
import type { TenantContext } from "../tenant";

/**
 * What the router needs to open a company's transaction: the company, its tier and the request. A
 * tool passes its whole context; the step 12 queue consumer, which has no token and no role, passes
 * these three, built from a batch's envelope and the tier lookup (specs/step-12-queues/research.md R14).
 */
export type TenantScope = Pick<TenantContext, "orgId" | "tier" | "requestId">;

/** The bindings the router may read. */
export interface RouterEnv {
  /** The shared database. */
  HYPERDRIVE: Hyperdrive;
  /** saffron-retail's own database, tenant_saffron. */
  HYPERDRIVE_SAFFRON: Hyperdrive;
}

/** The one binding the tier lookup needs: the shared database, where the tenants table lives. */
export type SharedDatabaseEnv = Pick<RouterEnv, "HYPERDRIVE">;

/**
 * A tier record names a database the code doesn't know, so the company's data can't be reached
 * safely. The message is for the person; the log line says which name it was.
 */
export class TenantSetupError extends Error {
  override name = "TenantSetupError";
  /** The reference in the message and the log, so a person can match one to the other. */
  readonly reference: string;

  constructor(reference: string) {
    super(`This company's data isn't set up correctly. Contact Stockroom support. (ref ${reference})`);
    this.reference = reference;
  }
}

/**
 * The fixed list of dedicated databases: a tier record's binding name, to the binding. A switch on
 * known names, never env[name], so a name read from a database row can't pick any other binding,
 * such as the shared one. A new dedicated company needs a line here, a binding in
 * cloudflare.config.ts and its own Hyperdrive configuration in every environment (environments.ts).
 */
function dedicatedBinding(env: RouterEnv, name: string): Hyperdrive | undefined {
  switch (name) {
    case "HYPERDRIVE_SAFFRON":
      return env.HYPERDRIVE_SAFFRON;
    default:
      return undefined;
  }
}

/** The connection string for the context's tier, or the error that refuses the call. */
function connectionFor(ctx: TenantScope, env: RouterEnv): string {
  const { tier } = ctx;
  switch (tier.kind) {
    case "shared":
      return env.HYPERDRIVE.connectionString;
    case "dedicated": {
      const binding = dedicatedBinding(env, tier.binding);
      if (binding === undefined) throw setupError(ctx, tier.binding);
      return binding.connectionString;
    }
    case "unknown":
      // The failed lookup already logged this reference, with the company and the request.
      throw new DatabaseUnavailableError(tier.reference, "connect");
  }
}

/** Logs the unknown binding name with the company first, and builds the error. */
function setupError(ctx: TenantScope, binding: string): TenantSetupError {
  const error = new TenantSetupError(crypto.randomUUID());
  console.error(
    JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "tenant_setup_error", ref: error.reference, binding }),
  );
  return error;
}

/**
 * Runs `work` in one transaction on the company's own database, with the company set. Every tool's
 * database work goes through here. "read" opens a read-only transaction; "write" is for create_order
 * and update_company_settings. Step 12's queue consumer writes its batches through here too.
 */
export async function withTenant<T>(
  ctx: TenantScope,
  env: RouterEnv,
  mode: "read" | "write",
  work: (db: TenantDb) => Promise<T>,
): Promise<T> {
  return inSpan("neon.transaction", { "tenant.org": ctx.orgId, "tenant.tier": ctx.tier.kind, "db.mode": mode, "request.id": ctx.requestId }, () =>
    forTenant({ connectionString: connectionFor(ctx, env), orgId: ctx.orgId, mode, requestId: ctx.requestId }, work),
  );
}

/**
 * Runs `work` on the shared database, with the company set, whatever the company's tier is. Two things
 * live only there: the tenants table, which the tier lookup reads to learn which database to use, and,
 * from step 20, the plans and each company's plan (src/billing/). "write" is for billing alone.
 */
export async function withSharedDatabase<T>(
  scope: Pick<TenantContext, "orgId" | "requestId">,
  env: SharedDatabaseEnv,
  work: (db: TenantDb) => Promise<T>,
  mode: "read" | "write" = "read",
): Promise<T> {
  return inSpan("neon.transaction", { "tenant.org": scope.orgId, "tenant.tier": "shared", "db.mode": mode, "request.id": scope.requestId }, () =>
    forTenant({ connectionString: env.HYPERDRIVE.connectionString, orgId: scope.orgId, mode, requestId: scope.requestId }, work),
  );
}

/**
 * Step 20: the company that a Checkout session we made (or the subscription it started) belongs to, or
 * null. Only Stripe's webhook calls it, and it is the webhook's only source for the company
 * (src/billing/webhook.ts). The answer is a company's ID and nothing more.
 */
export async function companyForCheckout(env: SharedDatabaseEnv, reference: string, requestId: string): Promise<string | null> {
  return inSpan("neon.lookup", { "tenant.tier": "shared", "db.mode": "read", "request.id": requestId }, () =>
    lookUpCheckoutCompany({ connectionString: env.HYPERDRIVE.connectionString, requestId }, reference),
  );
}
