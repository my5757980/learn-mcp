import { createMessageBatch } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GAVE_UP, NOT_A_MANAGER } from "../../src/imports/consumer";
import { ROWS_PER_PIECE } from "../../src/imports/queue";
import worker from "../../src/index";
import type { ProductView } from "../../src/tools/product-view";
import { deliver, outcomes, saveList } from "../helpers/imports";
import { type Logs, watchLogs } from "../helpers/logs";
import { asOwner } from "../helpers/pg";
import { addMembership, removeMembership, setRole } from "../helpers/seed";
import { type Caller, type Shop, callerFor, closeCallers, data, ledger, newShop, personIn, rowsOf } from "../helpers/shop";
import { brokenHyperdrive } from "../helpers/worker-with";

// Working through lists in the background: what each kind does, what is said of a row that can't be used, and what
// happens when a piece comes twice, when the person loses their role, and when a database is away.

let shop: Shop;
let orgId: string;
let staff: Caller;
let logs: Logs;

beforeEach(async () => {
  shop = await newShop();
  orgId = shop.orgId;
  staff = await callerFor(shop.staff);
  logs = watchLogs();
  return () => logs.restore();
});
afterAll(closeCallers);

const productNow = async (product: string) => data<ProductView>(await staff("get_product", { product }));

/** What supplier 1 charges, by product, straight from the table. */
async function pricesNow(): Promise<Record<string, string>> {
  return asOwner(async (owner) => {
    const { rows } = await owner.query<{ code: string; price: string }>(
      "SELECT product_code AS code, unit_price::text AS price FROM public.supplier_prices WHERE org_id = $1 AND supplier_number = 1 ORDER BY 1",
      [orgId],
    );
    return Object.fromEntries(rows.map(({ code, price }) => [code, price]));
  });
}

describe("a list of products", () => {
  it("adds each with its category, levels, first price and opening stock, as add_product does", async () => {
    const list = [
      "name,unit,category,other_names,reorder_level,supplier,unit_price,opening_stock",
      "Atta 10 kg,bag,RICE AND FLOUR,flour;aata,4,karim traders,1450,6",
      "Candles,pack,Household,,,,,",
      "Matches,box,household,,10,2,95.50,24",
    ];
    const { number, pieces } = await saveList(shop.manager, "products", list.join("\n"));
    expect(await deliver(pieces)).toEqual({ done: 1, again: [] });

    expect(await outcomes(orgId, number)).toEqual({ 2: "P-0001", 3: "P-0002", 4: "P-0003" });
    expect(await productNow("aata")).toMatchObject({
      code: "P-0001",
      name: "Atta 10 kg",
      category: "Rice and flour",
      reorder_level: 4,
      target_level: 8,
      on_hand: 6,
      usual_supplier: { number: 1 },
      prices: [{ supplier: { number: 1 }, unit_price: "1450.00" }],
    });
    expect(await productNow("Candles")).toMatchObject({ category: "Household", reorder_level: null, on_hand: 0, usual_supplier: null, prices: [] });
    expect(await productNow("Matches")).toMatchObject({ category: "Household", on_hand: 24, usual_supplier: { number: 2 } });
    // One new category for both spellings.
    expect(await rowsOf(orgId, "categories")).toBe(4);
    // The opening stock was recorded by the person who started the import.
    const { movements } = data<{ movements: { by: string; reason: string }[] }>(await staff("list_stock_movements", { product: "Matches" }));
    expect(movements).toMatchObject([{ by: "Maria Manager", reason: "opening" }]);
  });

  it("gives a reason for each row that can't be used, and adds the others", async () => {
    const list = [
      "name,unit,code,supplier,opening_stock,other_names",
      "Salt 800 g,pack,,,,",
      "sugar,kg,,,,",
      "Candles,bori,,,,",
      "Oil 5 litre,tin,oil,,,",
      "Flour,bag,,Nobody & Sons,,",
      "Soap bars,piece,,,1.5,",
      "SALT 800 G,pack,,,,",
      "Vinegar,bottle,,,,cheeni",
      "Ketchup,bottle,P-0001,,,",
      "Jam,jar,,,,",
    ];
    const { number, pieces } = await saveList(shop.manager, "products", list.join("\n"));
    await deliver(pieces);
    const ONE = "A name leads to one product only. Change that one with update_product, or use another name.";
    expect(await outcomes(orgId, number)).toEqual({
      // The list has a P-0001 of its own further down, so the series begins after it.
      2: "P-0002",
      3: `"sugar" already leads to SUGAR "Sugar". ${ONE}`,
      4: expect.stringContaining("unit must be one of piece, pair"),
      5: `"OIL" already leads to OIL "Cooking oil 1 litre". ${ONE}`,
      6: 'No supplier here is called "Nobody & Sons". Add them first with add_supplier.',
      7: '"Soap bars" is counted in whole pieces, so opening_stock can\'t be 1.5.',
      8: `"SALT 800 G" already leads to P-0002 "Salt 800 g". ${ONE}`,
      9: `"cheeni" already leads to SUGAR "Sugar". ${ONE}`,
      10: "P-0001",
      11: "P-0003",
    });
    expect(await rowsOf(orgId, "products")).toBe(5 + 3);
  });
});

