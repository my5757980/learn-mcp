// The Events extension's errors (specs/step-15-events/contracts/events-extension.md "Errors"). A
// message never echoes a value the client sent, a secret, an endpoint's answer or another company's
// data: InvalidParams names the field, never its value.
import { ProtocolError } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { EVENT_ERRORS, MAX_SUBSCRIPTIONS } from "./names";

/** A field name safe to give back: letters, digits, `_`, `-` and `.`, at most 64 characters. */
const FIELD_FORM = /^[A-Za-z0-9_.-]{1,64}$/;

/** The field an invalid request names: the first problem's path, or the first unknown key. */
export function fieldOf(error: z.ZodError): string {
  const [issue] = error.issues;
  if (issue === undefined) return "params";
  const path = [...issue.path.map(String), ...(issue.code === "unrecognized_keys" ? issue.keys.slice(0, 1) : [])];
  const field = path.join(".");
  return FIELD_FORM.test(field) ? field : "params";
}

/** -32602 for a field that isn't valid, naming it. */
export function invalidParams(field: string, reason = "is not valid"): ProtocolError {
  return new ProtocolError(EVENT_ERRORS.invalidParams, `Invalid params: ${field} ${reason}.`, { field });
}

/** -32023 for an event name that isn't one of the two. */
export function eventNotFound(): ProtocolError {
  return new ProtocolError(EVENT_ERRORS.notFound, "No event type has that name. events/list gives the two names.", { kind: "event" });
}

/** -32023 for an unsubscribe of a subscription the caller doesn't hold. */
export function subscriptionNotFound(): ProtocolError {
  return new ProtocolError(EVENT_ERRORS.notFound, "No subscription of yours matches that event, URL and arguments.", {
    kind: "subscription",
  });
}

/** -32025 for a fifth subscription. */
export function tooManySubscriptions(): ProtocolError {
  return new ProtocolError(
    EVENT_ERRORS.resourceExhausted,
    `You already hold ${MAX_SUBSCRIPTIONS} webhook subscriptions, the most one person may. Unsubscribe one first.`,
    { limit: "subscriptions", max: MAX_SUBSCRIPTIONS },
  );
}

/** -32026 for events/stream: push isn't offered (research R3). */
export function pushUnsupported(): ProtocolError {
  return new ProtocolError(
    EVENT_ERRORS.unsupported,
    "Push delivery isn't offered by this server. Use events/poll, or events/subscribe with a webhook.",
    { feature: "deliveryMode", value: "push" },
  );
}

/** Why a webhook's verification failed, as CallbackEndpointError's data names it. */
export type CallbackFailure = "challenge_failed" | "timeout" | "connection_refused" | "tls_error" | "http_4xx" | "http_5xx";

/** -32027 for a webhook that failed the verification handshake. */
export function callbackEndpointError(reason: CallbackFailure): ProtocolError {
  return new ProtocolError(
    EVENT_ERRORS.callbackEndpointError,
    "The webhook endpoint didn't pass verification: it must answer the challenge request with a 2xx JSON body that echoes the challenge.",
    { reason },
  );
}
