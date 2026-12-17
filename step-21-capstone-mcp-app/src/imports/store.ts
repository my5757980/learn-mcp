// The lists in the database: saving one before any of it is tried, taking a piece of it, saying what became of each
// row, and reading how far it has come (db/migrations/0007_imports.sql).

import { lockImport, lockNaming } from "../inventory/locks";
import { type TenantDb, sql } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { type GivenRow, type Layout, readHeader } from "./csv";
import type { ImportKind } from "./kinds";

/** A list to save. A row with a problem can't be used, and is never tried. */
export interface NewImport {
  kind: ImportKind;
  header: string;
  /** Whose prices they are, for a list of prices. */
  supplierNumber: number | null;
  rows: (GivenRow & { problem: string | undefined })[];
}

/** What became of a row: the product it is about, or why it couldn't be used. */
export type Outcome = { line: number; code: string; problem?: never } | { line: number; problem: string; code?: never };

/** Some lines of one import, from the first to the last. */
export interface Lines {
  import: number;
  first: number;
  last: number;
}

const ADD_IMPORT = sql`
  INSERT INTO public.imports (org_id, import_number, kind, header, supplier_number, started_by)
  SELECT $1, coalesce(max(import_number), 0) + 1, $2, $3, $4::integer, $5 FROM public.imports WHERE org_id = $1
  RETURNING import_number AS number`;

/** Texts are cut to what the columns hold. Only a row that is too long to be used is ever cut. */
const ADD_ROWS = sql`
  INSERT INTO public.import_rows (org_id, import_number, line, given, reason)
  SELECT $1, $2, list.line, left(list.given, 2000), left(list.reason, 500)
  FROM unnest($3::integer[], $4::text[], $5::text[]) AS list(line, given, reason)`;

/** Saves the list and returns the import's number, the company's next one. */
export async function saveImport(db: TenantDb, person: Pick<TenantContext, "userId">, list: NewImport): Promise<number> {
  await lockNaming(db, "imports");
  const [added] = await db.query<{ number: number }>(ADD_IMPORT, list.kind, list.header, list.supplierNumber, person.userId);
  const { number } = added!;
  await db.query(
    ADD_ROWS,
    number,
    list.rows.map((row) => row.line),
    list.rows.map((row) => row.given),
    list.rows.map((row) => row.problem ?? null),
  );
  return number;
}

const READ_LIST = sql`
  SELECT kind, header, supplier_number AS "supplierNumber" FROM public.imports
  WHERE org_id = $1 AND import_number = $2 AND started_by = $3`;

const WAITING_ROWS = sql`
  SELECT line, given FROM public.import_rows
  WHERE org_id = $1 AND import_number = $2 AND line BETWEEN $3 AND $4 AND product_code IS NULL AND reason IS NULL
  ORDER BY line`;

/** The part of a list that is still to be done, and how to read it. */
export interface Work {
  import: number;
  kind: ImportKind;
  layout: Layout;
  supplierNumber: number | null;
  rows: GivenRow[];
}

/**
 * Takes the lines that are still waiting, and holds the import until the transaction ends. So a piece that is delivered
 * twice finds nothing left the second time, even when both deliveries come at once. Undefined when this person started
 * no such import.
 */
export async function takeRows(db: TenantDb, startedBy: string, lines: Lines): Promise<Work | undefined> {
  await lockImport(db, lines.import);
  const [list] = await db.query<{ kind: ImportKind; header: string; supplierNumber: number | null }>(READ_LIST, lines.import, startedBy);
  if (list === undefined) return undefined;
  const rows = await db.query<GivenRow & Record<string, unknown>>(WAITING_ROWS, lines.import, lines.first, lines.last);
  return { import: lines.import, kind: list.kind, layout: readHeader(list.kind, list.header), supplierNumber: list.supplierNumber, rows };
}

const LINES_OF_PRODUCTS = sql`
  SELECT product_code AS code, line FROM public.import_rows
  WHERE org_id = $1 AND import_number = $2 AND product_code = ANY ($3::text[])`;

