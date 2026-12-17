// The only way to the business data in Neon. Every tool, page and queue message goes through withTenant.
//
// - One connection per call of withTenant, closed when it ends. A Worker keeps nothing between requests; the
//   pooling happens in Hyperdrive, in front of Neon.
// - Every call is one transaction: a read-only one at REPEATABLE READ for reads, so all of a read's statements
//   see one moment, and a plain BEGIN for changes. Right after BEGIN, setCompany (db/tenant.ts) sets the company
//   from the verified token, and the row-level security policies compare every row's org_id with it. The setting
//   ends with the transaction, so a reused connection carries nothing into the next call.
// - The 5 s statement timeout is a setting of the connector role (migration 0001), so it costs no statement here.
// - Queries are fixed text, made with the `sql` tag below, which refuses any interpolated value. query() always
//   sends the caller's company as $1, so a query can't forget it.
// - A connection that fails, times out or drops becomes DatabaseUnavailableError, with a reference. The log line
//   starts with the company, and no connection details reach the log, the model or the person.
import { env } from "cloudflare:workers";
import pg from "pg";
import { maskSecrets } from "../../db/mask.ts";
import { checkCompanyId, setCompany } from "../../db/tenant.ts";
import { inSpan } from "../observability/spans";
import type { TenantContext } from "../tenant";

declare const fixedText: unique symbol;

/** SQL text that was written in the code, never built from input. Make it with `sql`. */
export type FixedSql = { readonly text: string; readonly [fixedText]: true };

/**
 * Marks SQL text as fixed. Values go in as parameters ($1, $2, ...), never into the text: the type refuses
 * `${...}`, and so does the code, in case a cast gets past the type.
 */
export function sql(strings: TemplateStringsArray, ...values: never[]): FixedSql {
  if (values.length > 0 || strings.length !== 1) {
    throw new Error("SQL text must be fixed. Pass values as parameters ($1, $2, ...) instead.");
  }
  return { text: strings[0] } as FixedSql;
}

/** "read" opens a read-only transaction that sees one moment. "write" opens one that may change rows. */
export type Mode = "read" | "write";

/** Whose transaction it is, and the request it belongs to. A tool passes its whole context. */
export type TenantScope = Pick<TenantContext, "orgId" | "requestId">;

/** What a transaction can do: queries for the one company it was opened for. */
export interface TenantDb {
  /** Runs a query with the company as $1, then `rest` as $2, $3 and so on. */
  query<R extends Record<string, unknown>>(text: FixedSql, ...rest: unknown[]): Promise<R[]>;
}

/** What runInTenantTransaction needs from a database client. pg.Client has it. */
export interface TransactionClient {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

/** Why the database couldn't answer. */
export type UnavailableKind = "connect" | "timeout" | "dropped";

/** The database couldn't be reached, was too slow, or dropped the connection. Nothing was changed. */
export class DatabaseUnavailableError extends Error {
  override name = "DatabaseUnavailableError";
  /** The reference in the message and the log, so a person can match one to the other. */
  readonly reference: string;
  readonly kind: UnavailableKind;

  constructor(reference: string, kind: UnavailableKind) {
    super(`Stockroom's database isn't reachable right now. Nothing was changed. Try again in a moment. (ref ${reference})`);
    this.reference = reference;
    this.kind = kind;
  }
}

/**
 * A change's connection failed after COMMIT was sent, so the database may have saved it before the answer was
 * lost, or not. Trying again blindly could record the same delivery or order twice, so the message says to look
 * first; failedCallResult (src/tools/results.ts) adds where.
 */
export class OutcomeUnknownError extends Error {
  override name = "OutcomeUnknownError";
  /** The reference in the message and the log, so a person can match one to the other. */
  readonly reference: string;
  readonly kind: UnavailableKind;

