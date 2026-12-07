// The demo company's sample data, as a plan: its categories, products and customers, and the
// problems planted in its spreadsheet on purpose (research R7). scripts/generate-sample-data.ts
// writes migration 0001 from this plan, and the tests look for the planted problems by these
// names. Every name, email and number is made up; emails use example.com, a reserved domain.

/** The demo company. Its ID matches ID_PATTERN in src/tenant.ts. */
export const DEMO_COMPANY = "stockroom-demo";

/** The year of sales: 1 December 2025 to 30 November 2026. */
export const PERIOD = { first: "2025-12-01", last: "2026-11-30" } as const;

/** How much data: 200 orders that split into exactly 400 order lines. */
export const SIZE = { orders: 200, lines: 400, firstOrderNumber: 1001 } as const;

/** The problems planted in the spreadsheet. Each "switch" date is when the value changed. */
export const PLANTED = {
  /** One customer written with two cities: an update anomaly. The later city wins. */
  twoCities: {
    name: "Hamza Siddiqui",
    email: "hamza.siddiqui@example.com",
    old: "Lahore",
    kept: "Islamabad",
    switch: "2026-05-01",
  },
  /** One product spelled two ways. The later spelling wins. */
  twoSpellings: { code: "P-05", old: "Cooking Oil 5 Ltr", kept: "Cooking Oil 5L", switch: "2026-04-01" },
  /** One product filed under two categories. The later category wins. */
  twoCategories: { code: "P-12", old: "C-GRO", kept: "C-BEV", switch: "2026-03-01" },
  /** One real price change. Old orders keep the old price; the catalog gets the new one. */
  priceChange: { code: "P-07", old: "1600.00", kept: "1750.00", switch: "2026-06-01" },
  /** One product sold in a single row: delete that row and the product is gone (a delete anomaly). */
  singleRow: { code: "P-25" },
  /** One order whose email is written with capitals, on each of its rows. First normal form lower-cases it. */
  mixedCaseEmail: { email: "sana.malik@example.com", written: "Sana.Malik@Example.com" },
  /** How many rows hold several products in one cell, as lists in step, separated by "; ". */
  listRows: 4,
  /** Two products in the catalog that were never sold, added by migration 0005 (FR-012). */
  neverSold: [
    { code: "P-26", name: "Honey 500g", category: "C-GRO", price: "1450.00" },
    { code: "P-27", name: "Hand Sanitizer 500ml", category: "C-PER", price: "650.00" },
  ],
} as const;

export const CATEGORIES = [
  { code: "C-GRO", name: "Groceries" },
  { code: "C-BEV", name: "Beverages" },
  { code: "C-HOM", name: "Household" },
  { code: "C-PER", name: "Personal Care" },
  { code: "C-SNK", name: "Snacks" },
] as const;

