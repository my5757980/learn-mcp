// The only way the tools reach the sales data in Neon (README prompt 6; research R1; FR-022,
// FR-023, and FR-025's rule that no business rows reach a log or an error).
//
// - One connection per tool call, closed when the call ends. A Worker keeps nothing between
//   requests; the pooling happens in Hyperdrive, in front of Neon.
// - Every call is one transaction: a read-only one at REPEATABLE READ for the read tools, so all of
//   a read's statements see one moment (step 10, review round 1), and BEGIN for create_order.
//   Right after BEGIN, setCompany (db/tenant.ts) sets the company from the verified token, and the
//   row-level security policies compare every row's org_id with it. The setting ends with the
//   transaction, so a reused connection carries nothing into the next call.
// - The 5 s statement timeout is a setting of the connector role (migration 0007), so it costs no
//   statement here.
// - Queries are fixed text, made with the `sql` tag below, which refuses any interpolated value.
//   query() always sends the caller's company as $1, so a business query can't forget it.
// - A connection that fails, times out or drops becomes DatabaseUnavailableError, with a
//   reference. The log line starts with the company, and no connection details reach the log,
//   the model or the person.
import pg from "pg";
import { maskSecrets } from "../../db/mask.ts";
import { checkCompanyId, setCompany } from "../../db/tenant.ts";

declare const fixedText: unique symbol;

/** SQL text that was written in the code, never built from input. Make it with `sql`. */
export type FixedSql = { readonly text: string; readonly [fixedText]: true };

/**
 * Marks SQL text as fixed. Values go in as parameters ($1, $2, ...), never into the text: the
 * type refuses `${...}`, and so does the code, in case a cast gets past the type.
 */
export function sql(strings: TemplateStringsArray, ...values: never[]): FixedSql {
  if (values.length > 0 || strings.length !== 1) {
    throw new Error("SQL text must be fixed. Pass values as parameters ($1, $2, ...) instead.");
  }
  return { text: strings[0] } as FixedSql;
}

/** What a tool call runs in: where to connect, the company from the token, and the mode. Only
 * src/tenancy/router.ts builds one, from the company's own Hyperdrive binding. */
export interface TenantConnection {
  /** Where to connect: the connection string of the Hyperdrive binding the router picked. */
  connectionString: string;
  /** The company from the verified token (the tenant context's orgId), never from tool input. */
  orgId: string;
  /** "read" opens a read-only REPEATABLE READ transaction, for the read tools. "write" opens BEGIN. */
  mode: "read" | "write";
  /**
   * The request this call belongs to (the tenant context's requestId), for the log lines. The
   * router always sets it; only tests that call forTenant directly leave it out.
   */
  requestId?: string;
}

/** What runInTenantTransaction needs from a database client. pg.Client has it. */
export interface TransactionClient {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

/** What a database call can do: business queries for the company, and catalog reads. */
export interface TenantDb {
  /** Runs a business query with the company as $1, then `rest` as $2, $3 and so on. */
  query<R extends Record<string, unknown>>(text: FixedSql, ...rest: unknown[]): Promise<R[]>;
  /**
   * Runs a query with no values at all. Only src/sales/schema-info.ts uses it, to read the
   * catalog (table and column names), which is the same for every company.
   */
  catalog<R extends Record<string, unknown>>(text: FixedSql): Promise<R[]>;
}

/** Why the database couldn't answer. */
export type UnavailableKind = "connect" | "timeout" | "dropped";

/** The database couldn't be reached, was too slow, or dropped the connection. Worth a retry. */
export class DatabaseUnavailableError extends Error {
  override name = "DatabaseUnavailableError";
  /** The reference in the message and the log, so a person can match one to the other. */
  readonly reference: string;
  readonly kind: UnavailableKind;

