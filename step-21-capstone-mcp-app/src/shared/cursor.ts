// Page markers. A list answers with the sort key of its last row, as JSON in base64url, and the next call brings it
// back. It isn't sealed, because it is worth nothing to anybody: it only says where to go on, the query still names
// the company itself, and the values go in as parameters. What comes back is checked against a schema first.

import { z } from "zod";
import { Refusal } from "../refusal";

/** Writes the marker for the row that a page ended with. */
export function writeCursor(position: readonly unknown[]): string {
  const bytes = new TextEncoder().encode(JSON.stringify(position));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** Reads a marker back, or refuses one that this list didn't write. */
export function readCursor<T extends z.ZodType>(cursor: string, schema: T): z.infer<T> {
  try {
    const bytes = Uint8Array.from(atob(cursor.replaceAll("-", "+").replaceAll("_", "/")), (character) => character.charCodeAt(0));
    return schema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes)));
  } catch {
    throw new Refusal("That page marker isn't valid. Call again without a cursor to start from the first page.");
  }
}
