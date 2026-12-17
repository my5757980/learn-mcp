import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FORMER_MEMBER } from "../../src/auth/companies";
import { addProduct } from "../../src/inventory/products";
import { asOwner } from "../helpers/pg";
import { removeMembership } from "../helpers/seed";
import { type Caller, type Shop, callerFor, closeCallers, data, inCompany, ledger, newShop, personIn, recordDaysAgo, refusal, rowsOf } from "../helpers/shop";

// The stock ledger: what went in and out, what was counted, and the history of it. The stock is the sum of the
// movements, so these tests also read the sum straight from the table.

interface Recorded {
  reason?: string;
  different?: number;
  lines: { code: string; before: number; change: number; after: number; status: string; on_order: number }[];
}

interface History {
  movements: { code: string; reason: string; change: number; after: number; by: string; note: string | null; at: string }[];
  next_cursor?: string;
}

let shop: Shop;
let staff: Caller;

// A shop for each test: their numbers would add up otherwise.
beforeEach(async () => {
  shop = await newShop();
  staff = await callerFor(shop.staff);
});
afterAll(closeCallers);

describe("record_stock_movements", () => {
  it("takes out what was sold, by any name, and says what is left and what is low", async () => {
    const result = await staff("record_stock_movements", {
      reason: "sold",
      lines: [
        { product: "cheeni", quantity: 2.5 },
        { product: "bath SOAP", quantity: 4 },
      ],
    });
    expect(data<Recorded>(result)).toEqual({
      reason: "sold",
      lines: [
        { code: "SUGAR", name: "Sugar", unit: "kg", before: 180.5, change: -2.5, after: 178, status: "ok", on_order: 0 },
        { code: "SOAP", name: "Bath soap", unit: "piece", before: 10, change: -4, after: 6, status: "low", on_order: 0 },
      ],
    });
    expect(result.text).toBe(['Recorded as sold.', 'SUGAR "Sugar": -2.5 kg, now 178 kg', 'SOAP "Bath soap": -4 pieces, now 6 pieces, low'].join("\n"));
    expect(await ledger(shop.orgId)).toMatchObject({ SUGAR: 178, SOAP: 6, RICE: 12 });
  });

  it("puts in what was bought or brought back", async () => {
    await staff("record_stock_movements", { reason: "bought", lines: [{ product: "OIL", quantity: 24 }] });
    const result = await staff("record_stock_movements", { reason: "returned_by_customer", lines: [{ product: "OIL", quantity: 1 }], note: "Wrong brand" });
    expect(data<Recorded>(result).lines[0]).toMatchObject({ before: 24, change: 1, after: 25, status: "ok" });
  });

  it("never goes below zero, and then records none of the lines", async () => {
    const before = await rowsOf(shop.orgId, "stock_movements");
    const result = await staff("record_stock_movements", {
      reason: "sold",
      lines: [
        { product: "RICE", quantity: 1 },
        { product: "OIL", quantity: 1 },
        { product: "TEA", quantity: 5 },
      ],
    });
    const words = refusal(result);
    expect(words).toContain('OIL "Cooking oil 1 litre" has 0 tins, not 1 tin');
    expect(words).toContain('TEA "Tea 900 g" has 3 packs, not 5 packs');
    expect(words).toContain("Nothing was changed.");
    expect(await rowsOf(shop.orgId, "stock_movements")).toBe(before);
  });

  it("keeps three decimals exactly: 0.1 and 0.2 more are 0.3 more", async () => {
    await staff("record_stock_movements", { reason: "bought", lines: [{ product: "SUGAR", quantity: 0.1 }] });
    const result = await staff("record_stock_movements", { reason: "bought", lines: [{ product: "SUGAR", quantity: 0.2 }] });
    expect(data<Recorded>(result).lines[0]!.after).toBe(180.8);
  });

  it.each([
    ["half of something that comes in pieces", { product: "SOAP", quantity: 1.5 }, 'SOAP "Bath soap" is counted in whole pieces, so quantity can\'t be 1.5. Nothing was changed.'],
    ["nothing", { product: "SOAP", quantity: 0 }, "quantity must be a number above 0"],
    ["a quantity below zero", { product: "SOAP", quantity: -3 }, "quantity must be a number above 0"],
    ["four decimals", { product: "SUGAR", quantity: 0.1234 }, "quantity takes at most three decimals"],
    ["an unknown product", { product: "sugar cane", quantity: 1 }, 'No product here is called "sugar cane". Close ones: SUGAR "Sugar". Nothing was changed.'],
  ])("refuses %s", async (_, line, words) => {
    expect(refusal(await staff("record_stock_movements", { reason: "sold", lines: [line] }))).toContain(words);
  });

  it("refuses one product under two names, because each quantity would be taken", async () => {
    const result = await staff("record_stock_movements", {
      reason: "used",
      lines: [
        { product: "RICE", quantity: 1 },
        { product: "chawal", quantity: 1 },
      ],
    });
    expect(refusal(result)).toContain('"RICE" and "chawal" are the same product');
  });

  it("lets only one of several people sell the last one", async () => {
    await inCompany(shop.orgId, (db) => addProduct(db, { code: "LAST", name: "The last one", unit: "piece" }));
    await staff("record_stock_movements", { reason: "bought", lines: [{ product: "LAST", quantity: 1 }] });
    const people = await Promise.all([shop.staff, shop.manager, await personIn(shop.orgId), await personIn(shop.orgId)].map((person) => callerFor(person)));
    const results = await Promise.all(people.map((person) => person("record_stock_movements", { reason: "sold", lines: [{ product: "LAST", quantity: 1 }] })));
    expect(results.filter((result) => !result.isError)).toHaveLength(1);
    expect(await ledger(shop.orgId)).toMatchObject({ LAST: 0 });
  });

  it("never makes two calls wait for each other, whatever the order of their lines", async () => {
    const other = await callerFor(shop.manager);
    const line = (product: string) => ({ product, quantity: 1 });
    for (let round = 0; round < 4; round++) {
      const results = await Promise.all([
        staff("record_stock_movements", { reason: "bought", lines: [line("RICE"), line("SOAP"), line("TEA")] }),
        other("record_stock_movements", { reason: "bought", lines: [line("TEA"), line("SOAP"), line("RICE")] }),
      ]);
      for (const result of results) expect(result.isError, result.text).toBe(false);
    }
    expect(await ledger(shop.orgId)).toMatchObject({ RICE: 20, SOAP: 18, TEA: 11 });
  });
});

