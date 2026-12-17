// The parts of the dashboard. The model reads their descriptions to choose, the server fills the ones it chose
// (src/inventory/dashboard.ts), and the screen draws them.

/** The parts, with what each one answers. */
export const PARTS = {
  key_figures: "how many products there are, how many are low or out, what the stock is worth, and the open, waiting and late orders",
  low_stock: "the products that ran out or are low, with what is on its way and how many days are left",
  open_orders: "the purchase orders that aren't finished, late ones first",
  stock_value_by_category: "where the money in stock sits, by category",
  fast_movers: "what was sold or used most, by its cost",
  slow_movers: "what is in stock and hasn't moved, with the money tied up in it",
  spend_by_supplier: "what came in from each supplier, in money",
  losses: "what was damaged or lost, with its cost",
} as const;
export type PartName = keyof typeof PARTS;
export const PART_NAMES = Object.keys(PARTS) as [PartName, ...PartName[]];

/** The parts that look back over a period. The others show right now. */
const LOOKING_BACK: ReadonlySet<PartName> = new Set(["fast_movers", "slow_movers", "spend_by_supplier", "losses"]);

export function hasPeriod(part: PartName): boolean {
  return LOOKING_BACK.has(part);
}

/** The most parts on one dashboard: a screen that shows everything answers nothing. */
export const MAX_PARTS = 6;

/** The period, in days up to now, when the model doesn't say one. */
export const DEFAULT_DAYS = 28;