  constructor(reference: string, kind: UnavailableKind) {
    super(
      "Stockroom's database stopped answering while this was being saved, so it may or may not have been saved. " +
        `Look before trying again. (ref ${reference})`,
    );
    this.reference = reference;
    this.kind = kind;
  }
}

/**
 * Runs `work` in one transaction with the company set, and closes the connection, whatever happens. This is the
 * only function in the Worker that opens a connection.
 */
export async function withTenant<T>(
  scope: TenantScope,
  mode: Mode,
  work: (db: TenantDb) => Promise<T>,
  hyperdrive: Pick<Hyperdrive, "connectionString"> = env.HYPERDRIVE,
): Promise<T> {
  // An invalid company never reaches the database, not even as a connection.
  checkCompanyId(scope.orgId);
  return inSpan("neon.transaction", { "tenant.org": scope.orgId, "db.mode": mode, "request.id": scope.requestId }, async () => {
    const client = new pg.Client({
      connectionString: hyperdrive.connectionString,
      connectionTimeoutMillis: 10_000,
      query_timeout: 8_000,
    });
    // Without a listener, a connection dropped between two queries would crash the Worker. With it, the next
    // query fails instead, and that failure is handled below.
    client.on("error", () => {});
    try {
      try {
        await client.connect();
      } catch (error) {
        throw unavailable(error, scope, "connect");
      }
      return await runInTenantTransaction(client, scope, mode, work);
    } finally {
      await client.end().catch(() => {});
    }
  });
}

/**
 * The part of withTenant between connecting and closing: BEGIN, the company, `work`, COMMIT. It takes a
 * connection that is already open, so a test can run many companies' calls on one connection, as Hyperdrive's
 * pool does.
 */
export async function runInTenantTransaction<T>(
  client: TransactionClient,
  scope: TenantScope,
  mode: Mode,
  work: (db: TenantDb) => Promise<T>,
): Promise<T> {
  checkCompanyId(scope.orgId);
  // Only an error the connection raised can mean the database couldn't answer. An error the work throws itself,
  // such as a "not found" naming a product called "closed", never does.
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
    await send(mode === "read" ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
    await setCompany({ query: send }, scope.orgId);
    const db: TenantDb = {
      // The caller states the rows' shape, because its fixed query text decides it.
      query: async <R extends Record<string, unknown>>(text: FixedSql, ...rest: unknown[]) =>
        (await send(text.text, [scope.orgId, ...rest])).rows as R[],
    };
    const result = await work(db);
    // From here on, a lost connection leaves the outcome unknown: the database may have committed just before the
    // answer was lost.
    commitSent = true;
    await send("COMMIT");
    return result;
  } catch (error) {
    const kind = typeof error === "object" && error !== null && fromConnection.has(error) ? unavailableKind(error) : undefined;
    // End the transaction, and the company setting with it, before the connection goes back to the pool or to the
    // caller. A dropped connection has no transaction left to end.
    if (kind !== "dropped") await client.query("ROLLBACK").catch(() => {});
    if (kind === undefined) throw error;
    if (commitSent && mode === "write") throw outcomeUnknown(error, scope, kind);
    throw unavailable(error, scope, kind);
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

/** Logs the failure, with the company first and connection details masked, and wraps it. */
function unavailable(error: unknown, scope: TenantScope, kind: UnavailableKind): DatabaseUnavailableError {
  const wrapped = new DatabaseUnavailableError(crypto.randomUUID(), kind);
  logFailure(error, scope, wrapped.reference, kind);
  return wrapped;
}

/** The same, for a change whose connection failed after COMMIT was sent. */
function outcomeUnknown(error: unknown, scope: TenantScope, kind: UnavailableKind): OutcomeUnknownError {
  const wrapped = new OutcomeUnknownError(crypto.randomUUID(), kind);
  logFailure(error, scope, wrapped.reference, kind, { outcome: "unknown" });
  return wrapped;
}

/** One log line: the company first, then the request, the reference, the kind and the masked cause. No rows. */
function logFailure(error: unknown, scope: TenantScope, ref: string, kind: UnavailableKind, extra: Record<string, string> = {}): void {
  console.error(
    JSON.stringify({
      org: scope.orgId,
      request: scope.requestId,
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
