// npm run isolation:production (step 20 has no staging): the cross-tenant checks
// against a deployed environment (step 18, specs/step-18-deploy-and-test/spec.md US3, FR-005). The
// full cross-tenant suite (test/tenancy/cross-tenant.test.ts) runs in the Workers runtime on every
// push; this repeats its central promise against the real deployment, before each production release
// (RELEASE.md): company B's admin sees nothing of company A, and A's people see nothing of B.
//
// It signs in the three made-up people of scripts/live-sign-in.ts: A's manager (admin) and staff
// member, and B's admin. Both companies must hold seed data (npm run db:seed:<mode> -- <company id>).
// It writes only the two companies' product terms (unique markers, cleared at the end) and one order in
// company A, which the other company must never see or change. Step 19: it also compares both
// companies' dashboards for this month, before and after that order. It prints
// results only, never a token or a password, and exits with 1 when any check fails.
//
// Step 20: the calls cost credits (src/billing/credits.ts), about 26 of company A's month and 14 of B's,
// so companies on Free can be checked three times a month. It reads the largest pages to keep that low,
// stops before it starts when a company hasn't enough left, and checks that each company's month counts
// only its own people's calls.
import { randomBytes } from "node:crypto";
import { type DeployedMode, deployedEnvironment } from "../environments.ts";
import { type McpAnswer, loadAccounts, mcpClient, sealedConfirmation, signIn, textOf } from "./live-sign-in.ts";

const mode = process.argv[2];
deployedEnvironment(mode);
const accounts = loadAccounts(mode as DeployedMode);
const { origin } = accounts;
const PLAYBOOK = "skill://stockroom/company-playbook/SKILL.md";
/** The most orders one page of list_orders may hold. */
const PAGE = 50;
/** Step 20: what a run may use of one company's month, with room for the orders earlier runs placed. */
const NEEDED_CREDITS = 35;

let failures = 0;
function check(ok: boolean, what: string): void {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
}

/** A tool's structured result, or a stop that says why there is none. */
function structured<T>(answer: McpAnswer, tool: string): T {
  const value = answer.result?.structuredContent;
  if (answer.result?.isError === true || value === undefined) {
    throw new Error(`${tool} failed: ${answer.error?.message ?? textOf(answer.result).slice(0, 200)}`);
  }
  return value as T;
}

/** Every order ID a person's company has, page by page, in the largest pages: each one costs a credit. */
async function orderIds(client: ReturnType<typeof mcpClient>): Promise<Set<number>> {
  const ids = new Set<number>();
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const answer = await client.callTool("list_orders", cursor === undefined ? { page_size: PAGE } : { page_size: PAGE, cursor });
    const body = structured<{ orders: { order_id: number }[]; has_more: boolean; next_cursor: string | null }>(answer, "list_orders");
    for (const order of body.orders) ids.add(order.order_id);
    if (!body.has_more || body.next_cursor === null) break;
    cursor = body.next_cursor;
  }
  return ids;
}

/** The emails a person's company lists as its members. */
async function memberEmails(client: ReturnType<typeof mcpClient>): Promise<Set<string>> {
  const body = structured<{ members: { email: string }[] }>(await client.callTool("list_company_members"), "list_company_members");
  return new Set(body.members.map((member) => member.email.toLowerCase()));
}

/** Step 20: a company's month so far, read for free (BILLING.md). */
async function month(client: ReturnType<typeof mcpClient>): Promise<{ plan: string; used: number; left: number }> {
  type Answer = { plan: { name: string } | null; credits: { used: number; left: number } };
  const { plan, credits } = structured<Answer>(await client.callTool("get_my_plan"), "get_my_plan");
  return { plan: plan?.name ?? "not shown", used: credits.used, left: credits.left };
}

/** Step 19: this month's order count and latest orders on a person's dashboard (DASHBOARD.md). */
async function thisMonth(client: ReturnType<typeof mcpClient>): Promise<{ orders: number; latest: Set<number> }> {
  type Part = { kind: string; items?: { key: string; value: string }[]; orders?: { order_id: number }[] };
  const args = { parts: ["kpis", "recent_orders"], period: "this_month" };
  const view = structured<{ parts: Part[] }>(await client.callTool("show_sales_dashboard", args), "show_sales_dashboard");
  const figure = view.parts.find((part) => part.kind === "kpis")?.items?.find((item) => item.key === "orders")?.value;
  const latest = view.parts.find((part) => part.kind === "recent_orders")?.orders?.map((order) => order.order_id) ?? [];
  return { orders: Number(figure ?? Number.NaN), latest: new Set(latest) };
}

