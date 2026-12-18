// npm run isolation:staging and isolation:production: the server's main promises, checked on the deployed Worker before
// every release (RELEASE.md). A company sees only its own data, and a staff member can't do what a manager can.
//
// The full suite (test/tenancy/cross-tenant.test.ts) runs in the Workers runtime on every push. This repeats the main
// points against the real sign-in, D1, Hyperdrive and Neon. It signs in the three made-up people of
// live-accounts.<mode>.json (npm run people:<mode>), whose companies hold the samples (npm run db:samples:<mode>).
//
// It makes one small purchase order in company A, which company B must never see, and cancels it at the end. It also
// counts one of company A's products in the background, and finds as much as there was. It prints results only, never a
// token or a password, and exits with 1 when a check fails.
import { type DeployedMode, deployedEnvironment } from "../environments.ts";
import { type McpAnswer, loadAccounts, mcpClient, sealedConfirmation, signIn, structured, textOf } from "./live-sign-in.ts";

const mode = process.argv[2];
deployedEnvironment(mode);
const accounts = loadAccounts(mode as DeployedMode);
const { origin, companies } = accounts;

type Client = ReturnType<typeof mcpClient>;
interface StockPage {
  rows: { code: string; name: string }[];
  next_cursor?: string;
}
interface OrderPage {
  orders: { number: number; supplier: string; status: string }[];
  next_cursor?: string;
}
interface Order {
  number: number;
  status: string;
  supplier: { name: string };
}
interface Import {
  import_number: number;
  done: number;
  failed: number;
  waiting: number;
}

let failures = 0;
function check(ok: boolean, what: string): void {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
}

/** Every page of a list. */
async function pages<T extends { next_cursor?: string }>(client: Client, tool: string, args: Record<string, unknown>): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  do {
    const page: T = structured<T>(await client.callTool(tool, cursor === undefined ? args : { ...args, cursor }), tool);
    all.push(page);
    cursor = page.next_cursor;
  } while (cursor !== undefined && all.length < 50);
  return all;
}

const productsOf = async (client: Client) => (await pages<StockPage>(client, "show_stock", { include_retired: true })).flatMap((page) => page.rows);
const ordersOf = async (client: Client) => (await pages<OrderPage>(client, "list_purchase_orders", { show: "all" })).flatMap((page) => page.orders);
const emailsOf = async (client: Client) =>
  (await pages<{ members: { email: string }[]; next_cursor?: string }>(client, "list_company_members", {})).flatMap((page) => page.members.map((member) => member.email));
/** Whole answers, so that nothing of one company hides in a part of the other's that isn't compared. */
const dashboardOf = async (client: Client) =>
  JSON.stringify(structured(await client.callTool("show_inventory_dashboard", { parts: ["key_figures", "open_orders", "spend_by_supplier"] }), "show_inventory_dashboard"));
interface Company {
  playbook: { reorder_rules: string[]; approval_rules: string[] };
}
/** The company's own rules, and the skill that the server writes from them. */
const rulesOf = async (client: Client) => {
  const { playbook } = structured<Company>(await client.callTool("get_company"), "get_company");
  const skill = JSON.stringify(await client.readResource("skill://stockroom-inventory/company-playbook/SKILL.md"));
  return { rules: [...playbook.reorder_rules, ...playbook.approval_rules], skill };
};
const refused = (answer: McpAnswer, words: string) => answer.result?.isError === true && textOf(answer.result).includes(words);

console.log(`Checking ${origin}`);
const signedIn = {
  manager: await signIn(origin, accounts.people.manager),
  staff: await signIn(origin, accounts.people.staff, { chooseOrgId: companies.a }),
  other: await signIn(origin, accounts.people.other),
};
const manager = mcpClient(origin, signedIn.manager.accessToken);
const staff = mcpClient(origin, signedIn.staff.accessToken);
const other = mcpClient(origin, signedIn.other.accessToken);

// 1. A token carries one company, chosen at sign-in. No tool takes a company.
check(companies.a !== companies.b, "A and B are two companies");
check(signedIn.manager.orgId === companies.a && signedIn.staff.orgId === companies.a, "the manager's and the staff member's tokens are for company A");
check(signedIn.other.orgId === companies.b, "the other manager's token is for company B");

// 2. People.
const [emailsA, emailsB] = [await emailsOf(manager), await emailsOf(other)];
check(emailsA.includes(accounts.people.manager.email) && emailsA.includes(accounts.people.staff.email), "company A lists its own two people");
check(!emailsA.includes(accounts.people.other.email) && !emailsB.some((email) => emailsA.includes(email)), "no person of one company is in the other's list");

// 3. Products and suppliers.
const [productsA, productsStaff, productsB] = [await productsOf(manager), await productsOf(staff), await productsOf(other)];
check(productsA.length > 0 && productsB.length > 0, `both companies have products (${productsA.length} and ${productsB.length}); if not, run npm run db:samples:${mode}`);
check(JSON.stringify(productsStaff) === JSON.stringify(productsA), "the staff member sees the same products as the manager");
const namesA = new Set(productsA.map((product) => product.name));
check(!productsB.some((product) => namesA.has(product.name)), "no product of company A is in company B's stock");
const [ofA] = productsA;
check((await other.callTool("get_product", { product: ofA?.code ?? "" })).result?.isError === true, `company B can't look up company A's ${ofA?.code}`);
const taken = await other.callTool("record_stock_movements", { reason: "lost", lines: [{ product: ofA?.code ?? "", quantity: 1 }] });
check(taken.result?.isError === true, "and can't record anything for it");

