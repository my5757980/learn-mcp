// Custom spans. Once observability.traces is on in cloudflare.config.ts, Cloudflare traces every request by
// itself: the fetch, D1 and queue calls. These named spans add the work a person reading one tool call's trace
// looks for: the Neon transaction and the queue send. A span carries IDs, names and counts only, never a value
// from a request or a result, an email, a name or a secret, so a trace can be shared as safely as the audit log.
import { tracing } from "cloudflare:workers";

/** The custom spans this server writes. OBSERVABILITY.md says what each one covers. */
export type SpanName = "neon.transaction" | "queue.send";

/** What a span may say: IDs, names and counts. */
export type SpanAttributes = Record<string, string | number | boolean>;

/**
 * Runs `work` inside the span `name`, with `attributes`. A thrown error marks the span as failed with the
 * error's class name (never its message, which may hold data) and is thrown on unchanged, so the caller handles
 * it exactly as before.
 */
export function inSpan<T>(name: SpanName, attributes: SpanAttributes, work: () => Promise<T>): Promise<T> {
  return tracing.enterSpan(name, async (span) => {
    span.setAttributes(attributes);
    try {
      return await work();
    } catch (error) {
      span.setStatus({ code: "error" });
      span.setAttribute("error.type", error instanceof Error ? error.name : typeof error);
      throw error;
    }
  });
}
