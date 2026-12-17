// A company's playbook: its own rules for reordering and approving, one line each, in its managers' words.
//
// It is read from the company's rows every time, and no copy is kept, so a change counts from the next call. Claude
// gets it as the skill company-playbook (src/skills/), and every app gets it from get_company.

import { z } from "zod";
import { lockNaming } from "../inventory/locks";
import { type TenantDb, sql } from "./db";

/** The two lists. The same words as the CHECK in db/migrations/0006_playbook.sql. */
export const PLAYBOOK_KINDS = ["reorder_rules", "approval_rules"] as const;
export type PlaybookKind = (typeof PLAYBOOK_KINDS)[number];

/** The most lines in each list, and the longest line. */
export const PLAYBOOK_LINES: Readonly<Record<PlaybookKind, number>> = { reorder_rules: 12, approval_rules: 6 };
export const PLAYBOOK_LINE_LENGTH = 200;

/** Each list in its own order. A company that never wrote one has two empty lists. */
export type Playbook = Record<PlaybookKind, string[]>;

const StoredLine = z.strictObject({ kind: z.enum(PLAYBOOK_KINDS), line: z.string() });

const LINES = sql`SELECT kind, line FROM public.playbook_lines WHERE org_id = $1 ORDER BY kind, position`;

const REMOVE_LIST = sql`DELETE FROM public.playbook_lines WHERE org_id = $1 AND kind = $2`;

const ADD_LIST = sql`
  INSERT INTO public.playbook_lines (org_id, kind, position, line)
  SELECT $1, $2, item.position, item.line FROM unnest($3::text[]) WITH ORDINALITY AS item(line, position)`;

/** The company's playbook, in a transaction that the caller opened. */
export async function readPlaybook(db: TenantDb): Promise<Playbook> {
  const playbook: Playbook = { reorder_rules: [], approval_rules: [] };
  for (const row of await db.query(LINES)) {
    const { kind, line } = StoredLine.parse(row);
    playbook[kind].push(line);
  }
  return playbook;
}

/** Replaces each list that is given, whole, and returns the playbook as it was and as it is now. */
export async function savePlaybook(db: TenantDb, changes: { [Kind in PlaybookKind]?: string[] | undefined }): Promise<{ before: Playbook; after: Playbook }> {
  // Two managers who save at the same moment take turns, so the lists never mix.
  await lockNaming(db, "playbook");
  const before = await readPlaybook(db);
  for (const kind of PLAYBOOK_KINDS) {
    const lines = changes[kind];
    if (lines === undefined) continue;
    await db.query(REMOVE_LIST, kind);
    if (lines.length > 0) await db.query(ADD_LIST, kind, lines);
  }
  return { before, after: await readPlaybook(db) };
}
