// Permission per tool.
//
// A token carries scopes: what the person allowed this app to do when they connected. The /mcp guard refuses a
// token without `inventory:read`. The scope gate (src/security/scope-gate.ts) then asks each tools/call for the
// scopes in this table. A scope is the app's permission; the person's role, read from D1 on every request, is
// still checked by each tool. Both must allow a call (two guards, book lesson 18.4): an app granted
// `company:manage` still can't approve an order for a person who is staff.

/** Read the company's stock, suppliers and orders: every request to /mcp needs it. */
export const READ_SCOPE = "inventory:read";
/** Change anything: stock, orders, products, suppliers. */
export const WRITE_SCOPE = "inventory:write";
/** Do what only managers do: the catalog, approvals, people, settings. */
export const MANAGE_SCOPE = "company:manage";

/** Every scope a tool can need, in the order the 401 challenge and the consent page name them. */
export const TOOL_SCOPE_SET = [READ_SCOPE, WRITE_SCOPE, MANAGE_SCOPE] as const;

type Scopes = readonly [string, ...string[]];

const READ: Scopes = [READ_SCOPE];
const CHANGE: Scopes = [READ_SCOPE, WRITE_SCOPE];
const MANAGER_READ: Scopes = [READ_SCOPE, MANAGE_SCOPE];
const MANAGER_CHANGE: Scopes = [READ_SCOPE, WRITE_SCOPE, MANAGE_SCOPE];

/**
 * The scopes each tool needs. A tool missing from this table needs every scope, so a new tool is never open to
 * an app with less until someone decides its row here. test/security/scopes.test.ts checks the table against
 * tools/list: a tool that isn't read-only must need `inventory:write`, and the other way round.
 */
export const TOOL_SCOPES: Readonly<Record<string, Scopes>> = {
  // Reading: staff and managers.
  show_stock: READ,
  get_product: READ,
  list_stock_movements: READ,
  list_suppliers: READ,
  get_supplier: READ,
  open_reorder_form: READ,
  list_purchase_orders: READ,
  show_purchase_order: READ,
  show_inventory_dashboard: READ,
  get_company: READ,
  // The everyday work: staff and managers.
  record_stock_movements: CHANGE,
  record_stock_count: CHANGE,
  create_purchase_order: CHANGE,
  mark_order_sent: CHANGE,
  receive_delivery: CHANGE,
  // What only managers do.
  approve_purchase_order: MANAGER_CHANGE,
  cancel_purchase_order: MANAGER_CHANGE,
  set_supplier_prices: MANAGER_CHANGE,
  add_product: MANAGER_CHANGE,
  update_product: MANAGER_CHANGE,
  add_supplier: MANAGER_CHANGE,
  update_supplier: MANAGER_CHANGE,
  import_from_csv: MANAGER_CHANGE,
  get_import_status: MANAGER_READ,
  update_company_settings: MANAGER_CHANGE,
  update_company_playbook: MANAGER_CHANGE,
  invite_member: MANAGER_CHANGE,
  remove_member: MANAGER_CHANGE,
  list_company_members: MANAGER_READ,
};

/** The scopes `tool` needs: its row, or every scope for a tool nobody has decided yet. */
export function scopesFor(tool: string): Scopes {
  return Object.hasOwn(TOOL_SCOPES, tool) ? TOOL_SCOPES[tool]! : TOOL_SCOPE_SET;
}

/** Whether a call of `tool` counts against the change limit: every tool that needs `inventory:write`. */
export function changesSomething(tool: string): boolean {
  return scopesFor(tool).includes(WRITE_SCOPE);
}

/** Whether `tool` is for managers only. The tools check the role themselves; the tests compare the two. */
export function forManagers(tool: string): boolean {
  return scopesFor(tool).includes(MANAGE_SCOPE);
}