describe("a list of prices", () => {
  it("saves what the supplier charges, and leaves the prices that it doesn't name", async () => {
    const list = "product,unit_price\nchawal,6700\nTEA,\"1,150\"\nKetchup,90\nrice,1\nRICE,6800\n";
    const { number, pieces } = await saveList(shop.manager, "supplier_prices", list, 1);
    await deliver(pieces);
    expect(await outcomes(orgId, number)).toEqual({
      2: "RICE",
      3: "TEA",
      4: 'No product here is called "Ketchup".',
      5: 'Line 2 already had RICE "Basmati rice 25 kg". That one was used.',
      6: 'Line 2 already had RICE "Basmati rice 25 kg". That one was used.',
    });
    expect(await pricesNow()).toEqual({ OIL: "560.00", RICE: "6700.00", SUGAR: "150.00", TEA: "1150.00" });
    // Supplier 2 sells rice too, at their own price.
    expect((await productNow("RICE")).prices.map((price) => price.unit_price)).toEqual(["6400.00", "6700.00"]);
  });
});

describe("a stock count", () => {
  it("sets the stock to what was counted, and says in the history which import it was", async () => {
    await (await callerFor(shop.manager))("update_product", { product: "OIL", active: false });
    const list = "product,counted\nRICE,10\ncheeni,180.5\nSOAP,2.5\nOIL,4\nTEA,0";
    const { number, pieces } = await saveList(shop.manager, "stock_count", list);
    await deliver(pieces);
    expect(await outcomes(orgId, number)).toEqual({
      2: "RICE",
      3: "SUGAR",
      4: 'SOAP "Bath soap" is counted in whole pieces, so counted can\'t be 2.5.',
      5: 'OIL "Cooking oil 1 litre" is retired. A manager can bring it back with update_product.',
      6: "TEA",
    });
    expect(await ledger(orgId)).toEqual({ RICE: 10, SOAP: 10, SUGAR: 180.5, TEA: 0 });
    const { movements } = data<{ movements: object[] }>(await staff("list_stock_movements", { product: "RICE" }));
    expect(movements[0]).toMatchObject({ by: "Maria Manager", reason: "count", change: -2, after: 10, note: "Import 1" });
  });

  it("takes a product once, also when its second row comes in another piece", async () => {
    const list = ["product,counted", "RICE,7", ...Array.from({ length: ROWS_PER_PIECE }, (_, n) => `Nothing ${n},1`), "chawal,99", "TEA,1"];
    const { number, pieces } = await saveList(shop.manager, "stock_count", list.join("\n"));
    expect(pieces.map(({ first, last }) => [first, last])).toEqual([[2, 51], [52, 54]]);
    await deliver(pieces);
    const saved = await outcomes(orgId, number);
    expect([saved[2], saved[53], saved[54]]).toEqual(["RICE", 'Line 2 already had RICE "Basmati rice 25 kg". That one was used.', "TEA"]);
    expect(await ledger(orgId)).toMatchObject({ RICE: 7, TEA: 1 });
  });
});

