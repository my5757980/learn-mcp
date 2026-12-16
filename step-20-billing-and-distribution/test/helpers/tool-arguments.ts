// Valid arguments for every tool on the server, for the tests that add one more field to each call
// and expect the input check to refuse it (test/strict-inputs.test.ts and the cross-tenant suite,
// test/tenancy/cross-tenant.test.ts). Each new tool adds a line here; both tests check that the
// list matches the server's tools.
//
// The order is valid in both fixture companies (test/fixtures/sales.ts): customer 1 and product P-2
// exist in fixture A and fixture B alike, so only the extra field can explain a refusal.

/** Valid arguments for every tool on the server. */
export const VALID_ARGUMENTS: Record<string, Record<string, unknown>> = {
  list_company_members: {},
  describe_schema: {},
  answer_business_question: { question: "top_products" },
  compare_designs: { question: "top_products" },
  list_orders: {},
  get_sales_summary: { group_by: "month" },
  create_order: { customer_id: 1, lines: [{ product_code: "P-2", quantity: 1 }] },
  get_company_settings: {},
  update_company_settings: { fiscal_year_start: 7 },
  list_my_companies: {},
  invite_member: { email: "strict.invite@example.com" },
  remove_member: { email: "nobody.here@example.com" },
  search_sales_policy: { question: "Can I give a new customer a discount?" },
  find_products: { need: "something to drink at tea time" },
  add_policy_document: { document_id: "strict-inputs", title: "Strict inputs", text: "1. A rule." },
  open_order_form: {},
  update_company_playbook: { monthly_order_target: 40 },
  // Step 11: the draft tools. submit_draft has no required argument; with no draft it is refused, so
  // the strict-input test leaves it out of the valid calls, as it does create_order.
  add_to_draft: { customer_id: 1, lines: [{ product_code: "P-2", quantity: 1 }] },
  view_draft: {},
  clear_draft: {},
  submit_draft: {},
  // Step 12: a valid call starts an import that the local queue writes in the background, so only
  // test/bulk-import-orders.test.ts calls it for real, and waits for its imports to finish. The other
  // tests use it only where it is refused before anything is saved or queued.
  bulk_import_orders: { csv: "order_date,customer_id,product_code,quantity\n2026-11-02,1,P-2,1" },
  // No ID asks for the caller's latest import. Someone with no imports gets the contract's "You
  // haven't started any imports" refusal, so the tests that expect an answer first save an import for
  // the person (test/helpers/imports.ts).
  get_import_status: {},
  // Step 13: a valid call starts a report run that the local Workflows engine builds in the
  // background, so only test/start-sales-report.test.ts calls it for real, and waits for its run.
  // The other tests use it only where it is refused before anything is saved or started.
  start_sales_report: { year: 2026 },
  // No run ID asks for the company's latest run. A company with no runs gets the contract's "No report
  // runs yet" refusal, so the tests that expect an answer first save a run (test/helpers/reports.ts).
  get_report_status: {},
  // A run ID that exists nowhere: the tests call approve_report with it only where the call is refused
  // before any run is looked up. test/approve-report.test.ts approves real runs.
  approve_report: { run_id: "00000000-0000-4000-8000-0000000000a9" },
  // Step 14: a valid call starts a report run and answers with a task handle, which the SDK client
  // refuses, so only test/tasks/ calls it for real, through the raw tasks client. The other tests use
  // it only where it is refused before anything is saved or started, through a client that declares
  // Tasks (without them, the gate answers -32021 first). Six past months, so no confirmation is asked.
  generate_sales_report: { start_month: "2026-01", end_month: "2026-06" },
  // Step 15: it only reads the company's events of the last 30 days, so any test may call it.
  list_recent_events: { limit: 5 },
  // Step 19: it only reads, so any test may call it.
  show_sales_dashboard: { parts: ["kpis"] },
  // Step 20: it only reads, so any test may call it.
  get_my_plan: {},
  // Step 20: it answers with a link to the plans page and asks nothing of Stripe, so any test may call it.
  upgrade_plan: { plan: "pro" },
};
