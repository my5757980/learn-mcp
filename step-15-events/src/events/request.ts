// What every events/* method does with its request first (specs/step-15-events/contracts/
// events-extension.md): the strict params, then the event name, and one JSON log line per request.
// The SDK is given AnyParams, so each method checks its own params here and a bad field gets the
// extension's error with the field's name, never its value.
import { z } from "zod";
import type { TenantContext } from "../tenant";
import { eventNotFound, fieldOf, invalidParams } from "./errors";
import { type EventName, isEventName } from "./names";

/** Any params: each method checks its own with its strict schema. */
export const AnyParams = z.record(z.string(), z.unknown());

/** A JSON line per request: the company and the request first, never a URL, a secret or event content. */
export function eventsLog(ctx: TenantContext, method: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, method, ...fields }));
}

/**
 * A method's params checked against its strict schema: -32602 naming the first bad field, then -32023
 * when the name isn't one of the two event types.
 */
export function checkedParams<S extends z.ZodType<{ name: string }>>(
  ctx: TenantContext,
  method: string,
  schema: S,
  params: unknown,
): z.infer<S> & { name: EventName } {
  const parsed = schema.safeParse(params);
  if (!parsed.success) {
    const field = fieldOf(parsed.error);
    eventsLog(ctx, method, { outcome: "invalid_params", field });
    throw invalidParams(field);
  }
  if (!isEventName(parsed.data.name)) {
    eventsLog(ctx, method, { outcome: "not_found" });
    throw eventNotFound();
  }
  return parsed.data as z.infer<S> & { name: EventName };
}
