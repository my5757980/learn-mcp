// The only way the Worker reads the sales data in Neon (research R2, R3 and R13; FR-024, FR-025).
//
// - One connection per tool call, closed when the call ends. A Worker keeps nothing between
//   requests, so there is no pool to share (step 6 puts Hyperdrive in front for that).
// - Every call is one read-only transaction with a 5 s statement timeout, on top of the read-only
//   database account (migration 0006). A bug can't write, and a slow query can't hang a call.
// - Queries are fixed text, made with the `sql` tag below, which refuses any interpolated value.
//   query() always sends the caller's company as $1, so a business query can't forget it.
// - A connection that fails, times out or drops becomes DatabaseUnavailableError, with a
//   reference. The log line starts with the company, and no connection details reach the log,
//   the model or the person.
import pg from "pg";
import { maskSecrets } from "../../db/mask.ts";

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

/** What a database call can do: business queries for the company, and catalog reads. */
export interface ReadOnlyDb {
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
 * Opens a connection to `databaseUrl`, runs `work` in one read-only transaction for the company
 * `orgId`, and closes the connection, whatever happens.
 */
export async function withReadOnly<T>(
  databaseUrl: string,
  orgId: string,
  work: (db: ReadOnlyDb) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10_000,
    query_timeout: 8_000,
    application_name: "learn-mcp-step-05",
  });
  // Without a listener, a connection dropped between two queries would crash the Worker. With
  // it, the next query fails instead, and that failure is handled below.
  client.on("error", () => {});
  try {
    try {
      await client.connect();
    } catch (error) {
      throw unavailable(error, orgId, "connect");
    }
    try {
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL statement_timeout = '5s'");
      const db: ReadOnlyDb = {
        query: async (text, ...rest) => (await client.query(text.text, [orgId, ...rest])).rows,
        catalog: async (text) => (await client.query(text.text)).rows,
      };
      const result = await work(db);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      const kind = unavailableKind(error);
      if (kind !== undefined) throw unavailable(error, orgId, kind);
      throw error;
    }
  } finally {
    // Ending the connection also rolls back a transaction that didn't commit.
    await client.end().catch(() => {});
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
function unavailable(error: unknown, orgId: string, kind: UnavailableKind): DatabaseUnavailableError {
  const wrapped = new DatabaseUnavailableError(crypto.randomUUID(), kind);
  console.error(
    JSON.stringify({
      org: orgId,
      event: "db_error",
      ref: wrapped.reference,
      kind,
      code: errorCode(error) ?? null,
      message: maskSecrets(errorMessage(error)).slice(0, 300),
    }),
  );
  return wrapped;
}

function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
