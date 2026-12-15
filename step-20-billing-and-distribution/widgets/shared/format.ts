// How the screens write numbers. Amounts arrive from the tools as text with two decimals (Postgres
// numeric), so they are grouped here as text and never turned into floating-point numbers.

/** Groups the whole part in threes: "1234567.50" becomes "1,234,567.50". */
export function groupDigits(amount: string): string {
  const [whole, fraction] = amount.split(".");
  const sign = whole.startsWith("-") ? "-" : "";
  const digits = whole.slice(sign.length).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${digits}${fraction === undefined ? "" : `.${fraction}`}`;
}

/** An amount in the company's currency, such as "PKR 1,234.50". Nothing is converted. */
export function money(amount: string, currency: string): string {
  return `${currency} ${groupDigits(amount)}`;
}

/** A count with its noun, such as "1 order" or "1,204 orders". */
export function counted(count: number, one: string, many: string): string {
  return `${groupDigits(String(count))} ${count === 1 ? one : many}`;
}