/** The text of the person's own company playbook skill. */
async function playbookText(client: ReturnType<typeof mcpClient>): Promise<string> {
  const answer = await client.readResource(PLAYBOOK);
  const contents = answer.result?.contents as { text?: string }[] | undefined;
  return contents?.map((content) => content.text ?? "").join("\n") ?? "";
}

console.log(`Cross-tenant checks against ${origin}`);
const [manager, staff, other] = [
  await signIn(origin, accounts.people.manager),
  await signIn(origin, accounts.people.staff, { chooseOrgId: accounts.companies.a }),
  await signIn(origin, accounts.people.other),
];
const people = { manager: mcpClient(origin, manager.accessToken), staff: mcpClient(origin, staff.accessToken), other: mcpClient(origin, other.accessToken) };

// 1. Each token carries only its own company, from the sign-in, never from a tool's input.
check(accounts.companies.a !== accounts.companies.b, "companies A and B are different companies");
check(manager.orgId === accounts.companies.a && staff.orgId === accounts.companies.a, "the manager's and staff member's tokens are for company A");
check(other.orgId === accounts.companies.b, "the other admin's token is for company B");

// Step 20: enough credits for the whole run, so that a limit reached halfway isn't taken for a leak.
const [startA, startB] = [await month(people.manager), await month(people.other)];
console.log(`     company A is on ${startA.plan} with ${startA.left} credits left, company B on ${startB.plan} with ${startB.left}`);
if (Math.min(startA.left, startB.left) < NEEDED_CREDITS) {
  console.error(`Stopped: a company needs ${NEEDED_CREDITS} credits for this run. Upgrade it in test mode, or wait for the new month (BILLING.md).`);
  process.exit(1);
}

// 2. Members: each company lists only its own people.
const emailsA = await memberEmails(people.manager);
const emailsB = await memberEmails(people.other);
const { manager: managerPerson, staff: staffPerson, other: otherPerson } = accounts.people;
check(emailsA.has(managerPerson.email) && emailsA.has(staffPerson.email), "company A lists its manager and staff member");
check(!emailsA.has(otherPerson.email), "company A's members never include company B's admin");
check(emailsB.has(otherPerson.email) && !emailsB.has(managerPerson.email) && !emailsB.has(staffPerson.email), "company B lists only its own admin");

// 3. Orders. Order numbers count per company (the key is the company and the number), and both
// companies hold the same seed, so the same numbers in both are expected. What must never happen is a
// new order of company A reaching company B: the staff member places one, and B's orders must not change.
const ordersA = await orderIds(people.manager);
const ordersB = await orderIds(people.other);
const ordersStaff = await orderIds(people.staff);
check(ordersA.size > 0 && ordersB.size > 0, `both companies have orders (A ${ordersA.size}, B ${ordersB.size}); seed them if not`);
check(ordersStaff.size === ordersA.size && [...ordersStaff].every((id) => ordersA.has(id)), "the staff member sees exactly company A's orders");
// Step 19: both companies' dashboards for this month, before the new order.
const [dashboardA, dashboardB] = [await thisMonth(people.manager), await thisMonth(people.other)];
const placed = await people.staff.callTool("create_order", { customer_id: 7, lines: [{ product_code: "P-02", quantity: 1 }] });
const newOrder = (placed.result?.structuredContent as { order_id?: number } | undefined)?.order_id;
check(newOrder !== undefined && !ordersA.has(newOrder), `the staff member placed a new order in company A (#${newOrder ?? "none"})`);
const [afterA, afterB] = [await orderIds(people.manager), await orderIds(people.other)];
check(newOrder !== undefined && afterA.has(newOrder) && afterA.size === ordersA.size + 1, "company A now lists it");
check(afterB.size === ordersB.size && [...afterB].every((id) => ordersB.has(id)), "company B's orders didn't change: A's new order never reached B");

