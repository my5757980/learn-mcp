import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OrderCard } from "../../src/screens/order-card";
import type { StockTable } from "../../src/screens/stock-table";
import { runInTenantTransaction, sql, withTenant } from "../../src/tenancy/db";
import { deliver, saveList } from "../helpers/imports";
import { type ToolCall, callOnce, confirmationIn } from "../helpers/mcp-client";
import { appClient, asOwner } from "../helpers/pg";
import { type Caller, type Shop, callerFor, closeCallers, data, newShop, refusal } from "../helpers/shop";
import { CHANGING, READING } from "../helpers/tool-arguments";

// Two companies with the same codes and the same numbers: RICE is RICE in both, and order 1 is order 1 in both. Only
// the names differ, so any answer that holds the other company's mark holds its data.

const LAHORE = " (Lahore)";
const QUETTA = " (Quetta)";

let lahore: Shop;
let quetta: Shop;

/** A shop with an order that was sent and half received, and one that waits, so every table has rows. */
async function busyShop(mark: string): Promise<Shop> {
  const shop = await newShop({ name: `General Store${mark}`, mark, approvalLimit: "20000" });
  const manager = await callerFor(shop.manager);
  data(await manager("create_purchase_order", { supplier: "1", lines: [{ product: "RICE", quantity: 2 }], note: `For Friday${mark}` }));
  data(await manager("mark_order_sent", { order_number: 1 }));
  data(await manager("receive_delivery", { order_number: 1, delivery_number: 1, lines: [{ product: "RICE", quantity: 1 }], note: `One bag short${mark}` }));
  data(await manager("create_purchase_order", { supplier: "1", lines: [{ product: "RICE", quantity: 10 }], note: `Big one${mark}` }));
  data(await manager("update_company_playbook", { reorder_rules: [`Rice first${mark}`] }));
  data(await manager("invite_member", { email: `friend.${shop.orgId}@example.com` }));
  // An import that is finished, with a row that failed: nobody here sells anything called "Nothing".
  await deliver((await saveList(shop.manager, "stock_count", `product,counted\nTEA,4\nNothing${mark},1`)).pieces);
  return shop;
}

beforeAll(async () => {
  [lahore, quetta] = [await busyShop(LAHORE), await busyShop(QUETTA)];
}, 60_000);
afterAll(closeCallers);

/** Everything an answer holds, words and fields. */
const everything = (answer: ToolCall) => answer.texts.join("\n") + JSON.stringify(answer.structured ?? {});

/** Every row the company has, in every table, as text: two equal ones mean that nothing was touched. */
async function rowsAsText(orgId: string): Promise<string> {
  return asOwner(async (owner) => {
    const { rows: tables } = await owner.query<{ name: string }>(
      "SELECT c.relname AS name FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' ORDER BY 1",
    );
    const all = [];
    for (const { name } of tables) {
      const { rows } = await owner.query(`SELECT to_jsonb(t)::text AS row FROM public.${name} t WHERE org_id = $1 ORDER BY 1`, [orgId]);
      all.push([name, rows]);
    }
    return JSON.stringify(all);
  });
}

describe("reading", () => {
  it.each(Object.entries(READING))("%s shows each company its own data only", async (tool, args) => {
    const [ours, theirs] = [await (await callerFor(lahore.manager))(tool, args), await (await callerFor(quetta.manager))(tool, args)];
    data(ours);
    data(theirs);
    for (const other of [QUETTA, quetta.orgId, quetta.staff.identity.userId, quetta.manager.identity.userId]) expect(everything(ours)).not.toContain(other);
    for (const other of [LAHORE, lahore.orgId, lahore.staff.identity.userId, lahore.manager.identity.userId]) expect(everything(theirs)).not.toContain(other);
  });

  it("finds nothing by the other company's names, and says nothing about them", async () => {
    const staff = await callerFor(lahore.staff);
    const guesses: [string, Record<string, unknown>][] = [
      ["get_product", { product: `Sugar${QUETTA}` }],
      ["get_product", { product: `cheeni${QUETTA}` }],
      ["get_supplier", { supplier: `Karim Traders${QUETTA}` }],
      ["list_stock_movements", { product: `Sugar${QUETTA}` }],
      ["show_purchase_order", { order_number: 3 }],
    ];
    for (const [tool, args] of guesses) {
      const answer = refusal(await staff(tool, args));
      // The caller's own words may come back, quoted. Nothing else of the other company does.
      expect(answer.replaceAll(JSON.stringify(Object.values(args)[0]), ""), tool).not.toContain("Quetta");
    }
    const found = data<StockTable>(await staff("show_stock", { search: "Quetta" }));
    expect([found.products, found.rows]).toEqual([0, []]);
  });

  it("goes on in its own list with a page marker from the other company", async () => {
    const shops = await Promise.all([LAHORE, QUETTA].map((mark) => newShop({ mark })));
    for (const shop of shops) {
      await asOwner((owner) =>
        owner.query(
          "INSERT INTO public.products (org_id, product_code, name, unit) SELECT $1, 'X-' || n, 'Extra ' || lpad(n::text, 2, '0') || $2, 'piece' FROM generate_series(1, 30) n",
          [shop.orgId, shop === shops[0] ? LAHORE : QUETTA],
        ),
      );
    }
    const [ours, theirs] = await Promise.all(shops.map((shop) => callerFor(shop.staff)));
    const marker = data<StockTable>(await theirs!("show_stock")).next_cursor;
    expect(marker).toBeDefined();
    const next = await ours!("show_stock", { cursor: marker });
    data(next);
    expect(everything(next)).not.toContain("Quetta");
  });
});