describe("record_stock_count", () => {
  it("sets the stock to what was counted, and records the difference", async () => {
    const result = await staff("record_stock_count", {
      lines: [
        { product: "RICE", counted: 10 },
        { product: "TEA", counted: 3 },
        { product: "SUGAR", counted: 181.25 },
      ],
      note: "Friday count",
    });
    const recorded = data<Recorded>(result);
    expect(recorded.different).toBe(2);
    expect(recorded.lines.map((line) => [line.code, line.before, line.change, line.after])).toEqual([
      ["RICE", 12, -2, 10],
      ["TEA", 3, 0, 3],
      ["SUGAR", 180.5, 0.75, 181.25],
    ]);
    expect(result.text).toContain("Counted 3 products. 2 had another quantity than expected.");
    expect(result.text).toContain('RICE "Basmati rice 25 kg": 10 bags, -2 bags from the 12 bags expected');
    expect(result.text).toContain('TEA "Tea 900 g": 3 packs, as expected');
    expect(await ledger(shop.orgId)).toMatchObject({ RICE: 10, TEA: 3, SUGAR: 181.25 });
  });

  it("takes the first thing known about a product as its opening stock, not as a difference", async () => {
    await staff("record_stock_count", { lines: [{ product: "OIL", counted: 7 }] });
    await staff("record_stock_count", { lines: [{ product: "OIL", counted: 8 }] });
    const { movements } = data<History>(await staff("list_stock_movements", { product: "OIL" }));
    expect(movements.map((movement) => [movement.reason, movement.change])).toEqual([
      ["count", 1],
      ["opening", 7],
    ]);
  });

  it("counts down to nothing", async () => {
    const result = await staff("record_stock_count", { lines: [{ product: "SOAP", counted: 0 }] });
    expect(data<Recorded>(result).lines[0]).toMatchObject({ change: -10, after: 0, status: "out" });
    expect(result.text).toContain("none left");
  });
});

describe("a retired product", () => {
  it("takes no movement and no count until a manager brings it back", async () => {
    const manager = await callerFor(shop.manager);
    await staff("record_stock_movements", { reason: "lost", lines: [{ product: "TEA", quantity: 3 }] });
    data(await manager("update_product", { product: "TEA", active: false }));
    for (const [tool, args] of [
      ["record_stock_movements", { reason: "bought", lines: [{ product: "TEA", quantity: 1 }] }],
      ["record_stock_count", { lines: [{ product: "TEA", counted: 1 }] }],
    ] as const) {
      expect(refusal(await staff(tool, args)), tool).toContain('TEA "Tea 900 g" is retired.');
    }
    data(await manager("update_product", { product: "TEA", active: true }));
    data(await staff("record_stock_count", { lines: [{ product: "TEA", counted: 1 }] }));
  });
});

