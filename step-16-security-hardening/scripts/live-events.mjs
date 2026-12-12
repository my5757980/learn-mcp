// Step 15's scripted check of events, against `npm run dev` or the live Worker (specs/step-15-events/
// tasks.md T066 and T071; quickstart.md sections 3 and 4):
//
//   CHECK_ORIGIN=<origin> npm run live:events -- <accounts file> <company> <member key> <admin key> <other company> <other member key>
//
// The accounts file stays outside the repo, or git-ignored. For each made-up person, by key, and each
// company they belong to, it holds an OAuth client ID and a refresh token, as the setup that signed the
// people in wrote them: { "<key>": { "companies": { "<company>": { "clientId", "refreshToken" } } } }.
// The script refreshes each token, keeps the new one in the file, and prints results only: never a
// token, a password or a secret.
//
// 1. server/discover lists the Events extension.
// 2. The member, and a member of the other company, take poll cursors from now for both events.
// 3. The member places an order (the order form's first customer and product), then polls until its
//    order.created arrives, within 30 seconds (SC-001).
// 4. The admin sets the monthly revenue target just above this month's sales (get_sales_summary), the
//    member places one more order, and one sales.threshold_reached arrives, with that month and target.
//    The target is then put back as the playbook skill showed it.
// 5. list_recent_events, the fallback, lists both events, newest first, with the same IDs.
// 6. The other company's polls show none of these events.
import { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, PROTOCOL_VERSION_META_KEY } from "@modelcontextprotocol/client";
import { readFileSync, writeFileSync } from "node:fs";

const [accountsFile, orgId, memberKey, adminKey, otherOrgId, otherMemberKey] = process.argv.slice(2);
const ORIGIN = (process.env.CHECK_ORIGIN ?? "http://localhost:8787").replace(/\/$/, "");
if (!accountsFile || !orgId || !memberKey || !adminKey || !otherOrgId || !otherMemberKey) {
  throw new Error("Give the accounts file, the company, its member's and admin's keys, the other company and its member's key.");
}
const RESOURCE = `${ORIGIN}/mcp`;
const VERSION = "2026-07-28";
const EVENTS = "io.modelcontextprotocol/events";
const ORDER_CREATED = "order.created";
const THRESHOLD_REACHED = "sales.threshold_reached";
const PLAYBOOK_URI = "skill://stockroom/company-playbook/SKILL.md";
const ARRIVES_WITHIN_MS = 30_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const accounts = JSON.parse(readFileSync(accountsFile, "utf8"));
let failures = 0;