/** The lines of this import that were already used for these products, by code. */
export async function linesOf(db: TenantDb, importNumber: number, codes: string[]): Promise<Map<string, number>> {
  const rows = await db.query<{ code: string; line: number }>(LINES_OF_PRODUCTS, importNumber, codes);
  return new Map(rows.map((row) => [row.code, row.line]));
}

const SAVE_OUTCOMES = sql`
  UPDATE public.import_rows AS r SET product_code = done.code, reason = left(done.reason, 500)
  FROM unnest($3::integer[], $4::text[], $5::text[]) AS done(line, code, reason)
  WHERE r.org_id = $1 AND r.import_number = $2 AND r.line = done.line`;

/** Saves what became of rows that were taken in this transaction. */
export async function saveOutcomes(db: TenantDb, importNumber: number, outcomes: Outcome[]): Promise<void> {
  await db.query(
    SAVE_OUTCOMES,
    importNumber,
    outcomes.map((outcome) => outcome.line),
    outcomes.map((outcome) => outcome.code ?? null),
    outcomes.map((outcome) => outcome.problem ?? null),
  );
}

const FAIL_WAITING = sql`
  UPDATE public.import_rows SET reason = $3
  WHERE org_id = $1 AND import_number = $2 AND product_code IS NULL AND reason IS NULL
    AND ($4::integer IS NULL OR line BETWEEN $4 AND $5)
  RETURNING line`;

/** Marks the rows that are still waiting as failed: these lines', or the whole import's. Returns how many there were. */
export async function failWaiting(db: TenantDb, importNumber: number, reason: string, lines?: Lines): Promise<number> {
  return (await db.query(FAIL_WAITING, importNumber, reason, lines?.first ?? null, lines?.last ?? null)).length;
}

/** An import, and how many of its rows are done, failed and waiting. */
export interface ImportProgress extends Record<string, unknown> {
  number: number;
  kind: ImportKind;
  supplier: { number: number; name: string } | null;
  started_at: string;
  started_by: string;
  rows: number;
  done: number;
  failed: number;
  waiting: number;
  /** Started more than an hour ago. No row waits that long, unless its piece was lost. */
  old: boolean;
}

const READ_PROGRESS = sql`
  SELECT i.import_number AS number, i.kind, i.started_by,
         to_char(i.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS started_at,
         i.started_at < now() - interval '1 hour' AS old,
         CASE WHEN s.supplier_number IS NOT NULL THEN json_build_object('number', s.supplier_number, 'name', s.name) END AS supplier,
         r.rows, r.done, r.failed, r.rows - r.done - r.failed AS waiting
  FROM public.imports i
  LEFT JOIN public.suppliers s ON s.org_id = i.org_id AND s.supplier_number = i.supplier_number
  CROSS JOIN LATERAL (
    SELECT count(*)::integer AS rows, count(product_code)::integer AS done, count(reason)::integer AS failed
    FROM public.import_rows WHERE org_id = i.org_id AND import_number = i.import_number
  ) AS r
  WHERE i.org_id = $1 AND ($2::integer IS NULL OR i.import_number = $2)
  ORDER BY i.import_number DESC LIMIT 1`;

/** One import: the one with this number, or the last one. */
export async function readProgress(db: TenantDb, importNumber?: number): Promise<ImportProgress | undefined> {
  return (await db.query<ImportProgress>(READ_PROGRESS, importNumber ?? null))[0];
}

/** A row that couldn't be used. */
export interface FailedRow extends Record<string, unknown> {
  line: number;
  given: string;
  reason: string;
}

const FAILED_ROWS = sql`
  SELECT line, left(given, 200) AS given, reason FROM public.import_rows
  WHERE org_id = $1 AND import_number = $2 AND reason IS NOT NULL AND line > $3
  ORDER BY line LIMIT $4`;

/** The rows that couldn't be used, after line `after`. Asks for one more than `limit`, to know if more follow. */
export async function readFailed(db: TenantDb, importNumber: number, after: number, limit: number): Promise<FailedRow[]> {
  return db.query<FailedRow>(FAILED_ROWS, importNumber, after, limit + 1);
}
