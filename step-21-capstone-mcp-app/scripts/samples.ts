// npm run db:samples:staging and db:samples:production: fills the two sample companies with eight weeks of a shop's
// life, or puts them back as they were, for a demo, the live isolation check and the evaluation.
//
// It takes no company. It only ever touches the two made-up ones in live-accounts.<mode>.json (npm run people:<mode>
// makes them), so it can't empty a client's company by mistake. Everything recorded in those two since the last time is
// replaced. The sign-in data, the audit log and the used confirmations stay.
import { AL_NOOR } from "../db/samples/al-noor.ts";
import { fillCompany } from "../db/samples/fill.ts";
import { GULF_STAR } from "../db/samples/gulf-star.ts";
import { sampleRows } from "../db/samples/history.ts";
import { type DeployedMode, deployedEnvironment } from "../environments.ts";
import { COMPANY_NAMES, loadAccounts } from "./live-sign-in.ts";
import { connectAsOwner } from "./owner-url.ts";

const mode = process.argv[2];
const { workerName } = deployedEnvironment(mode);
const { companies, people } = loadAccounts(mode as DeployedMode);
if (people.staff.userId === "") {
  console.error(`The staff member never signed up. Delete live-accounts.${mode}.json and run npm run people:${mode} again.`);
  process.exit(1);
}

const now = new Date();
const samples = [
  { name: COMPANY_NAMES.a, orgId: companies.a, rows: sampleRows(AL_NOOR, { manager: people.manager.userId, staff: people.staff.userId }, now) },
  // Company B has one person, who does everything.
  { name: COMPANY_NAMES.b, orgId: companies.b, rows: sampleRows(GULF_STAR, { manager: people.other.userId, staff: people.other.userId }, now) },
];

const client = await connectAsOwner();
try {
  for (const { name, orgId, rows } of samples) {
    await fillCompany(client, orgId, rows);
    console.log(
      `${workerName}: ${name} has ${rows.products.length} products, ${rows.suppliers.length} suppliers, ` +
        `${rows.purchase_orders.length} purchase orders and ${rows.stock_movements.length} stock movements.`,
    );
  }
} finally {
  await client.end();
}
