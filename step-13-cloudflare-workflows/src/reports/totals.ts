// Merging the pages' sums into the report, and the short summary get_report_status shows
// (specs/step-13-cloudflare-workflows/research.md R5, R6; contracts/mcp-tools.md).
//
// Pure: no database and no Workflow, so the "compute totals" step gives the same report every time
// it runs. Money stays in whole cents until it is shown, so no sum is ever rounded.

import { MAX_PAGES, PAGE_SIZE } from "./names";

/** What a line sums: a month of the year, a product or a customer. */
export type LineKind = "month" | "product" | "customer";

/** One line's sums: the orders, the units and the revenue in whole cents. */
export interface Sum {
  kind: LineKind;
  /** 2026-03 for a month, the product code, or the customer number as text. */
  key: string;
  /** The month's name, the product's name or the customer's name. */
  label: string;
  orders: number;
  units: number;
  cents: number;
}

/** What a "read orders page <n>" step returns: the last order number read, the orders read, their sums. */
export interface PageResult {
  lastOrderId: number;
  orders: number;
  sums: Sum[];
}

/** The finished report: the year's totals, all 12 months, and every product and customer by revenue. */
export interface Report {
  year: number;
  orders: number;
  units: number;
  cents: number;
  months: Sum[];
  products: Sum[];
  customers: Sum[];
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Adds one page's sums for a line into the line's running sums. */
function addInto(line: Sum, sum: Sum): void {
  line.orders += sum.orders;
  line.units += sum.units;
  line.cents += sum.cents;
}

/** Most revenue first; a tie goes by key, customer numbers compared as numbers. */
function byRevenue(a: Sum, b: Sum): number {
  if (a.cents !== b.cents) return b.cents - a.cents;
  if (a.kind === "customer") return Number(a.key) - Number(b.key);
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/**
 * Merges the pages' sums into the year's report. An order is on one page only (the pages are read by
 * order number), so adding the pages' order counts counts each order once. Every month of the year
 * has a line, with zeros when it had no orders, named in full ("March 2026").
 */
export function mergePages(year: number, pages: readonly PageResult[]): Report {
  const months: Sum[] = MONTH_NAMES.map((name, index) => ({
    kind: "month",
    key: `${year}-${String(index + 1).padStart(2, "0")}`,
    label: `${name} ${year}`,
    orders: 0,
    units: 0,
    cents: 0,
  }));
  const products = new Map<string, Sum>();
  const customers = new Map<string, Sum>();
  let orders = 0;

  for (const page of pages) {
    orders += page.orders;
    for (const sum of page.sums) {
      if (sum.kind === "month") {
        const month = months.find((line) => line.key === sum.key);
        // The page query reads the year's orders only, so this would be a bug, not bad data.
        if (month === undefined) throw new Error(`A page summed a month outside ${year}.`);
        addInto(month, sum);
        continue;
      }
      const lines = sum.kind === "product" ? products : customers;
      const line = lines.get(sum.key);
      if (line === undefined) lines.set(sum.key, { ...sum });
      else addInto(line, sum);
    }
  }

  return {
    year,
    orders,
    units: months.reduce((total, month) => total + month.units, 0),
    cents: months.reduce((total, month) => total + month.cents, 0),
    months,
    products: [...products.values()].sort(byRevenue),
    customers: [...customers.values()].sort(byRevenue),
  };
}

/** Whole cents as money with two places: 123450 is "1234.50". Cents are never negative. */
export function money(cents: number): string {
  return `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

/** The summary get_report_status shows: the totals, the 12 months, and the top 5 products and customers. */
export function summarize(report: Report) {
  return {
    orders: report.orders,
    units: report.units,
    revenue: money(report.cents),
    months: report.months.map((month) => ({ month: month.key, orders: month.orders, units: month.units, revenue: money(month.cents) })),
    top_products: report.products
      .slice(0, 5)
      .map((product) => ({ product_code: product.key, name: product.label, units: product.units, revenue: money(product.cents) })),
    top_customers: report.customers
      .slice(0, 5)
      .map((customer) => ({ customer_id: Number(customer.key), name: customer.label, orders: customer.orders, revenue: money(customer.cents) })),
  };
}

/**
 * After page `n` read `orders` orders: a short page was the last one, and a full page means there may
 * be more. After MAX_PAGES full pages, one more page is read only to check: any order on it means the
 * year has more than MAX_PAGES * PAGE_SIZE orders (research R5, a known limit of 100,000 orders; the
 * review round found that exactly 100,000 was refused).
 */
export function nextPage(n: number, orders: number): "next" | "done" | "too_many" {
  if (n > MAX_PAGES) return orders === 0 ? "done" : "too_many";
  if (orders < PAGE_SIZE) return "done";
  return "next";
}
