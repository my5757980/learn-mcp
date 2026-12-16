// Step 16: permission per tool (specs/step-16-security-hardening/spec.md US2; plan.md, decision 1).
//
// A token carries scopes: what the person allowed this app to do when they connected. The /mcp guard
// already refuses a token without `sales`. The scope gate (src/security/scope-gate.ts) then asks each
// tools/call for the scopes in this table. A scope is the app's permission; the person's role, read from
// D1 on every request, is still checked by each tool. Both must allow a call (two guards, book lesson
// 18.4): an app granted `company:admin` still can't remove anyone for a person who is only a member.

/** Read the company's sales data: every request to /mcp needs it (since step 04). */
export const SALES_SCOPE = "sales";
/** Change anything: orders, drafts, reports, settings, members. */
export const WRITE_SCOPE = "sales:write";
/** Manage the company: its members, settings, playbook, policies, imports and report approvals. */
export const ADMIN_SCOPE = "company:admin";

/** Every scope a tool can need, in the order the 401 challenge and the consent page name them. */
export const TOOL_SCOPE_SET = [SALES_SCOPE, WRITE_SCOPE, ADMIN_SCOPE] as const;

type Scopes = readonly [string, ...string[]];

const READ: Scopes = [SALES_SCOPE];
const WRITE: Scopes = [SALES_SCOPE, WRITE_SCOPE];
const ADMIN_READ: Scopes = [SALES_SCOPE, ADMIN_SCOPE];
const ADMIN_WRITE: Scopes = [SALES_SCOPE, WRITE_SCOPE, ADMIN_SCOPE];

/**
 * The scopes each tool needs. A tool missing from this table needs every scope, so a new tool is
 * never open to an app with less until someone decides its row here.
 * test/security/scopes.test.ts checks the table against tools/list: a tool that isn't read-only must
 * need `sales:write`.
 */
export const TOOL_SCOPES: Readonly<Record<string, Scopes>> = {
  // Reading: any connected app.
  answer_business_question: READ,
  compare_designs: READ,
  describe_schema: READ,
  find_products: READ,
  get_company_settings: READ,
  get_import_status: READ,
  get_my_plan: READ,
  get_report_status: READ,
  get_sales_summary: READ,
  list_my_companies: READ,
  list_orders: READ,
  list_recent_events: READ,
  open_order_form: READ,
  search_sales_policy: READ,
  show_sales_dashboard: READ,
  view_draft: READ,
  // Reading what only admins see.
  list_company_members: ADMIN_READ,
  // Changing the person's own work.
  add_to_draft: WRITE,
  clear_draft: WRITE,
  create_order: WRITE,
  submit_draft: WRITE,
  start_sales_report: WRITE,
  generate_sales_report: WRITE,
  // Managing the company.
  add_policy_document: ADMIN_WRITE,
  approve_report: ADMIN_WRITE,
  bulk_import_orders: ADMIN_WRITE,
  invite_member: ADMIN_WRITE,
  remove_member: ADMIN_WRITE,
  update_company_playbook: ADMIN_WRITE,
  update_company_settings: ADMIN_WRITE,
  // Step 20: paying for the company.
  upgrade_plan: ADMIN_WRITE,
};

/** The scopes `tool` needs: its row, or every scope for a tool nobody has decided yet. */
export function scopesFor(tool: string): Scopes {
  return Object.hasOwn(TOOL_SCOPES, tool) ? TOOL_SCOPES[tool] : TOOL_SCOPE_SET;
}
