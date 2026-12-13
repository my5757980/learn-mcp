// Used only by Better Auth's CLI, in Node, to generate the D1 schema from the same configuration
// the Worker runs (specs/step-04-auth/research.md, R3):
//
//   npx auth generate --config auth-schema.config.ts --adapter kysely --dialect sqlite --output migrations/0001_better_auth.sql
//
// The CLI writes the SQL that would bring a database up to date with the plugins' tables, so it
// needs a database to compare against. An empty in-memory SQLite database (Node's built-in
// node:sqlite) gives it one, and the SQL it writes is the whole schema. D1 is SQLite too.
// The other values are placeholders, none of them a real secret, and the Worker never loads this
// file.

import { DatabaseSync } from "node:sqlite";
import { createAuth } from "./src/auth/auth";

export const auth = createAuth({
  // Not a D1 database: the CLI only reads its (empty) schema, and the adapter recognizes it.
  DB: new DatabaseSync(":memory:") as unknown as D1Database,
  BETTER_AUTH_URL: "http://localhost:8787",
  BETTER_AUTH_SECRET: "placeholder-for-schema-generation-only-0000",
});
