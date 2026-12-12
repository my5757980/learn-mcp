// Step 15: publishing events, the fast path (specs/step-15-events/contracts/event-delivery.md
// "Publishing" and "The message"; research R7, R8). Right after the change's transaction commits, the
// request sends one message per new event to the events queue. The message carries the tenant
// envelope and the event's ID only: no content and no tier, which the consumer reads again. A failed
// send is logged and the request still answers normally, because the event is already saved: the
// hourly relay sends a message for any event that has none.
import { z } from "zod";
import { inSpan } from "../observability/spans";
import { ID_PATTERN, type TenantEnvelope } from "../tenant";

/** The most continuations one event's delivery may take (research R12). */
export const MAX_CONTINUATIONS = 20;

/** A message on the events queue. Strict: anything else is logged and acknowledged. */
export const EventMessage = z.strictObject({
  v: z.literal(1),
  envelope: z.strictObject({
    orgId: z.string().regex(ID_PATTERN),
    userId: z.string().regex(ID_PATTERN),
    requestId: z.string().min(1).max(64),
  }),
  event_id: z.uuid(),
  continued: z.int().min(0).max(MAX_CONTINUATIONS),
});
export type EventMessage = z.infer<typeof EventMessage>;

/** The part of the queue binding that publishing uses, so a test can stand in for it. */
export type EventsProducer = Pick<Queue<EventMessage>, "sendBatch">;

/** The first message for each of the events, with the envelope of the change that raised them. */
export function messagesFor(envelope: TenantEnvelope, eventIds: readonly string[]): EventMessage[] {
  return eventIds.map((event_id) => ({
    v: 1,
    envelope: { orgId: envelope.orgId, userId: envelope.userId, requestId: envelope.requestId },
    event_id,
    continued: 0,
  }));
}

/**
 * Sends one message per new event, after commit. Never throws: a failed send is logged as
 * event.publish_failed, with the company and the request, and the relay sends the message later.
 */
export async function publishEvents(producer: EventsProducer, envelope: TenantEnvelope, eventIds: readonly string[]): Promise<void> {
  if (eventIds.length === 0) return;
  try {
    // Step 17: a queue.send span (src/observability/spans.ts), with the queue and how many messages.
    await inSpan("queue.send", { queue: "events", messages: eventIds.length, "request.id": envelope.requestId }, () =>
      producer.sendBatch(messagesFor(envelope, eventIds).map((body) => ({ body }))),
    );
    for (const id of eventIds) {
      console.log(JSON.stringify({ org: envelope.orgId, request: envelope.requestId, event: "event.published", event_id: id }));
    }
  } catch {
    console.error(
      JSON.stringify({ org: envelope.orgId, request: envelope.requestId, event: "event.publish_failed", events: eventIds.length }),
    );
  }
}