/** Refreshes the person's token for the company and keeps the new one in the accounts file. */
async function accessToken(key, company) {
  const saved = accounts[key]?.companies?.[company];
  if (saved === undefined) throw new Error(`No sign-in for ${key} in ${company} in the accounts file.`);
  const response = await fetch(`${ORIGIN}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: saved.refreshToken, client_id: saved.clientId, resource: RESOURCE }).toString(),
  });
  if (!response.ok) throw new Error(`The token refresh for ${key} failed: HTTP ${response.status}.`);
  const tokens = await response.json();
  saved.accessToken = tokens.access_token;
  if (tokens.refresh_token) saved.refreshToken = tokens.refresh_token;
  writeFileSync(accountsFile, JSON.stringify(accounts, null, 2));
  return saved.accessToken;
}

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** The JSON-RPC messages of a body: one JSON message or a list, or an event stream's data lines. */
function messagesOf(contentType, text) {
  if (text.trim() === "") return [];
  if (contentType.includes("text/event-stream")) {
    const messages = [];
    for (const event of text.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (data !== "") messages.push(JSON.parse(data));
    }
    return messages;
  }
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

/** A raw 2026-07-28 client for one person, declaring the Events extension, as test/helpers/events-client.ts. */
function client(bearer) {
  let nextId = 1;
  async function request(method, params) {
    const id = nextId++;
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": VERSION,
      "Mcp-Method": method,
      Authorization: `Bearer ${bearer}`,
    };
    // tools/call and events/* name their tool or event in a header too, and resources/read its URI, as
    // the spec asks: without it the server answers -32020.
    const headerName = method === "resources/read" ? params.uri : method === "tools/call" || method.startsWith("events/") ? params.name : undefined;
    if (typeof headerName === "string") headers["Mcp-Name"] = headerName;
    const meta = {
      [PROTOCOL_VERSION_META_KEY]: VERSION,
      [CLIENT_INFO_META_KEY]: { name: "live-events-15", version: "1.0.0" },
      [CLIENT_CAPABILITIES_META_KEY]: { extensions: { [EVENTS]: {} } },
    };
    const response = await fetch(RESOURCE, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta: meta } }) });
    const messages = messagesOf(response.headers.get("content-type") ?? "", await response.text()).filter(isObject);
    const answer = messages.find((message) => message.id === id) ?? messages.find((message) => "error" in message);
    return { status: response.status, result: isObject(answer?.result) ? answer.result : undefined, error: isObject(answer?.error) ? answer.error : undefined };
  }
  return {
    request,
    callTool: (name, args = {}) => request("tools/call", { name, arguments: args }),
    poll: (name, cursor) => request("events/poll", { name, arguments: {}, cursor }),
  };
}

function check(ok, what) {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
}

const errorOf = (answer) => (answer.error ? `${answer.error.code} "${answer.error.message}"` : `HTTP ${answer.status}`);
const textOf = (result) => (result?.content?.[0]?.type === "text" ? result.content[0].text : "");

/** A cursor from now for one event, or undefined. */
async function cursorFromNow(person, name) {
  const answer = await person.poll(name, null);
  return typeof answer.result?.cursor === "string" ? answer.result.cursor : undefined;
}

/** Polls from `cursor` until an event that `matches` arrives, or the time runs out. */
async function waitForEvent(person, name, cursor, matches, limitMs = ARRIVES_WITHIN_MS) {
  const started = Date.now();
  let position = cursor;
  const seen = [];
  while (Date.now() - started < limitMs) {
    const answer = await person.poll(name, position);
    if (answer.error) return { error: errorOf(answer), seen, ms: Date.now() - started };
    seen.push(...(answer.result?.events ?? []));
    const found = seen.find(matches);
    if (found) return { event: found, seen, ms: Date.now() - started };
    position = answer.result?.cursor ?? position;
    await sleep(1_000);
  }
  return { seen, ms: Date.now() - started };
}

/** Places one order of one unit of the form's first product for its first customer. Gives the order's number. */
async function placeOrder(person) {
  const form = await person.callTool("open_order_form");
  const customer = form.result?.structuredContent?.customers?.[0]?.customer_id;
  const product = form.result?.structuredContent?.products?.[0]?.product_code;
  if (customer === undefined || product === undefined) throw new Error(`The order form gave no customer or product: ${errorOf(form)}.`);
  const placed = await person.callTool("create_order", { customer_id: customer, lines: [{ product_code: product, quantity: 1 }] });
  const orderId = placed.result?.structuredContent?.order_id;
  check(typeof orderId === "number" && placed.result?.isError !== true, `create_order saved order ${orderId ?? "(none)"} ${placed.result?.isError ? textOf(placed.result) : ""}`);
  return orderId;
}

const member = client(await accessToken(memberKey, orgId));
const admin = client(await accessToken(adminKey, orgId));
const otherMember = client(await accessToken(otherMemberKey, otherOrgId));

// 1. The extension is declared.
const discover = await member.request("server/discover", {});
check(isObject(discover.result?.capabilities?.extensions?.[EVENTS]), `server/discover lists ${EVENTS} ${discover.error ? errorOf(discover) : ""}`);

// 2. Cursors from now, here and in the other company.
const from = { orders: await cursorFromNow(member, ORDER_CREATED), targets: await cursorFromNow(member, THRESHOLD_REACHED) };
const otherFrom = { orders: await cursorFromNow(otherMember, ORDER_CREATED), targets: await cursorFromNow(otherMember, THRESHOLD_REACHED) };
check(Object.values({ ...from, ...otherFrom }).every((cursor) => typeof cursor === "string"), "events/poll gives a cursor from now for both events, in both companies");

// 3. An order, and its event within 30 seconds.
const firstOrder = await placeOrder(member);
const ordered = await waitForEvent(member, ORDER_CREATED, from.orders, (event) => event.data?.order_id === firstOrder);
check(ordered.event !== undefined && ordered.ms <= ARRIVES_WITHIN_MS, `order.created for order ${firstOrder} arrived by poll in ${ordered.ms} ms ${ordered.error ?? ""}`);

// 4. The target just above this month's sales, one more order, and one threshold event.
const month = new Date().toISOString().slice(0, 7);
const playbook = await admin.request("resources/read", { uri: PLAYBOOK_URI });
const targetLine = /- Monthly revenue target \([A-Z]{3}\): (.+)$/m.exec(playbook.result?.contents?.[0]?.text ?? "")?.[1];
const previousTarget = targetLine === undefined ? undefined : /^"(\d{1,12}(?:\.\d{1,2})?)"$/.exec(targetLine)?.[1] ?? null;
const summary = await admin.callTool("get_sales_summary", { group_by: "month", from_month: month, to_month: month });
const revenue = Number(summary.result?.structuredContent?.total?.revenue ?? "0");
const target = (revenue + 1).toFixed(2);
const set = await admin.callTool("update_company_playbook", { monthly_revenue_target: target });
check(set.result?.isError !== true && !set.error, `the admin set the monthly revenue target to ${target}, just above this month's ${revenue.toFixed(2)}`);
const secondOrder = await placeOrder(member);
const reached = await waitForEvent(member, THRESHOLD_REACHED, from.targets, (event) => event.data?.month === month && event.data?.threshold === target);
check(reached.event !== undefined, `sales.threshold_reached for ${month} at ${target} arrived by poll in ${reached.ms} ms ${reached.error ?? ""}`);
check(reached.seen.filter((event) => event.data?.threshold === target).length === 1, "it arrived once");
const third = await placeOrder(member);
const again = await waitForEvent(member, THRESHOLD_REACHED, from.targets, (event) => event.data?.threshold === target && event.eventId !== reached.event?.eventId, 10_000);
check(again.event === undefined, `order ${third} in the same month raised no second threshold event`);
if (previousTarget !== undefined) {
  const restored = await admin.callTool("update_company_playbook", { monthly_revenue_target: previousTarget });
  check(restored.result?.isError !== true && !restored.error, `the target is back to ${previousTarget ?? "not set"}`);
} else {
  console.log(`note the playbook's old target couldn't be read, so it stays at ${target}`);
}

// 5. The fallback lists both, newest first, with the same IDs.
const listed = await member.callTool("list_recent_events", { limit: 10 });
const listedIds = (listed.result?.structuredContent?.events ?? []).map((event) => event.eventId);
const orderEvent = ordered.event?.eventId;
const targetEvent = reached.event?.eventId;
check(
  orderEvent !== undefined &&
    targetEvent !== undefined &&
    listedIds.includes(orderEvent) &&
    listedIds.includes(targetEvent) &&
    listedIds.indexOf(targetEvent) < listedIds.indexOf(orderEvent),
  "list_recent_events lists both, the threshold event before the earlier order",
);

// 6. The other company sees neither.
const ours = new Set([orderEvent, targetEvent].filter(Boolean));
for (const [name, cursor] of [[ORDER_CREATED, otherFrom.orders], [THRESHOLD_REACHED, otherFrom.targets]]) {
  const answer = await otherMember.poll(name, cursor);
  const leaked = (answer.result?.events ?? []).filter((event) => ours.has(event.eventId));
  check(!answer.error && leaked.length === 0, `the other company's ${name} poll shows none of these events ${answer.error ? errorOf(answer) : ""}`);
}

console.log(failures === 0 ? "all checks passed" : `${failures} check(s) failed`);
process.exitCode = failures === 0 ? 0 : 1;
