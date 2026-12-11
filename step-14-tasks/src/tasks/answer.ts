// Step 14: a task's one question, the confirmation of a report over 12 months, and its answer
// (specs/step-14-tasks/research.md R9; contracts/tasks-extension.md "tasks/get" and "tasks/update").
// Pure: the form tasks/get asks with, and what a tasks/update request says about it. The SDK lifts
// `inputResponses` out of the params and drops an entry that isn't a bare response object, naming its
// key; the values are the client's, so they are checked here.

import { z } from "zod";
import { type Period, monthCount, periodText } from "../reports/period";
import type { Answer } from "../reports/store";
import { count } from "../tools/get-report-status";
import { CONFIRM_KEY } from "./names";

/** The form's one field: yes builds the report, no cancels the task. */
const REQUESTED_SCHEMA = {
  type: "object",
  properties: {
    confirm: { type: "boolean", title: "Build this report", description: "Yes builds the report. No cancels the task." },
  },
  required: ["confirm"],
};

/** The question, as tasks/get gives it under the confirm-period key. */
export type ConfirmRequest = {
  method: "elicitation/create";
  params: { mode: "form"; message: string; requestedSchema: typeof REQUESTED_SCHEMA };
};

/** The question for a run waiting for its starter's answer: the period, its months and the orders it reads. */
export function confirmRequest(period: Period, orders: number): ConfirmRequest {
  const months = monthCount(period);
  return {
    method: "elicitation/create",
    params: {
      mode: "form",
      message: `Build the sales report for ${periodText(period)}? It covers ${months} months and reads ${count(orders, "order")}.`,
      requestedSchema: REQUESTED_SCHEMA,
    },
  };
}

/**
 * The answers to confirm-period: accept with confirm true or false, decline or cancel (research R9).
 * Anything else the result may carry, such as its own `_meta`, is ignored.
 */
const ConfirmAnswer = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accept"), content: z.object({ confirm: z.boolean() }) }),
  z.object({ action: z.literal("decline") }),
  z.object({ action: z.literal("cancel") }),
]);

/** What a tasks/update request says about the question: nothing, an answer of the wrong shape, or an answer. */
export type ReadAnswer = { kind: "none" } | { kind: "invalid" } | { kind: "answer"; answer: Answer };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Reads the confirm-period answer from a request's input responses and the keys the SDK dropped. Only
 * accept with confirm true confirms; every other answer declines. Other keys are ignored.
 */
export function readAnswer(responses: unknown, dropped: readonly string[] = []): ReadAnswer {
  if (dropped.includes(CONFIRM_KEY)) return { kind: "invalid" };
  const entry = isObject(responses) ? responses[CONFIRM_KEY] : undefined;
  if (entry === undefined) return { kind: "none" };
  const parsed = ConfirmAnswer.safeParse(entry);
  if (!parsed.success) return { kind: "invalid" };
  const confirmed = parsed.data.action === "accept" && parsed.data.content.confirm;
  return { kind: "answer", answer: confirmed ? "confirmed" : "declined" };
}
