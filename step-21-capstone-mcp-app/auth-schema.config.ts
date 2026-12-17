// Used only by Better Auth's CLI, in Node, to write the sign-in database's schema from the same configuration that the
// Worker runs:
//
//   npx auth generate --config auth-schema.config.ts --adapter kysely --dialect sqlite --output migrations/0001_better_auth.sql
//
// The CLI writes the SQL that would bring a database up to date, so it needs one to compare with. An empty database in
// memory (Node's own node:sqlite) makes it write the whole schema. D1 is SQLite too. The other values are placeholders,
// none of them a real secret, and the Worker never loads this file.

import { DatabaseSync } from "node:sqlite";
import { createAuth } from "./src/auth/auth";

export const auth = createAuth({
  // Not a D1 database: the CLI only reads its empty schema, and the adapter recognizes it.
  DB: new DatabaseSync(":memory:") as unknown as D1Database,
  BETTER_AUTH_URL: "http://localhost:8787",
  BETTER_AUTH_SECRET: "placeholder-for-schema-generation-only-0000",
});