/** The 25 products that were sold, with their catalog price in rupees and their latest category. */
export const PRODUCTS = [
  { code: "P-01", name: "Basmati Rice 5kg", category: "C-GRO", price: "1850.00" },
  { code: "P-02", name: "Wheat Flour 10kg", category: "C-GRO", price: "1450.00" },
  { code: "P-03", name: "Sugar 1kg", category: "C-GRO", price: "165.00" },
  { code: "P-04", name: "Red Lentils 1kg", category: "C-GRO", price: "380.00" },
  { code: "P-05", name: "Cooking Oil 5L", category: "C-GRO", price: "2650.00" },
  { code: "P-06", name: "Mineral Water 1.5L", category: "C-BEV", price: "90.00" },
  { code: "P-07", name: "Black Tea 950g", category: "C-BEV", price: "1750.00" },
  { code: "P-08", name: "Mango Juice 1L", category: "C-BEV", price: "290.00" },
  { code: "P-09", name: "Instant Coffee 100g", category: "C-BEV", price: "950.00" },
  { code: "P-10", name: "Dishwash Liquid 1L", category: "C-HOM", price: "450.00" },
  { code: "P-11", name: "Laundry Detergent 2kg", category: "C-HOM", price: "1250.00" },
  { code: "P-12", name: "Green Tea 25 Bags", category: "C-BEV", price: "420.00" },
  { code: "P-13", name: "Floor Cleaner 1L", category: "C-HOM", price: "520.00" },
  { code: "P-14", name: "Tissue Box 150 Sheets", category: "C-HOM", price: "220.00" },
  { code: "P-15", name: "Garbage Bags 30 pcs", category: "C-HOM", price: "310.00" },
  { code: "P-16", name: "Bath Soap 3-pack", category: "C-PER", price: "420.00" },
  { code: "P-17", name: "Shampoo 400ml", category: "C-PER", price: "780.00" },
  { code: "P-18", name: "Toothpaste 150g", category: "C-PER", price: "260.00" },
  { code: "P-19", name: "Hand Wash 250ml", category: "C-PER", price: "340.00" },
  { code: "P-20", name: "Shaving Gel 200ml", category: "C-PER", price: "690.00" },
  { code: "P-21", name: "Salted Crisps 70g", category: "C-SNK", price: "100.00" },
  { code: "P-22", name: "Chocolate Biscuits 12-pack", category: "C-SNK", price: "480.00" },
  { code: "P-23", name: "Roasted Peanuts 250g", category: "C-SNK", price: "350.00" },
  { code: "P-24", name: "Nimko Mix 400g", category: "C-SNK", price: "420.00" },
  { code: "P-25", name: "Dates Gift Box 1kg", category: "C-SNK", price: "2200.00" },
] as const;

/** 32 made-up customers: small shops and their owners, with a home city each. */
export const CUSTOMERS = [
  { name: "Ayesha Khan", city: "Karachi" },
  { name: "Bilal Ahmed", city: "Lahore" },
  { name: "Fatima Raza", city: "Karachi" },
  { name: "Hamza Siddiqui", city: "Islamabad" },
  { name: "Imran Qureshi", city: "Rawalpindi" },
  { name: "Javeria Aslam", city: "Faisalabad" },
  { name: "Kamran Butt", city: "Lahore" },
  { name: "Laiba Tariq", city: "Multan" },
  { name: "Mahnoor Iqbal", city: "Karachi" },
  { name: "Nadeem Akhtar", city: "Peshawar" },
  { name: "Omer Farooq", city: "Islamabad" },
  { name: "Rabia Saleem", city: "Hyderabad" },
  { name: "Sana Malik", city: "Lahore" },
  { name: "Tahir Mehmood", city: "Sialkot" },
  { name: "Usman Ghani", city: "Quetta" },
  { name: "Wajiha Noor", city: "Karachi" },
  { name: "Yasir Hussain", city: "Faisalabad" },
  { name: "Zainab Abbas", city: "Multan" },
  { name: "Adeel Rehman", city: "Rawalpindi" },
  { name: "Bushra Kazmi", city: "Lahore" },
  { name: "Danish Riaz", city: "Karachi" },
  { name: "Erum Shah", city: "Hyderabad" },
  { name: "Farhan Ali", city: "Peshawar" },
  { name: "Ghazala Pervez", city: "Islamabad" },
  { name: "Haris Javed", city: "Sialkot" },
  { name: "Iqra Yousaf", city: "Lahore" },
  { name: "Junaid Anwar", city: "Karachi" },
  { name: "Kiran Zafar", city: "Multan" },
  { name: "Mohsin Baig", city: "Quetta" },
  { name: "Nida Haider", city: "Faisalabad" },
  { name: "Raheel Sheikh", city: "Karachi" },
  { name: "Saima Naqvi", city: "Islamabad" },
] as const;

/** The email of a customer: first.last@example.com, in lower case. */
export function emailOf(name: string): string {
  return `${name.toLowerCase().replace(/[^a-z ]/g, "").trim().replace(/\s+/g, ".")}@example.com`;
}
