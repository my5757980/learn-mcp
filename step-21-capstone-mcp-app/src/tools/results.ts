// Answers shared by the tools. A problem is returned as a normal result with isError: true, never thrown, so the
// model reads the message and can fix its call or try again.

import { Refusal } from "../refusal";
import { ConfirmationSpentError } from "../security/confirm";
import { DatabaseUnavailableError, OutcomeUnknownError } from "../tenancy/db";
import type { TenantContext } from "../tenant";

/** Who a log line is about: the company first, then the request. */
export type LogScope = Pick<TenantContext, "orgId" | "requestId">;

/** The sentence that ends the description of every tool that shows amounts. */
export const IN_COMPANY_CURRENCY = "Amounts are in the company's currency, named in `currency`; nothing is ever converted.";

/**
 * A tool result that reports a problem the model can act on. A screen that opens with it shows the first text to the
 * person. `forTheModel` is a block of its own after it: what to call next, which nobody needs to read on a screen.
 */
export function errorResult(text: string, forTheModel?: string) {
  const texts = forTheModel === undefined ? [text] : [text, forTheModel];
  return { isError: true, content: texts.map((block) => ({ type: "text" as const, text: block })) };
}

/** A tool's answer: the text for every client, and the same facts as structured content. */
export function answer<T extends Record<string, unknown>>(text: string, structuredContent: T) {
  return { content: [{ type: "text" as const, text }], structuredContent };
}

/**
 * The refusal of something only managers do. It names the role this request was made with, which the /mcp guard
 * read from D1, so a change of role shows here on the next call.
 */
export function needsManager(action: string, role: string) {
  return errorResult(`Only a manager can ${action}. Your role in this company is ${role}. Nothing was changed.`);
}

/** Where to look after a change whose answer was lost, per tool. */
const WHERE_TO_LOOK: Readonly<Record<string, string>> = {
  add_product: "get_product shows whether the product is there.",
  update_product: "get_product shows the product as it is now.",
  add_supplier: "list_suppliers shows whether the supplier is there.",
  update_supplier: "get_supplier shows the supplier as it is now.",
  set_supplier_prices: "get_supplier shows the prices as they are now.",
  record_stock_movements: "list_stock_movements shows whether it was recorded.",
  record_stock_count: "list_stock_movements shows whether it was recorded. Counting again does no harm.",
  create_purchase_order: "list_purchase_orders shows whether the order is there.",
  approve_purchase_order: "show_purchase_order shows where the order stands.",
  cancel_purchase_order: "show_purchase_order shows where the order stands.",
  mark_order_sent: "show_purchase_order shows where the order stands.",
  receive_delivery: "Send the same delivery number again: a delivery is recorded once, however often it is sent.",
  update_company_settings: "get_company shows the settings as they are now.",
  update_company_playbook: "get_company shows the playbook as it is now.",
  import_from_csv: "get_import_status shows whether the import is there.",
};

/**
 * The answer for a call that failed: the refusal's own words, what to do when the database can't be reached or may
 * have saved the change, or, for anything unexpected, a reference to the log.
 */
export function failedCallResult(tool: string, scope: LogScope, error: unknown) {
  if (error instanceof Refusal || error instanceof DatabaseUnavailableError || error instanceof ConfirmationSpentError) {
    return errorResult(error.message);
  }
  if (error instanceof OutcomeUnknownError) return errorResult(`${error.message} ${WHERE_TO_LOOK[tool] ?? ""}`.trimEnd());
  return unexpectedErrorResult(tool, scope, error);
}

/**
 * The answer for an error no tool expected, such as a bug in a query. Only the error's class and code are logged,
 * with the company first and then the request, because its message could hold stored values. The model gets a
 * reference that matches the log line.
 */
export function unexpectedErrorResult(tool: string, scope: LogScope, error: unknown) {
  const ref = crypto.randomUUID();
  const code = (error as { code?: unknown } | null)?.code;
  console.error(
    JSON.stringify({
      org: scope.orgId,
      request: scope.requestId,
      event: "tool_error",
      tool,
      ref,
      kind: error instanceof Error ? error.name : typeof error,
      code: typeof code === "string" ? code : null,
    }),
  );
  return errorResult(`${tool} failed because of a problem on the server. (ref ${ref})`);
}
