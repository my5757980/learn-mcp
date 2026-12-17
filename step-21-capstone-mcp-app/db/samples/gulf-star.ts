// Gulf Star Hardware: company B of the samples, a made-up hardware shop in Dubai. It sells other things in another
// currency, so that anything of company A's in an answer to company B would stand out at once.

import type { SampleCompany } from "./history.ts";

export const GULF_STAR: SampleCompany = {
  currency: "AED",
  approvalLimit: "2000",
  playbook: {
    reorder_rules: ["Order cable in full rolls of 100 metres.", "Put paint and thinner on one order, to reach Al Quoz's smallest order."],
    approval_rules: ["Omar approves every order above the limit himself."],
  },

  suppliers: [
    { name: "Deira Tools Trading", phone: "+447700900201", deliveryDays: 2, minimumOrder: "500", paymentDays: 30, note: "Ask for the trade price on screws.", orderEvery: 14 },
    { name: "Al Quoz Paints", phone: "+447700900202", deliveryDays: 3, minimumOrder: "1000", paymentDays: 30, orderEvery: 17 },
    { name: "Sharjah Electrical Supplies", phone: "+447700900203", deliveryDays: 1, paymentDays: 15, note: "Cable comes in rolls of 100 metres.", orderEvery: 12 },
  ],

  products: [
    { code: "SCREW-40", name: "Wood screws 40 mm, box of 200", unit: "box", category: "Fixings", reorderLevel: 10, targetLevel: 40, supplier: 1, prices: { 1: "14.50" }, inStock: 23, perDay: 1.4, pack: 10 },
    { code: "SCREW-25", name: "Drywall screws 25 mm, box of 500", unit: "box", category: "Fixings", reorderLevel: 8, targetLevel: 30, supplier: 1, prices: { 1: "19.00" }, inStock: 5, perDay: 1.1, pack: 10 },
    { code: "NAIL-50", name: "Nails 50 mm", unit: "kg", category: "Fixings", reorderLevel: 15, targetLevel: 60, supplier: 1, prices: { 1: "7.25" }, inStock: 33.5, perDay: 2, pack: 10 },
    { code: "SEALANT", name: "Silicone sealant 280 ml", unit: "piece", category: "Fixings", otherNames: ["silicone"], reorderLevel: 24, targetLevel: 96, supplier: 1, prices: { 1: "7.90" }, inStock: 61, perDay: 3, pack: 12 },
    { code: "DRILL-18", name: "Cordless drill 18 V", unit: "piece", category: "Tools", reorderLevel: 3, targetLevel: 8, supplier: 1, prices: { 1: "215.00" }, inStock: 6, perDay: 0.2 },
    { code: "BITS-13", name: "Drill bit set, 13 pieces", unit: "pack", category: "Tools", reorderLevel: 5, targetLevel: 15, supplier: 1, prices: { 1: "32.00" }, inStock: 9, perDay: 0.4, pack: 5 },
    { code: "HAMMER", name: "Claw hammer 450 g", unit: "piece", category: "Tools", reorderLevel: 5, targetLevel: 15, supplier: 1, prices: { 1: "18.50" }, inStock: 11, perDay: 0.3, pack: 5 },
    { code: "TAPE-5M", name: "Measuring tape 5 m", unit: "piece", category: "Tools", reorderLevel: 8, targetLevel: 30, supplier: 1, prices: { 1: "9.75" }, inStock: 0, perDay: 0.8, lastSold: 4 },
    { code: "GLOVES", name: "Work gloves", unit: "pair", category: "Tools", reorderLevel: 20, targetLevel: 80, supplier: 1, prices: { 1: "4.20" }, inStock: 47, perDay: 2, pack: 20 },
    { code: "PAINT-18", name: "White emulsion paint 18 litres", unit: "tin", category: "Paint", reorderLevel: 4, targetLevel: 14, supplier: 2, prices: { 2: "128.00" }, inStock: 9, perDay: 0.4, pack: 2 },
    { code: "PAINT-4", name: "White emulsion paint 4 litres", unit: "tin", category: "Paint", reorderLevel: 10, targetLevel: 36, supplier: 2, prices: { 2: "36.00" }, inStock: 8, perDay: 1, pack: 6 },
    { code: "ROLLER", name: "Paint roller 9 inch", unit: "piece", category: "Paint", reorderLevel: 8, targetLevel: 30, supplier: 2, prices: { 2: "8.25" }, inStock: 19, perDay: 0.8, pack: 10 },
    { code: "THINNER", name: "Paint thinner 1 litre", unit: "bottle", category: "Paint", reorderLevel: 10, targetLevel: 36, supplier: 2, prices: { 2: "9.50" }, inStock: 21, perDay: 0.7, pack: 12 },
    { code: "CABLE-25", name: "Copper cable 2.5 mm", unit: "metre", category: "Electrical", reorderLevel: 200, targetLevel: 900, supplier: 3, prices: { 3: "3.15" }, inStock: 410, perDay: 32, pack: 100 },
    { code: "CABLE-15", name: "Copper cable 1.5 mm", unit: "metre", category: "Electrical", reorderLevel: 200, targetLevel: 900, supplier: 3, prices: { 3: "2.05" }, inStock: 655, perDay: 27, pack: 100 },
    { code: "SWITCH", name: "Light switch, one way", unit: "piece", category: "Electrical", reorderLevel: 20, targetLevel: 80, supplier: 3, prices: { 3: "6.40" }, inStock: 44, perDay: 2, pack: 10 },
    { code: "SOCKET", name: "Double socket 13 A", unit: "piece", category: "Electrical", reorderLevel: 16, targetLevel: 60, supplier: 3, prices: { 3: "11.80" }, inStock: 31, perDay: 1.4, pack: 10 },
    { code: "TAPE-E", name: "Electrical tape", unit: "roll", category: "Electrical", reorderLevel: 30, targetLevel: 120, supplier: 3, prices: { 3: "1.60" }, inStock: 74, perDay: 4, pack: 10 },
    { code: "FAN-56", name: "Ceiling fan 56 inch", unit: "piece", category: "Electrical", supplier: 3, prices: { 3: "132.00" }, inStock: 7, perDay: 0.3, lastSold: 40 },
  ],

  orders: [
    {
      supplier: 1,
      lines: [
        { product: "TAPE-5M", quantity: 30 },
        { product: "HAMMER", quantity: 5 },
      ],
      made: 8,
      by: "manager",
      sent: 8,
      expected: -1,
    },
    // Waits for approval: above the limit.
    {
      supplier: 2,
      lines: [
        { product: "PAINT-4", quantity: 30 },
        { product: "PAINT-18", quantity: 8 },
      ],
      made: 1,
      by: "manager",
    },
  ],

  events: [
    { product: "SEALANT", reason: "damaged", quantity: 3, on: 9, by: "manager", note: "Dried out" },
    { product: "CABLE-25", reason: "count", quantity: -6, on: 15, by: "manager", note: "Monthly count" },
    { product: "GLOVES", reason: "used", quantity: 1, on: 12, by: "manager" },
  ],
};