  constructor(reference: string, kind: UnavailableKind) {
    super(`The sales database isn't reachable right now. Try again in a moment. (ref ${reference})`);
    this.reference = reference;
    this.kind = kind;
  }
}

/**
 * A write's connection failed after COMMIT was sent, so the database may have saved it before the
 * answer was lost, or not. Retrying blindly could save the order twice, so the message says to
 * check first (contracts/mcp-tools.md). Only write mode raises it; create_order is its one user.
 */
export class OrderOutcomeUnknownError extends Error {
  override name = "OrderOutcomeUnknownError";
  /** The reference in the message and the log, so a person can match one to the other. */
  readonly reference: string;
  readonly kind: UnavailableKind;

  constructor(reference: string, kind: UnavailableKind) {
    super(
      "The sales database stopped answering while the order was being saved, so it may or may not have been saved. " +
        `Check list_orders for this customer before trying again. (ref ${reference})`,
    );
    this.reference = reference;
    this.kind = kind;
  }
}

/**
 * Opens a connection, runs `work` in one transaction for the company `ctx.orgId`, and closes the
 * connection, whatever happens. Every tool's database work goes through here.
 */
export async function forTenant<T>(ctx: TenantConnection, work: (db: TenantDb) => Promise<T>): Promise<T> {
  // An invalid company never reaches the database, not even as a connection.
  checkCompanyId(ctx.orgId);
  return withClient(ctx, (client) => runInTenantTransaction(client, ctx, work));
}

/** Opens a connection, runs `work` on it and closes it, whatever happens. */
async function withClient<T>(ctx: LogScope & { connectionString: string }, work: (client: pg.Client) => Promise<T>): Promise<T> {
  // No application_name: Neon then shows these connections as "Cloudflare Hyperdrive" (research
  // R17), which is how the live check tells that the Worker came through Hyperdrive.
  const client = new pg.Client({
    connectionString: ctx.connectionString,
    connectionTimeoutMillis: 10_000,
    query_timeout: 8_000,
  });
  // Without a listener, a connection dropped between two queries would crash the Worker. With
  // it, the next query fails instead, and that failure is handled below.
  client.on("error", () => {});
  try {
    try {
      await client.connect();
    } catch (error) {
      throw unavailable(error, ctx, "connect");
    }
    return await work(client);
  } finally {
    await client.end().catch(() => {});
  }
}

/** $1 a Checkout session's ID, or the ID of the subscription it started. */
const COMPANY_FOR_CHECKOUT = sql`SELECT public.company_for_checkout($1) AS org_id`;

/**
 * Step 20: the one question asked with no company set (ARCHITECTURE.md, R2). A Stripe webhook names no
 * company we can trust, so the company is looked up from our own record of the Checkout session, with
 * the one function the database has for that (migration 0021). It gives back a company's ID, or null,
 * and nothing else. The caller then opens an ordinary transaction for that company.
 */
export async function lookUpCheckoutCompany(
  connection: Pick<TenantConnection, "connectionString" | "requestId">,
  reference: string,
): Promise<string | null> {
  const scope = { orgId: null, requestId: connection.requestId, connectionString: connection.connectionString };
  return withClient(scope, async (client) => {
    try {
      const { rows } = await client.query<{ org_id: string | null }>(COMPANY_FOR_CHECKOUT.text, [reference]);
      return rows[0]?.org_id ?? null;
    } catch (error) {
      const kind = unavailableKind(error);
      throw kind === undefined ? error : unavailable(error, scope, kind);
    }
  });
}

/**
 * The part of forTenant between connecting and closing: BEGIN, the company, `work`, COMMIT. It
 * takes a connection that is already open, so a test can run many calls on one connection
 * (SC-008), as Hyperdrive's pool does.
 */
export async function runInTenantTransaction<T>(
  client: TransactionClient,
  ctx: Pick<TenantConnection, "orgId" | "mode" | "requestId">,
  work: (db: TenantDb) => Promise<T>,
): Promise<T> {
  // Before any statement is sent.
  checkCompanyId(ctx.orgId);
  // Only an error the connection raised can mean the database couldn't answer. An error the work
  // throws itself, such as create_order's "not found" naming a product called "closed", never does.
  const fromConnection = new WeakSet<object>();
  const send = async (text: string, values?: unknown[]) => {
    try {
      return await client.query(text, values);
    } catch (error) {
      if (typeof error === "object" && error !== null) fromConnection.add(error);
      throw error;
    }
  };
  let commitSent = false;
  try {
    // A read sees one snapshot from its first statement on, so a save that commits halfway through
    // it can't give it the old half of one thing and the new half of another.
    await send(ctx.mode === "read" ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
    await setCompany({ query: send }, ctx.orgId);
    const db: TenantDb = {
      // The caller states the rows' shape, because its fixed query text decides it.
      query: async <R extends Record<string, unknown>>(text: FixedSql, ...rest: unknown[]) =>
        (await send(text.text, [ctx.orgId, ...rest])).rows as R[],
      catalog: async <R extends Record<string, unknown>>(text: FixedSql) => (await send(text.text)).rows as R[],
    };
    const result = await work(db);
    // From here on, a lost connection leaves the outcome unknown: the database may have committed
    // just before the answer was lost.
    commitSent = true;
    await send("COMMIT");
    return result;
  } catch (error) {
    const kind = typeof error === "object" && error !== null && fromConnection.has(error) ? unavailableKind(error) : undefined;
    // End the transaction, and the company setting with it, before the connection goes back to
    // the pool or to the caller. A dropped connection has no transaction left to end.
    if (kind !== "dropped") await client.query("ROLLBACK").catch(() => {});
    if (kind !== undefined) {
      if (commitSent && ctx.mode === "write") throw outcomeUnknown(error, ctx, kind);
      throw unavailable(error, ctx, kind);
    }
    throw error;
  }
}

/** Whether an error means the database couldn't answer, and why. Undefined for anything else. */
function unavailableKind(error: unknown): UnavailableKind | undefined {
  const code = errorCode(error);
  // 57014: the statement timeout cancelled the query. pg's own query_timeout has no code.
  if (code === "57014" || /query read timeout/i.test(errorMessage(error))) return "timeout";
  // Class 08 is "connection exception"; 57P01 to 57P05 mean the server is going away.
  if (code !== undefined && (code.startsWith("08") || /^57P0[1-5]$/.test(code))) return "dropped";
  // No SQLSTATE at all: the socket itself failed or closed.
  if (code === undefined || /^E[A-Z]+$/.test(code)) {
    if (/connection|terminated|socket|network|closed|ECONN|timeout/i.test(errorMessage(error))) return "dropped";
  }
  return undefined;
}

/** Who a log line is about: the company (null before it is known), and the request when there is one. */
type LogScope = { orgId: string | null; requestId?: string };

/** Logs the failure, with the company first and connection details masked, and wraps it. */
function unavailable(error: unknown, scope: LogScope, kind: UnavailableKind): DatabaseUnavailableError {
  const wrapped = new DatabaseUnavailableError(crypto.randomUUID(), kind);
  logFailure(error, scope, wrapped.reference, kind);
  return wrapped;
}

/** The same, for a write whose connection failed after COMMIT was sent. */
function outcomeUnknown(error: unknown, scope: LogScope, kind: UnavailableKind): OrderOutcomeUnknownError {
  const wrapped = new OrderOutcomeUnknownError(crypto.randomUUID(), kind);
  logFailure(error, scope, wrapped.reference, kind, { outcome: "unknown" });
  return wrapped;
}

/**
 * One log line: the company first, then the request, the reference, the kind and the masked cause.
 * No rows.
 */
function logFailure(error: unknown, scope: LogScope, ref: string, kind: UnavailableKind, extra: Record<string, string> = {}): void {
  console.error(
    JSON.stringify({
      org: scope.orgId,
      request: scope.requestId ?? null,
      event: "db_error",
      ref,
      kind,
      ...extra,
      code: errorCode(error) ?? null,
      message: maskSecrets(errorMessage(error)).slice(0, 300),
    }),
  );
}

function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