describe("list_stock_movements", () => {
  it("shows who did what and why, the newest first, with the stock after each one", async () => {
    await staff("record_stock_movements", { reason: "sold", lines: [{ product: "RICE", quantity: 2 }] });
    await (await callerFor(shop.manager))("record_stock_movements", { reason: "damaged", lines: [{ product: "RICE", quantity: 1 }], note: "Torn bag" });
    const result = await staff("list_stock_movements", { product: "chawal" });
    const { movements } = data<History>(result);
    expect(movements.map(({ reason, change, after, by, note }) => ({ reason, change, after, by, note }))).toEqual([
      { reason: "damaged", change: -1, after: 9, by: "Maria Manager", note: "Torn bag" },
      { reason: "sold", change: -2, after: 10, by: "Salman Staff", note: null },
      { reason: "opening", change: 12, after: 12, by: "Maria Manager", note: null },
    ]);
    expect(result.text.split("\n")[0]).toMatch(/RICE "Basmati rice 25 kg": -1 bag, damaged, then 9 bags, by "Maria Manager", note "Torn bag"$/);
  });

  it("filters by reason and by days, and the stock after each one still counts everything", async () => {
    await recordDaysAgo(shop.orgId, shop.staff.identity.userId, [
      { days: 50, code: "TEA", reason: "bought", quantity: 10 },
      { days: 10, code: "TEA", reason: "sold", quantity: -4 },
    ]);
    const sold = data<History>(await staff("list_stock_movements", { reason: "sold" }));
    expect(sold.movements.map((movement) => [movement.code, movement.change, movement.after])).toEqual([["TEA", -4, 6]]);
    const early = data<History>(await staff("list_stock_movements", { reason: "bought" }));
    expect(early.movements).toEqual([]);
    const all = data<History>(await staff("list_stock_movements", { reason: "bought", days: 60 }));
    expect(all.movements.map((movement) => movement.after)).toEqual([10]);
  });

  it("pages through movements of the same moment, with none twice and none missing", async () => {
    await asOwner((owner) =>
      owner.query(
        `INSERT INTO public.stock_movements (org_id, product_code, recorded_at, recorded_by, reason, quantity)
         SELECT $1, 'TEA', now() - interval '1 day', $2, 'bought', n FROM generate_series(1, 56) AS n`,
        [shop.orgId, shop.staff.identity.userId],
      ),
    );
    const quantities: number[] = [];
    let cursor: string | undefined;
    do {
      const page = data<History>(await staff("list_stock_movements", { reason: "bought", ...(cursor === undefined ? {} : { cursor }) }));
      quantities.push(...page.movements.map((movement) => movement.change));
      cursor = page.next_cursor;
    } while (cursor !== undefined);
    expect(quantities).toHaveLength(56);
    expect(quantities.toSorted((a, b) => a - b)).toEqual(Array.from({ length: 56 }, (_, index) => index + 1));
  });

  it("names nobody who has left the company", async () => {
    const leaver = await personIn(shop.orgId, "staff", { name: "Bilal Gone" });
    await (await callerFor(leaver))("record_stock_movements", { reason: "sold", lines: [{ product: "TEA", quantity: 1 }] });
    await removeMembership(leaver.identity.userId, shop.orgId);
    const result = await staff("list_stock_movements", { reason: "sold" });
    expect(data<History>(result).movements[0]!.by).toBe(FORMER_MEMBER);
    expect(result.text).not.toContain("Bilal");
  });

  it("refuses another list's page marker", async () => {
    const marker = btoa("[3]").replaceAll("=", "");
    expect(refusal(await staff("list_stock_movements", { cursor: marker }))).toContain("That page marker isn't valid.");
  });
});

describe("the ledger itself", () => {
  let owned: Shop;
  beforeAll(async () => {
    owned = await newShop();
  });

  it.each([
    ["goods that went out with a plus", "sold", 1],
    ["goods that came in with a minus", "bought", -1],
    ["an opening of nothing", "opening", 0],
    ["a reason nobody knows", "eaten", -1],
    ["goods received without their order", "received", 1],
  ])("refuses %s, even from the owner", async (_, reason, quantity) => {
    const failure = await recordDaysAgo(owned.orgId, "person-1", [{ days: 0, code: "RICE", reason, quantity }]).catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "23514" });
  });
});
