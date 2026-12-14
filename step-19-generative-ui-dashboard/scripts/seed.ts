// npm run db:seed -- <company id> (the step-18-dev branch), and npm run db:seed:staging -- <company id>
// or db:seed:production -- <company id> (the step-18-staging or step-18 branch).
//
// Copies the demo company's sales into the company you signed in with (db/seed.ts,
// contracts/db-scripts.md). quickstart.md shows how to find your company's ID in the sign-in
// database. Node 26 runs this file directly.
import type pg from "pg";
import { maskSecrets } from "../db/mask.ts";
import { SEED_ID_PATTERN, seedCompany } from "../db/seed.ts";
import { connectAsOwner } from "./owner-url.ts";

const orgId = process.argv[2] ?? "";
if (!SEED_ID_PATTERN.test(orgId)) {
  console.error("Give the company ID: npm run db:seed -- <company id>. It has 1 to 64 letters, digits, - or _.");
  process.exit(1);
}

let client: pg.Client | undefined;
try {
  client = await connectAsOwner();
  const result = await seedCompany(client, orgId);
  if (result.copied) {
    for (const [table, rows] of Object.entries(result.counts)) console.log(`${table}: ${rows} rows copied`);
  } else {
    console.log(`${orgId} already has ${result.existingOrders} orders, so nothing was copied.`);
  }
} catch (error) {
  console.error(maskSecrets(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
