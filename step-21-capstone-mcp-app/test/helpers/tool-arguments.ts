// Valid arguments for every tool, in a shop that test/helpers/shop.ts filled. The tests that try something with every
// tool use them, so only the thing they try can explain a refusal: one more argument (test/contract.test.ts), a token
// without a scope (test/security/scopes.test.ts), or another company's data (test/tenancy/cross-tenant.test.ts). A new
// tool adds a line here, and those tests check that none is missing.

/** The tools that only read, so any test may call them for real. */
export const READING: Readonly<Record<string, Record<string, unknown>>> = {
  show_stock: {},
  get_product: { product: "RICE" },
  list_stock_movements: {},
  open_reorder_form: {},
  list_purchase_orders: {},
  show_purchase_order: { order_number: 1 },
  list_suppliers: {},
  get_supplier: { supplier: "1" },
  get_import_status: {},
  show_inventory_dashboard: { parts: ["key_figures"] },
  get_company: {},
  list_company_members: {},
};

/** The tools that change something. */
export const CHANGING: Readonly<Record<string, Record<string, unknown>>> = {
  record_stock_movements: { reason: "sold", lines: [{ product: "SUGAR", quantity: 1 }] },
  record_stock_count: { lines: [{ product: "TEA", counted: 3 }] },
  create_purchase_order: { supplier: "1", lines: [{ product: "RICE", quantity: 1 }] },
  approve_purchase_order: { order_number: 1 },
  mark_order_sent: { order_number: 1 },
  receive_delivery: { order_number: 1, delivery_number: 1 },
  cancel_purchase_order: { order_number: 1, reason: "Ordered by mistake" },
  set_supplier_prices: { supplier: "1", prices: [{ product: "RICE", unit_price: "6550" }] },
  add_product: { name: "Match box", unit: "pack" },
  update_product: { product: "TEA", reorder_level: 2 },
  add_supplier: { name: "Bilal Brothers" },
  update_supplier: { supplier: "2", delivery_days: 3 },
  import_from_csv: { kind: "stock_count", csv: "product,counted\nSOAP,9" },
  update_company_settings: { company_name: "Al-Noor General Store" },
  update_company_playbook: { reorder_rules: ["Order rice on Mondays"] },
  invite_member: { email: "new.person@example.com" },
  remove_member: { email: "nobody.here@example.com" },
};

/** Valid arguments for every tool on the server. */
export const VALID_ARGUMENTS: Readonly<Record<string, Record<string, unknown>>> = { ...READING, ...CHANGING };