describe("a piece that is delivered again", () => {
  const LIST = "name,unit,opening_stock\nSalt,pack,5\nCandles,pack,7";

  it("finds nothing left to do, one after the other or at the same moment", async () => {
    const { number, pieces } = await saveList(shop.manager, "products", LIST);
    const deliveries = await Promise.all([deliver(pieces), deliver(pieces, { attempt: 2 }), deliver(pieces)]);
    deliveries.push(await deliver(pieces, { attempt: 3 }));
    expect(deliveries).toEqual(Array(4).fill({ done: 1, again: [] }));
    expect(Object.values(await outcomes(orgId, number)).toSorted()).toEqual(["P-0001", "P-0002"]);
    expect(await ledger(orgId)).toMatchObject({ "P-0001": 5, "P-0002": 7 });
    expect(logs.lines().filter((line) => line.event === "import.piece.repeated")).toHaveLength(3);
  });
});

describe("the person who started it", () => {
  const LIST = ["product,counted", "RICE,1", ...Array.from({ length: ROWS_PER_PIECE }, (_, n) => `Nothing ${n},1`), "TEA,1"].join("\n");

  it.each([
    ["is staff now", () => setRole(shop.manager.identity.userId, orgId, "staff")],
    ["has left the company", () => removeMembership(shop.manager.identity.userId, orgId)],
  ])("%s, so the import stops, and what was done before stays", async (_, change) => {
    const { number, pieces } = await saveList(shop.manager, "stock_count", LIST);
    await deliver([pieces[0]]);
    await change();
    expect(await deliver([pieces[1]])).toEqual({ done: 1, again: [] });
    const saved = await outcomes(orgId, number);
    expect([saved[2], saved[52], saved[53]]).toEqual(["RICE", NOT_A_MANAGER, NOT_A_MANAGER]);
    expect(await ledger(orgId)).toMatchObject({ RICE: 1, TEA: 3 });
    // It doesn't go on when they get the role back: the rows have their answer.
    await addMembership(shop.manager.identity.userId, orgId, "manager");
    await deliver(pieces);
    expect(await ledger(orgId)).toMatchObject({ TEA: 3 });
  });

  it("is the one in the import, and nobody can put another one into a message", async () => {
    const { number, pieces } = await saveList(shop.manager, "stock_count", "product,counted\nRICE,1");
    const other = await personIn(orgId, "manager");
    const forged = { ...pieces[0]!, envelope: { ...pieces[0]!.envelope, userId: other.identity.userId } };
    expect(await deliver([forged])).toEqual({ done: 0, again: [30] });
    expect(await outcomes(orgId, number)).toEqual({ 2: "waiting" });
  });
});

describe("when something is away", () => {
  it("tries again after longer and longer waits, and nothing is done by halves", async () => {
    const { number, pieces } = await saveList(shop.manager, "products", "name,unit,opening_stock\nSalt,pack,5");
    const away = { HYPERDRIVE: brokenHyperdrive("closed port") };
    const waits = [];
    for (const attempt of [1, 2, 3, 4]) waits.push(...(await deliver(pieces, { attempt, env: away })).again);
    expect(waits).toEqual([30, 120, 300, 300]);
    expect(await outcomes(orgId, number)).toEqual({ 2: "waiting" });
    // The database is back.
    expect(await deliver(pieces, { attempt: 4 })).toEqual({ done: 1, again: [] });
    expect(await ledger(orgId)).toMatchObject({ "P-0001": 5 });
  });

  it("does nothing when it can't read the person's role, and tries again", async () => {
    const { number, pieces } = await saveList(shop.manager, "stock_count", "product,counted\nRICE,1");
    const DB = { prepare: () => ({ bind: () => ({ first: () => Promise.reject(new Error("D1_ERROR: Network connection lost.")) }) }) };
    expect(await deliver(pieces, { env: { DB: DB as unknown as D1Database } })).toEqual({ done: 0, again: [30] });
    expect(await outcomes(orgId, number)).toEqual({ 2: "waiting" });
    expect(await ledger(orgId)).toMatchObject({ RICE: 12 });
  });

  it("tries again when the import isn't there yet, because it is still being saved", async () => {
    const { pieces } = await saveList(shop.manager, "stock_count", "product,counted\nRICE,1");
    expect(await deliver([{ ...pieces[0]!, import: 2 }])).toEqual({ done: 0, again: [30] });
  });
});