describe("changing", () => {
  it("leaves the other company's rows exactly as they were, whatever is changed here", async () => {
    const before = await rowsAsText(quetta.orgId);
    // A company of its own for the changes, with the same codes and numbers again.
    const here = await busyShop(LAHORE);
    const manager = await callerFor(here.manager);
    for (const [tool, args] of Object.entries(CHANGING)) {
      // Order 1 has a delivery already, and order 2 waits for a manager.
      const own = "order_number" in args ? { ...args, order_number: tool === "receive_delivery" ? 1 : 2, ...(tool === "receive_delivery" ? { delivery_number: 2 } : {}) } : args;
      const answer = await manager(tool, own);
      if (tool !== "remove_member") data(answer);
    }
    expect(await rowsAsText(quetta.orgId)).toBe(before);
    expect(await rowsAsText(here.orgId)).not.toContain("Quetta");
  });

  it("can't reach an order that only the other company has", async () => {
    const other = await callerFor(quetta.manager);
    const third = data<OrderCard>(await other("create_purchase_order", { supplier: "1", lines: [{ product: "SUGAR", quantity: 1 }] }));
    expect(third.number).toBe(3);
    const before = await rowsAsText(quetta.orgId);
    const manager = await callerFor(lahore.manager);
    for (const [tool, args] of [
      ["mark_order_sent", {}],
      ["receive_delivery", { delivery_number: 1 }],
      ["cancel_purchase_order", { reason: "Not ours" }],
      ["approve_purchase_order", {}],
    ] as const) {
      expect(refusal(await manager(tool, { order_number: 3, ...args })), tool).toBe("There is no purchase order 3 here. list_purchase_orders shows them.");
    }
    expect(await rowsAsText(quetta.orgId)).toBe(before);
  });

  it("can't be confirmed with the other company's confirmation", async () => {
    const [ours, theirs] = [await callerFor(lahore.manager, callOnce), await callerFor(quetta.manager, callOnce)];
    const confirmation = confirmationIn(await theirs("approve_purchase_order", { order_number: 2 }));
    expect(confirmation).toBeDefined();
    expect(refusal(await ours("approve_purchase_order", { order_number: 2, confirmation }))).toContain("another person or another company");
  });
});

describe("both companies at the same moment", () => {
  it("get their own answers, however their calls are mixed", async () => {
    const callers: [string, Caller][] = [
      ["Lahore", await callerFor(lahore.staff)],
      ["Quetta", await callerFor(quetta.staff)],
    ];
    const calls = Array.from({ length: 12 }, (_, i) => callers[i % 2]!);
    const answers = await Promise.all(calls.map(async ([city, caller]) => [city, await caller("show_purchase_order", { order_number: 1 })] as const));
    for (const [city, answer] of answers) {
      expect(data<OrderCard>(answer).note).toBe(`For Friday (${city})`);
    }
  });

  it("can follow each other on one connection, as in Hyperdrive's pool: the company ends with its transaction", async () => {
    const client = await appClient();
    const NAME = sql`SELECT name FROM public.products WHERE org_id = $1 AND product_code = 'RICE'`;
    const ALL = sql`SELECT count(*)::integer AS n FROM public.products WHERE $1::text IS NOT NULL`;
    try {
      for (const [shop, mark] of [[lahore, LAHORE], [quetta, QUETTA], [lahore, LAHORE]] as const) {
        const scope = { orgId: shop.orgId, requestId: "one-connection" };
        const [row] = await runInTenantTransaction(client, scope, "read", (db) => db.query(NAME));
        expect(row?.name).toBe(`Basmati rice 25 kg${mark}`);
        // Even a query that forgot the company sees this one's rows only.
        const [seen] = await runInTenantTransaction(client, scope, "read", (db) => db.query<{ n: number }>(ALL));
        expect(seen?.n).toBe(5);
      }
      // Between transactions there is no company, so there is nothing to see.
      expect((await client.query("SELECT count(*)::integer AS n FROM public.products")).rows).toEqual([{ n: 0 }]);
    } finally {
      await client.end();
    }
  });

  it("never start without a company that has a safe ID", async () => {
    const nothing = () => withTenant({ orgId: "shop'; --", requestId: "unsafe" }, "read", async () => "ran");
    await expect(nothing()).rejects.toThrow("The company ID isn't valid");
  });
});
