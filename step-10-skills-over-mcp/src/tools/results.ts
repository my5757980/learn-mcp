// Results shared by the tools. An error is returned as a normal result with isError: true, never
// thrown, so the model reads the message and can fix or retry its call.

import { DatabaseUnavailableError } from "../sales/db";
import { TenantSetupError } from "../tenancy/router";
import type { Currency } from "../tenancy/settings";
import type { TenantContext } from "../tenant";

/** Who a log line is about: the company first, then the request (FR-008). */
export type LogScope = Pick<TenantContext, "orgId" | "requestId">;

/**
 * The sentence that ends the description of every tool that shows amounts (FR-026): the label is the
 * company's setting, and the numbers are never converted.
 */
export const IN_COMPANY_CURRENCY = "Amounts are in the company's currency, named in `currency`, and are never converted.";

/** What a tool's work function returns (step 08): text for every client, and structured content when it answered. */
export type ToolResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

/** A tool result that reports a problem the model can act on. */
export function errorResult(text: string) {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

/**
 * A stored value (a name, a city, a product) as it appears inside a tool's text summary.
 * JSON quoting escapes quotes and line breaks, so a value can never break out of its quotes and
 * pose as the server's own words (book lesson 17.7 on untrusted output).
 */
export function asData(value: string): string {
  return JSON.stringify(value);
}

/**
 * The refusal of an admin-only action. It names the role needed and the caller's role on this
 * request, which the /mcp guard read from D1, so a demotion shows here on the next call.
 */
export function needsAdmin(action: string, role: string): string {
  return `Only company admins can ${action}. Your role in this company is ${role}.`;
}

/**
 * The result for a database call that failed: step 06's retryable message when the company's
 * database can't be reached (or couldn't be chosen on this request), the setup message when the
 * company's record names a database the router doesn't know, and otherwise the unexpected-error
 * result.
 */
export function failedCallResult(tool: string, scope: LogScope, error: unknown) {
  if (error instanceof DatabaseUnavailableError || error instanceof TenantSetupError) return errorResult(error.message);
  return unexpectedErrorResult(tool, scope, error);
}

/**
 * The result for an embedding that failed (step 08): Workers AI busy, over its free allowance, or a
 * vector that can't be used. It is worth a retry, so the message says so. The log line starts with
 * the company, then the request, and its reference matches the message.
 */
export function embeddingFailedResult(tool: string, scope: LogScope, message: string) {
  const ref = crypto.randomUUID();
  console.error(JSON.stringify({ org: scope.orgId, request: scope.requestId, event: "embedding_error", tool, ref }));
  return errorResult(`${message} (ref ${ref})`);
}
/**
 * The result for an error no tool expected, such as a bug in a query. Only the error's kind and
 * code are logged, with the company first and then the request, because its message could hold
 * stored values. The model gets a reference that matches the log line.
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

/**
 * An amount such as "12450.00" written for people, as "12,450.00", in a tool's text summary, with
 * the company's currency after it when one is given: "12,450.00 PKR". Structured content keeps the
 * plain string, which Postgres worked out in numeric.
 */
export function formatMoney(amount: string, currency?: Currency): string {
  const [whole, paisa] = amount.split(".");
  const written = `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${paisa}`;
  return currency === undefined ? written : `${written} ${currency}`;
}
