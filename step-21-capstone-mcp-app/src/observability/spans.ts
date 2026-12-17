// Step 17: custom spans (specs/step-17-testing-and-observability/spec.md US4, FR-007; plan.md,
// decision 3).
//
// Once observability.traces is on in cloudflare.config.ts, Cloudflare traces every request by itself: the
// fetch, D1, KV, Durable Object and queue calls. These named spans add the work a person reading one
// tool call's trace looks for: the Neon transaction, each queue send and each Workflow call. A span
// carries IDs, names and counts only, never a value from a request or a result, an email, a name or a
// secret, so a trace can be shared as safely as the audit log.
//
// Only Workers code imports this file. `tracing` comes from cloudflare:workers, which the Node scripts
// in scripts/ can't load, so src/sales/db.ts (which they import) doesn't use it: the transaction span
// is in src/tenancy/router.ts, which every tool's database work goes through.
import { tracing } from "cloudflare:workers";

/** The custom spans this server writes. OBSERVABILITY.md says what each one covers. */
export type SpanName = "neon.transaction" | "neon.lookup" | "queue.send" | "workflow.create" | "workflow.status";

/** What a span may say: IDs, names and counts. */
export type SpanAttributes = Record<string, string | number | boolean>;

/**
 * Runs `work` inside the span `name`, with `attributes`. A thrown error marks the span as failed with
 * the error's class name (never its message, which may hold data) and is thrown on unchanged, so the
 * caller handles it exactly as before.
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
