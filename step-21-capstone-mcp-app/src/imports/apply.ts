// Works through a piece of a list, with the same functions as the tools for one product, one supplier's prices and one
// count. A row that can't be used gets its reason and doesn't stop the others.

import { recordCount } from "../inventory/movements";
import { addProducts } from "../inventory/new-products";
import { type FoundProduct, lookUpProducts, quantityProblem, retiredProblem } from "../inventory/products";
import { savePrices } from "../inventory/suppliers";
import { asData } from "../shared/text";
import type { TenantDb } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { type Read, readCountRow, readPriceRow, readProductRow } from "./rows";
import { type Outcome, type Work, linesOf } from "./store";

type Person = Pick<TenantContext, "userId">;

/** Does what the rows say, and returns what became of each. */
export async function applyRows(db: TenantDb, person: Person, work: Work): Promise<Outcome[]> {
  switch (work.kind) {
    case "products":
      return addTheProducts(db, person, work);
    case "supplier_prices":
      return saveThePrices(db, work);
    case "stock_count":
      return recordTheCount(db, person, work);
  }
}

/** What a row says, under its line. */
interface Line<T> {
  line: number;
  value: T;
}

/** Reads the rows. The ones that can't be read are in `failed` already. */
function readAll<T>({ rows, layout }: Work, read: (layout: Work["layout"], given: string) => Read<T>): { lines: Line<T>[]; failed: Outcome[] } {
  const lines: Line<T>[] = [];
  const failed: Outcome[] = [];
  for (const { line, given } of rows) {
    const { value, problem } = read(layout, given);
    if (problem === undefined) lines.push({ line, value });
    else failed.push({ line, problem });
  }
  return { lines, failed };
}

async function addTheProducts(db: TenantDb, person: Person, work: Work): Promise<Outcome[]> {
  const { lines, failed } = readAll(work, readProductRow);
  const added = await addProducts(db, person, lines.map(({ value }) => value));
  return [...failed, ...added.map((outcome, index) => ({ line: lines[index]!.line, ...outcome }))];
}

async function saveThePrices(db: TenantDb, work: Work): Promise<Outcome[]> {
  const { lines, failed } = readAll(work, readPriceRow);
  const { found, notFound } = await findProductOfEach(db, work.import, lines, () => undefined);
  await savePrices(db, work.supplierNumber!, found.map(({ product, value }) => ({ code: product.code, unit_price: value.unit_price })));
  return [...failed, ...notFound, ...found.map(({ line, product }) => ({ line, code: product.code }))];
}

async function recordTheCount(db: TenantDb, person: Person, work: Work): Promise<Outcome[]> {
  const { lines, failed } = readAll(work, readCountRow);
  const { found, notFound } = await findProductOfEach(
    db,
    work.import,
    lines,
    (product, { counted }) => retiredProblem(product) ?? quantityProblem(product, counted, "counted"),
  );
  if (found.length > 0) {
    await recordCount(db, person, found.map(({ product, value }) => ({ product: product.code, counted: value.counted })), `Import ${work.import}`);
  }
  return [...failed, ...notFound, ...found.map(({ line, product }) => ({ line, code: product.code }))];
}

/**
 * Finds each row's product. `check` may refuse one. A product counts once in a whole import, whichever piece its rows
 * are in: with two counts or two prices for it, nobody can say which one is right.
 */
async function findProductOfEach<T extends { product: string }>(
  db: TenantDb,
  importNumber: number,
  lines: Line<T>[],
  check: (product: FoundProduct, value: T) => string | undefined,
): Promise<{ found: (Line<T> & { product: FoundProduct })[]; notFound: Outcome[] }> {
  const looked = await lookUpProducts(db, lines.map(({ value }) => value.product));
  const used = await linesOf(db, importNumber, looked.flatMap(({ product }) => product?.code ?? []));
  const found: (Line<T> & { product: FoundProduct })[] = [];
  const notFound: Outcome[] = [];
  for (const [index, { line, value }] of lines.entries()) {
    const { product, problem } = looked[index]!;
    if (product === undefined) {
      notFound.push({ line, problem });
      continue;
    }
    const before = used.get(product.code);
    const wrong = before === undefined ? check(product, value) : `Line ${before} already had ${product.code} ${asData(product.name)}. That one was used.`;
    if (wrong !== undefined) {
      notFound.push({ line, problem: wrong });
      continue;
    }
    used.set(product.code, line);
    found.push({ line, value, product });
  }
  return { found, notFound };
}