describe("the dead-letter queue", () => {
  it("marks the rows of a piece that failed on every try, and leaves the rest of the import alone", async () => {
    const list = ["product,counted", "RICE,1", ...Array.from({ length: ROWS_PER_PIECE }, (_, n) => `Nothing ${n},1`), "TEA,1"].join("\n");
    const { number, pieces } = await saveList(shop.manager, "stock_count", list);
    expect(await deliver([pieces[1]], { dead: true })).toEqual({ done: 1, again: [] });
    const saved = await outcomes(orgId, number);
    expect([saved[2], saved[51], saved[52], saved[53]]).toEqual(["waiting", "waiting", GAVE_UP, GAVE_UP]);
    await deliver([pieces[0]]);
    expect((await outcomes(orgId, number))[2]).toBe("RICE");
    expect(await ledger(orgId)).toMatchObject({ RICE: 1, TEA: 3 });
  });

  it("drops a piece of an import that was never saved, and waits for a database that is away", async () => {
    const { number, pieces } = await saveList(shop.manager, "stock_count", "product,counted\nRICE,1");
    expect(await deliver([{ ...pieces[0]!, import: 9 }], { dead: true })).toEqual({ done: 1, again: [] });
    expect(await deliver(pieces, { dead: true, env: { HYPERDRIVE: brokenHyperdrive("closed port") } })).toEqual({ done: 0, again: [30] });
    expect(await outcomes(orgId, number)).toEqual({ 2: "waiting" });
  });
});

describe("a message", () => {
  it("is thrown away when it isn't a piece of an import, and changes nothing", async () => {
    const { number, pieces } = await saveList(shop.manager, "stock_count", "product,counted\nRICE,1");
    const [piece] = pieces;
    const wrong = [
      null,
      "RICE,1",
      { ...piece, v: 2 },
      { ...piece, role: "manager" },
      { ...piece, import: "1" },
      { ...piece, envelope: { ...piece!.envelope, orgId: "x'; DROP TABLE products; --" } },
      { ...piece, envelope: { ...piece!.envelope, role: "manager" } },
    ];
    expect(await deliver(wrong)).toEqual({ done: wrong.length, again: [] });
    expect(await outcomes(orgId, number)).toEqual({ 2: "waiting" });
    expect(logs.lines().map((line) => line.event)).toEqual(Array(wrong.length).fill("import.piece.invalid"));
    expect(logs.text()).not.toContain("DROP TABLE");
  });

  it("stays on its queue when the Worker doesn't know that queue", async () => {
    const { pieces } = await saveList(shop.manager, "stock_count", "product,counted\nRICE,1");
    const batch = createMessageBatch("somebody-elses-queue", pieces.map((body) => ({ id: "m1", timestamp: new Date(), attempts: 1, body })));
    await expect(worker.queue(batch, env)).rejects.toThrow("Messages came from a queue that this Worker doesn't know.");
    expect(await ledger(orgId)).toMatchObject({ RICE: 12 });
  });

  it("can't reach another company's import with the same number", async () => {
    const theirs = await newShop();
    const here = await saveList(shop.manager, "stock_count", "product,counted\nRICE,1");
    const there = await saveList(theirs.manager, "stock_count", "product,counted\nRICE,99");
    expect([here.number, there.number]).toEqual([1, 1]);
    await deliver(here.pieces);
    expect(await outcomes(theirs.orgId, 1)).toEqual({ 2: "waiting" });
    expect(await ledger(theirs.orgId)).toMatchObject({ RICE: 12 });
    // This company's manager is nobody there, so a message that names them both does nothing.
    const mixed = { ...there.pieces[0]!, envelope: { ...there.pieces[0]!.envelope, userId: shop.manager.identity.userId } };
    expect(await deliver([mixed])).toEqual({ done: 0, again: [30] });
    expect(await ledger(theirs.orgId)).toMatchObject({ RICE: 12 });
  });

  it("leaves a log line with the company, the request and the counts, and never what a row says", async () => {
    const { pieces } = await saveList(shop.manager, "products", "name,unit\nSecret sauce,bottle\nSugar,kg");
    await deliver(pieces);
    const { requestId } = pieces[0]!.envelope;
    expect(logs.lines()).toEqual([
      { org: orgId, request: requestId, import: 1, first: 2, last: 3, attempt: 1, event: "import.piece.done", done: 1, failed: 1, ms: expect.any(Number) },
    ]);
    for (const word of ["Secret sauce", "Sugar", "Maria", env.BETTER_AUTH_SECRET]) expect(logs.text()).not.toContain(word);
  });
});
