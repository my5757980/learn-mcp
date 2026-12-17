// Amounts of money. They travel as text with two decimals ("1250.00") and are worked out in whole hundredths with
// BigInt, never in floating point. The server and the screens share this file, so the total on the form is the
// total on the order. The currency is the company's label; nothing is ever converted.

/** The currencies a company can label its amounts with. */
export const CURRENCIES = ["PKR", "USD", "EUR", "GBP", "AED", "SAR"] as const;
export type Currency = (typeof CURRENCIES)[number];

/** An amount as a tool takes it: up to 10 digits, then up to two decimals. */
export const MONEY_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;

/** An amount such as "10000.5" in whole hundredths: 1000050n. */
export function hundredths(amount: string): bigint {
  const [whole = "0", fraction = ""] = amount.split(".");
  return BigInt(whole) * 100n + BigInt(`${fraction}00`.slice(0, 2));
}

/** Whole hundredths as text with two decimals: 1000050n is "10000.50". */
export function amountText(value: bigint): string {
  const digits = value.toString().padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/**
 * What `quantity` costs at `unitPrice`, in whole hundredths. A quantity has at most three decimals, so it is an
 * exact number of thousandths. Half a hundredth is rounded up, as Postgres's round() does.
 */
export function lineTotal(quantity: number, unitPrice: string): bigint {
  return (BigInt(Math.round(quantity * 1000)) * hundredths(unitPrice) + 500n) / 1000n;
}

/** The total of lines, as text. */
export function orderTotal(lines: readonly { quantity: number; unit_price: string }[]): string {
  return amountText(lines.reduce((sum, line) => sum + lineTotal(line.quantity, line.unit_price), 0n));
}

/** Compares two amounts: below zero when `a` is smaller, zero when they are equal. */
export function compareAmounts(a: string, b: string): number {
  const difference = hundredths(a) - hundredths(b);
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

/** An amount for people: "12,450.00", with the currency after it when one is given: "12,450.00 PKR". */
export function formatMoney(amount: string, currency?: string): string {
  const [whole = "0", fraction = "00"] = amount.split(".");
  const written = `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${`${fraction}00`.slice(0, 2)}`;
  return currency === undefined ? written : `${written} ${currency}`;
}
