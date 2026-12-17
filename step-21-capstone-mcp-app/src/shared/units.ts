// What one of a product is, and how a quantity is written. Shared by the server and the screens.

/** The units a product can have. The database checks the same words (db/migrations/0003_catalog.sql). */
export const UNITS = [
  "piece", "pair", "dozen", "strip", "pack", "box", "carton", "bag", "bottle", "tin", "jar", "roll",
  "kg", "litre", "metre", "yard",
] as const;
export type Unit = (typeof UNITS)[number];

/** The units that are measured, so they take up to three decimals. The others are counted in whole numbers. */
const MEASURED: ReadonlySet<Unit> = new Set(["kg", "litre", "metre", "yard"]);

/** Whether quantities in this unit must be whole numbers. */
export function isCounted(unit: Unit): boolean {
  return !MEASURED.has(unit);
}

/** The words people here use for some units, for the tools' descriptions, so the model picks the right one. */
export const UNIT_HINT =
  "What one of it is. Local words: bori or katta is bag, packet is pack, darjan is dozen, gaz is yard, adad is piece, dabba is box.";

/** The largest quantity one line may have. */
export const MAX_QUANTITY = 1_000_000;

const PLURALS: Partial<Record<Unit, string>> = { dozen: "dozen", box: "boxes", kg: "kg" };

/** A quantity without its unit: "1,250", "2.5", "0". At most three decimals, as stored. */
export function formatQuantity(quantity: number): string {
  return quantity.toLocaleString("en-US", { maximumFractionDigits: 3 });
}

/** The unit's word for a quantity: "box" for one, "boxes" for any other. */
export function unitWord(quantity: number, unit: Unit): string {
  return Math.abs(quantity) === 1 ? unit : (PLURALS[unit] ?? `${unit}s`);
}

/** A quantity with its unit: "1 box", "12 boxes", "2.5 kg". */
export function quantityOf(quantity: number, unit: Unit): string {
  return `${formatQuantity(quantity)} ${unitWord(quantity, unit)}`;
}

/** A change with its sign: "+12 boxes", "-3 boxes", "0 boxes". */
export function changeOf(quantity: number, unit: Unit): string {
  return quantity > 0 ? `+${quantityOf(quantity, unit)}` : quantityOf(quantity, unit);
}