// 3b. Step 19, the dashboard: each person's screen is built from their own company's rows only.
const [laterA, laterStaff, laterB] = [await thisMonth(people.manager), await thisMonth(people.staff), await thisMonth(people.other)];
check(
  newOrder !== undefined && laterA.latest.has(newOrder) && laterA.orders === dashboardA.orders + 1,
  "company A's dashboard counts the new order this month and lists it among the latest",
);
check(
  newOrder !== undefined && !laterB.latest.has(newOrder) && laterB.orders === dashboardB.orders,
  "company B's dashboard didn't change: A's order is in neither its figures nor its latest orders",
);
check(laterStaff.orders === laterA.orders && [...laterStaff.latest].every((id) => laterA.latest.has(id)), "the staff member's dashboard shows company A's figures");

// 4. Per-company skills: a marker written into A's playbook never reaches B (cacheScope private).
const marker = `Live isolation check ${randomBytes(6).toString("hex")}`;
const updated = await people.manager.callConfirmed("update_company_playbook", { product_terms: [marker] });
check(updated.result?.isError !== true, "company A's admin can update A's playbook");
check((await playbookText(people.manager)).includes(marker), "company A's playbook shows the marker");
check(!(await playbookText(people.other)).includes(marker), "company B's playbook never shows company A's marker");
// A change company B makes stays in company B.
const markerB = `Live isolation check ${randomBytes(6).toString("hex")}`;
await people.other.callConfirmed("update_company_playbook", { product_terms: [markerB] });
check((await playbookText(people.other)).includes(markerB), "company B's admin changed B's own playbook");
check(!(await playbookText(people.manager)).includes(markerB), "company A's playbook never shows company B's change");

// 5. Confirmations: one sealed for company A's admin is refused when company B's admin sends it back
// with the same arguments (it is bound to the company, the person, the tool and the arguments).
const replayed = { product_terms: [`Replay check ${randomBytes(6).toString("hex")}`] };
const sealed = sealedConfirmation(await people.manager.callTool("update_company_playbook", replayed));
check(sealed !== undefined, "company A's admin gets a sealed confirmation for a playbook change");
const replay = await people.other.callTool("update_company_playbook", { ...replayed, confirmation: sealed ?? "" });
check(replay.result?.isError === true && textOf(replay.result).includes("Nothing was changed"), "company B's admin can't use it");
const replayedTerm = replayed.product_terms[0] ?? "";
const afterReplay = [await playbookText(people.manager), await playbookText(people.other)];
check(afterReplay.every((text) => !text.includes(replayedTerm)), "and neither company's playbook changed");

// The companies are the check's own made-up ones, so their product terms are the check's to clear.
await people.manager.callConfirmed("update_company_playbook", { product_terms: [] });
await people.other.callConfirmed("update_company_playbook", { product_terms: [] });

// 5b. Step 20, plans and usage: the month is the company's, and only its own people's calls count.
const [beforeA, beforeB] = [await month(people.manager), await month(people.other)];
const searched = await people.staff.callTool("find_products", { need: "something to clean hands without water" });
check(searched.result?.isError !== true, "the staff member searches company A's products (2 credits)");
const [spentA, spentB] = [await month(people.manager), await month(people.other)];
check(spentA.used === beforeA.used + 2, "company A's month counts its staff member's call");
check(spentB.used === beforeB.used, "company B's month doesn't");
const staffView = await month(people.staff);
check(staffView.used === spentA.used && staffView.plan === spentA.plan, "the staff member sees company A's plan and month");
const staffUpgrade = await people.staff.callTool("upgrade_plan", { plan: "pro" });
check(
  staffUpgrade.result?.isError === true && !textOf(staffUpgrade.result).includes("/plans?"),
  "a member can't start an upgrade for company A, and gets no link to one",
);

// 6. Roles: a member can't act as an admin in their company.
const refused = await people.staff.callTool("invite_member", { email: "someone@stockroom.test" });
// Refused outright: not the first half of a confirmation, which would mean the role check passed.
check(
  refused.result?.isError === true && !textOf(refused.result).includes("confirmation set to"),
  "a member can't invite people into company A",
);

console.log(failures === 0 ? "All cross-tenant checks passed." : `${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