// 4. The companies' own rules.
const [playbookA, playbookB] = [await rulesOf(staff), await rulesOf(other)];
const holds = (skill: string, rules: string[]) => rules.filter((rule) => skill.includes(rule)).length;
check(playbookA.rules.length > 0 && playbookB.rules.length > 0, "both companies have rules in their playbooks");
check(holds(playbookA.skill, playbookA.rules) === playbookA.rules.length && holds(playbookA.skill, playbookB.rules) === 0, "company A's playbook skill holds its own rules only");
check(holds(playbookB.skill, playbookB.rules) === playbookB.rules.length && holds(playbookB.skill, playbookA.rules) === 0, "and so does company B's");

// 5. Orders: a new one in company A reaches nobody in company B.
const [beforeA, beforeB, dashboardBeforeB] = [await ordersOf(manager), await ordersOf(other), await dashboardOf(other)];
const made = structured<Order>(await staff.callTool("create_purchase_order", { supplier: "2", lines: [{ product: "SOAP", quantity: 12 }] }), "create_purchase_order");
check(!beforeA.some((order) => order.number === made.number), `a staff member made purchase order ${made.number} in company A`);
check((await ordersOf(manager)).length === beforeA.length + 1, "the manager of company A sees it");
check(JSON.stringify(await ordersOf(other)) === JSON.stringify(beforeB), "company B's orders are as they were");
check((await dashboardOf(other)) === dashboardBeforeB, "and so is company B's dashboard");
check(!(await dashboardOf(manager)).includes(beforeB[0]?.supplier ?? "no supplier"), "company A's dashboard names no supplier of company B");
// Orders count from 1 in each company, so the same number may be another order there, and never this one.
const sameNumber = await other.callTool("show_purchase_order", { order_number: made.number });
const theirs = sameNumber.result?.structuredContent as Order | undefined;
check(theirs === undefined || theirs.supplier.name !== made.supplier.name, "the same order number in company B isn't company A's order");

// 6. Confirmations: one made for the manager of company A is of no use to anybody else.
const cancel = { order_number: made.number, reason: "Made by the isolation check" };
const sealed = sealedConfirmation(await manager.callTool("cancel_purchase_order", cancel)) ?? "";
check(sealed !== "", "cancelling asks the manager for a confirmation first");
const elsewhere = "another person or another company";
// Company B has no order with that number, so its manager is refused before the confirmation is even read. A change
// that both companies can make shows that the confirmation itself is refused: raising the approval limit.
check((await other.callTool("cancel_purchase_order", { ...cancel, confirmation: sealed })).result?.isError === true, "the manager of company B can't cancel company A's order with it");
const raise = { approval_limit: "999999" };
const sealedRaise = sealedConfirmation(await manager.callTool("update_company_settings", raise)) ?? "";
check(sealedRaise !== "", "raising the approval limit asks for a confirmation too");
check(refused(await other.callTool("update_company_settings", { ...raise, confirmation: sealedRaise }), elsewhere), "and the manager of company B can't use one made in company A");
check(refused(await manager.callTool("cancel_purchase_order", { ...cancel, reason: "Another reason", confirmation: sealed }), elsewhere), "nor can it be used for another call");

// 7. Roles: what only managers do is refused at once, not asked about.
const only = "Only a manager can";
const attempts: [string, Record<string, unknown>][] = [
  ["approve_purchase_order", { order_number: made.number }],
  ["cancel_purchase_order", { ...cancel, confirmation: sealed }],
  ["set_supplier_prices", { supplier: "2", prices: [{ product: "SOAP", unit_price: "1" }] }],
  ["update_company_settings", { approval_limit: "9999999" }],
  ["update_company_playbook", { approval_rules: [] }],
  ["import_from_csv", { kind: "stock_count", csv: "product,counted\nSOAP,0" }],
  ["invite_member", { email: "someone@stockroom.test" }],
  ["list_company_members", {}],
];
for (const [tool, args] of attempts) check(refused(await staff.callTool(tool, args), only), `a staff member can't use ${tool}`);

// 8. The manager it was made for can use it, once.
const cancelled = await manager.callTool("cancel_purchase_order", { ...cancel, confirmation: sealed });
check((cancelled.result?.structuredContent as Order | undefined)?.status === "cancelled", "the manager of company A can, and the order is cancelled");
check(refused(await manager.callTool("cancel_purchase_order", { ...cancel, confirmation: sealed }), ""), "and not a second time");

// 9. Background work stays in its company: a count of as much as there is, and a product that nobody has.
const UNKNOWN = "Made up by the isolation check";
const soap = structured<{ on_hand: number }>(await manager.callTool("get_product", { product: "SOAP" }), "get_product");
const list = { kind: "stock_count", csv: `product,counted\nSOAP,${soap.on_hand}\n${UNKNOWN},1` };
const agreed = sealedConfirmation(await manager.callTool("import_from_csv", list)) ?? "";
let progress = structured<Import>(await manager.callTool("import_from_csv", { ...list, confirmation: agreed }), "import_from_csv");
for (let tries = 0; progress.waiting > 0 && tries < 20; tries += 1) {
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  progress = structured<Import>(await manager.callTool("get_import_status", { import_number: progress.import_number }), "get_import_status");
}
check(
  progress.waiting === 0 && progress.done === 1 && progress.failed === 1,
  `import ${progress.import_number} of company A was worked through: ${progress.done} row done, ${progress.failed} refused, ${progress.waiting} waiting`,
);
check(!textOf((await other.callTool("get_import_status")).result).includes(UNKNOWN), "company B's imports don't show it");

console.log(failures === 0 ? "All checks passed." : `${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
