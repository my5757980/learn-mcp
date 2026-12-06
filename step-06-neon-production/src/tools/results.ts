// Results shared by the tools. An error is returned as a normal result with isError: true, never
// thrown, so the model reads the message and can fix or retry its call.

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
 * The result for an error no tool expected, such as a bug in a query. Only the error's kind and
 * code are logged, with the company first, because its message could hold stored values. The
 * model gets a reference that matches the log line.
 */
export function unexpectedErrorResult(tool: string, orgId: string, error: unknown) {
  const ref = crypto.randomUUID();
  const code = (error as { code?: unknown } | null)?.code;
  console.error(
    JSON.stringify({
      org: orgId,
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
 * An amount such as "12450.00" written for people, as "12,450.00", in a tool's text summary.
 * Structured content keeps the plain string, which Postgres worked out in numeric.
 */
export function formatMoney(amount: string): string {
  const [whole, paisa] = amount.split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${paisa}`;
}
