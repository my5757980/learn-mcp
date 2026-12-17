import { MAX_QUANTITY, type Unit, formatQuantity, isCounted, unitWord } from "../../src/shared/units";

/** A quantity as a person typed it: a number, or what is wrong with it. */
export type Typed = { ok: true; quantity: number } | { ok: false; error: string };

/**
 * Reads a quantity that a person typed, in the product's unit. An empty field is 0, which leaves the product out. The
 * server checks every quantity again: this only says it sooner.
 */
export function readQuantity(text: string, unit: Unit, most: number = MAX_QUANTITY): Typed {
  // People copy what they see, and large quantities are shown with commas.
  const plain = text.trim().replaceAll(",", "");
  if (plain === "") return { ok: true, quantity: 0 };
  if (!/^\d{1,10}(\.\d*)?$/.test(plain)) return { ok: false, error: "Type a number, such as 12." };
  const quantity = Number(plain);
  if (quantity > most) return { ok: false, error: `At most ${formatQuantity(most)}.` };
  if (isCounted(unit) && !Number.isInteger(quantity)) return { ok: false, error: `Whole ${unitWord(2, unit)} only.` };
  if (/\.\d{4,}$/.test(plain)) return { ok: false, error: "At most three decimals." };
  return { ok: true, quantity };
}
