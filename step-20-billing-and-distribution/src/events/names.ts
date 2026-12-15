// The Events extension's fixed names, numbers and limits (specs/step-15-events/contracts/
// events-extension.md; research R1, R9, R12, R13; plan.md "Changed while building"). Tests use these.

/** The extension's ID, as server/discover lists it. */
export const EVENTS_EXTENSION = "io.modelcontextprotocol/events";

/** A new order was saved. */
export const ORDER_CREATED = "order.created";

/** This month's sales reached the playbook's monthly revenue target. */
export const THRESHOLD_REACHED = "sales.threshold_reached";

/** The two event types, in the order events/list gives them. */
export const EVENT_NAMES = [ORDER_CREATED, THRESHOLD_REACHED] as const;

export type EventName = (typeof EVENT_NAMES)[number];

/** Whether a value is one of the two event names. */
export function isEventName(value: unknown): value is EventName {
  return typeof value === "string" && (EVENT_NAMES as readonly string[]).includes(value);
}

/** The JSON-RPC error codes the extension's text names (its "Error Handling" table). */
export const EVENT_ERRORS = {
  invalidParams: -32602,
  headerMismatch: -32020,
  notFound: -32023,
  forbidden: -32024,
  resourceExhausted: -32025,
  unsupported: -32026,
  callbackEndpointError: -32027,
} as const;

/** How long a client should wait between polls when nothing more waits (research R13). */
export const NEXT_POLL_MS = 10_000;

/** Events a poll returns when the client gives no maxEvents, and the most it may ask for. */
export const DEFAULT_MAX_EVENTS = 50;
export const MAX_EVENTS = 100;

/** How long events are kept, and how far back a cursor or the fallback reaches (FR-023). */
export const RETENTION_DAYS = 30;
export const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;

/** The longest cursor accepted. Real ones are under 100 characters. */
export const MAX_CURSOR_LENGTH = 200;

/** Webhook subscriptions one person may hold: two events, two URLs (research R12). */
export const MAX_SUBSCRIPTIONS = 4;

/** A subscription's lifetime: the default, the floor a short suggestion is raised to, and the cap. */
export const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
export const MIN_TTL_MS = 60 * 1000;
export const MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** After a refresh brings a new secret, how long deliveries also carry the old one's signature. */
export const SECRET_GRACE_MS = 10 * 60 * 1000;
