// Step 14: the MCP Tasks extension, 2026-07-28 (specs/step-14-tasks/contracts/tasks-extension.md;
// research R1, R3, R5 to R7, R9, R10). The server declares it, as the SDK's own SkillsExtension
// declares the skills extension, so server/discover lists both. tasks/get reads a task (User Story 2),
// tasks/update answers its question (User Stories 3 and 4) and tasks/cancel stops it (User Story 5).
//
// Each method checks its own request: the extension asks a client to declare Tasks on every request,
// and the SDK has no rule of its own for tasks/*. The company comes from the verified token, never from
// the handle, and a handle's company prefix is compared before any query. None of the methods counts
// against the change limit.

import { type McpServer, MissingRequiredClientCapabilityError, ProtocolError, ProtocolErrorCode } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { inSpan } from "../observability/spans";
import { ANSWER_EVENT_TYPE } from "../reports/names";
import {
  CANCELLED_BY_ADMIN,
  CANCELLED_BY_STARTER,
  type RunRecord,
  type StatusRecord,
  cancelRun,
  readStatus,
  recordAnswer,
  undoAnswer,
} from "../reports/store";
import { type RouterEnv, withTenant } from "../tenancy/router";
import { type Currency, type SettingsEnv, readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import type { ReportInstances } from "../tools/get-report-status";
import { failedCallResult } from "../tools/results";
import { readAnswer } from "./answer";
import { declaresTasks } from "./declared";
import { runIdFor, taskHandle } from "./handle";
import { ANSWER_NOT_SENT, BAD_ANSWER, CANNOT_CANCEL, NOT_THE_STARTER, TASKS_EXTENSION, TASKS_REQUIRED, TASK_NOT_FOUND } from "./names";
import { type InstanceState, type Task, taskView } from "./view";

/**
 * The params of the three methods. The handle is checked by the handler, not here, so a handle that
 * isn't even a string gets the same "Task not found." as an unknown one. The SDK lifts tasks/update's
 * `inputResponses` out of the params, into the request's context.
 */
const TaskParams = z.object({ taskId: z.unknown() });

/** A task, as the methods answer with it (data-model.md "A task"). The SDK adds `resultType: "complete"`. */
const TaskSchema = z.object({
  taskId: z.string(),
  status: z.enum(["working", "input_required", "completed", "failed", "cancelled"]),
  statusMessage: z.string(),
  createdAt: z.string(),
  lastUpdatedAt: z.string(),
  ttlMs: z.null(),
  pollIntervalMs: z.number(),
  inputRequests: z.record(z.string(), z.unknown()).optional(),
  result: z.record(z.string(), z.unknown()).optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional(),
});

/** The empty acknowledgement. The SDK adds `resultType: "complete"`. */
const Acknowledged = z.object({});

/** Sends the answer's event to a run's instance: the binding's sendEvent, or a test's stand-in. */
export type SendAnswer = (instanceId: string, event: { type: string; payload: Record<string, never> }) => Promise<unknown>;

/** Ends a run's instance: the binding's terminate, or a test's stand-in. */
export type TerminateRun = (instanceId: string) => Promise<unknown>;

/** What tasks/update reads from its request besides the handle, as the SDK gives it to the handler. */
export type UpdateRequest = { envelope?: unknown; inputResponses?: Record<string, unknown>; droppedInputResponseKeys?: string[] };

/** Declares the Tasks extension, and serves its methods, on a server that hasn't connected yet. */
export function registerTasksExtension(server: McpServer, ctx: TenantContext): void {
  server.server.registerCapabilities({ extensions: { [TASKS_EXTENSION]: {} } });
  server.server.setRequestHandler("tasks/get", { params: TaskParams, result: TaskSchema }, (params, request) =>
    getTask(ctx, env, params.taskId, request.mcpReq.envelope, env.SALES_REPORT),
  );
  server.server.setRequestHandler("tasks/update", { params: TaskParams, result: Acknowledged }, (params, request) =>
    updateTask(ctx, env, params.taskId, request.mcpReq, async (id, event) => (await env.SALES_REPORT.get(id)).sendEvent(event)),
  );
  server.server.setRequestHandler("tasks/cancel", { params: TaskParams, result: Acknowledged }, (params, request) =>
    cancelTask(ctx, env, params.taskId, request.mcpReq.envelope, async (id) => (await env.SALES_REPORT.get(id)).terminate()),
  );
}

/** -32021 for a request that didn't declare Tasks, naming what it must declare. */
function tasksRequired(): ProtocolError {
  return new MissingRequiredClientCapabilityError({ requiredCapabilities: { extensions: { [TASKS_EXTENSION]: {} } } }, TASKS_REQUIRED);
}

/** The one answer for another company's, a malformed and an unknown handle (research R5). */
function taskNotFound(): ProtocolError {
  return new ProtocolError(ProtocolErrorCode.InvalidParams, TASK_NOT_FOUND);
}

/**
 * -32603 for a request whose database work failed: step 06's words when the company's database can't
 * be reached, or a reference that matches the log line (src/tools/results.ts).
 */
function serverError(ctx: TenantContext, method: string, error: unknown): ProtocolError {
  const [first] = failedCallResult(method, ctx, error).content;
  return new ProtocolError(ProtocolErrorCode.InternalError, first?.text ?? `${method} failed because of a problem on the server.`);
}

/** One JSON line per request: the company and the request first, never an email or a report figure. */
function logger(ctx: TenantContext, method: string, declared: boolean): (outcome: string) => void {
  return (outcome) => console.log(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, method, tasks_declared: declared, outcome }));
}

/**
 * What every method checks before any query: Tasks declared, then a handle of a run of the caller's
 * company. Gives the run's ID, or throws the method's error.
 */
function runOf(ctx: TenantContext, taskId: unknown, declared: boolean, log: (outcome: string) => void): string {
  if (!declared) {
    log("needs_tasks");
    throw tasksRequired();
  }
  const runId = runIdFor(taskId, ctx.orgId);
  if (runId === null) {
    log("not_found");
    throw taskNotFound();
  }
  return runId;
}

/** The run, read under the company for tasks/update and tasks/cancel: -32602 when it isn't there, -32603 when the database fails. */
async function readRun(ctx: TenantContext, routerEnv: RouterEnv, method: string, runId: string, log: (outcome: string) => void): Promise<RunRecord> {
  let found: StatusRecord | null;
  try {
    found = await withTenant(ctx, routerEnv, "read", (db) => readStatus(db, runId));
  } catch (error) {
    log("error");
    throw serverError(ctx, method, error);
  }
  if (found === null) {
    log("not_found");
    throw taskNotFound();
  }
  return found.run;
}

/** How a run's instance is doing, or "gone" when the engine doesn't know it (any error counts as gone). */
async function instanceState(instances: ReportInstances, id: string): Promise<InstanceState> {
  try {
    // Step 17: a workflow.status span (src/observability/spans.ts); the instance ID is the company and run.
    return await inSpan("workflow.status", { workflow: "sales-report", "workflow.instance": id }, async () => (await (await instances.get(id)).status()).status);
  } catch {
    return "gone";
  }
}

/**
 * tasks/get (any member or admin of the task's company): the run, its report and the company's
 * currency, read under the company, and the run's instance only while the run is in progress.
 * `instances` is a parameter so a test can stand in for the Workflow binding.
 */
export async function getTask(
  ctx: TenantContext,
  settingsEnv: SettingsEnv,
  taskId: unknown,
  envelope: unknown,
  instances: ReportInstances,
): Promise<Task> {
  const declared = declaresTasks(envelope);
  const log = logger(ctx, "tasks/get", declared);
  const runId = runOf(ctx, taskId, declared, log);

  let found: Awaited<ReturnType<typeof readStatus>>;
  let currency: Currency;
  try {
    const [settings, record] = await Promise.all([
      readSettings(ctx, settingsEnv),
      withTenant(ctx, settingsEnv, "read", (db) => readStatus(db, runId)),
    ]);
    found = record;
    currency = settings.currency;
  } catch (error) {
    log("error");
    throw serverError(ctx, "tasks/get", error);
  }
  if (found === null) {
    log("not_found");
    throw taskNotFound();
  }

  const { run, report } = found;
  const inProgress = run.state === "building" || run.state === "awaiting_confirmation";
  const instance = inProgress ? await instanceState(instances, taskHandle(ctx.orgId, runId)) : null;
  const task = taskView({ orgId: ctx.orgId, run, report, currency, instance });
  log(task.status);
  return task;
}

/**
 * tasks/update (contracts/tasks-extension.md; research R6, R9, R10): the answer to the task's
 * question, only from the person who started it (User Story 4); anyone else is refused before the run
 * is touched. A request with nothing to take is acknowledged and changes nothing: no
 * confirm-period answer, a run no longer waiting, or an answer already recorded. An answer of the
 * wrong shape is refused, so the person can answer again. Otherwise the answer is recorded in the run,
 * then its event wakes the job; a send that fails undoes the record. `send` is a parameter so a test
 * can make it fail.
 */
export async function updateTask(
  ctx: TenantContext,
  routerEnv: RouterEnv,
  taskId: unknown,
  request: UpdateRequest,
  send: SendAnswer,
): Promise<Record<string, never>> {
  const declared = declaresTasks(request.envelope);
  const log = logger(ctx, "tasks/update", declared);
  const runId = runOf(ctx, taskId, declared, log);
  const run = await readRun(ctx, routerEnv, "tasks/update", runId, log);

  // 1. Only the starter answers. The guard has already checked that they are still a member.
  if (run.created_by !== ctx.userId) {
    log("not_the_starter");
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, NOT_THE_STARTER);
  }
  // 2. Nothing outstanding to take.
  const read = readAnswer(request.inputResponses, request.droppedInputResponseKeys);
  if (read.kind === "none" || run.state !== "awaiting_confirmation" || run.answer !== null) {
    log("acknowledged");
    return {};
  }
  // 3. Only accept with confirm true or false, decline or cancel.
  if (read.kind === "invalid") {
    log("bad_answer");
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, BAD_ANSWER);
  }

  // 4. Recorded first (one conditional update, so a second answer matches nothing), then the event.
  const answer = read.answer;
  let recorded: boolean;
  try {
    recorded = await withTenant(ctx, routerEnv, "write", (db) => recordAnswer(db, runId, answer));
  } catch (error) {
    log("error");
    throw serverError(ctx, "tasks/update", error);
  }
  if (!recorded) {
    log("acknowledged");
    return {};
  }
  try {
    // The handle is the instance's ID.
    await send(taskHandle(ctx.orgId, runId), { type: ANSWER_EVENT_TYPE, payload: {} });
  } catch (error) {
    // Only the error's kind is logged: its message could say anything.
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, run: runId, event: "report.answer_not_sent", kind }));
    await withTenant(ctx, routerEnv, "write", (db) => undoAnswer(db, runId, answer)).catch(() => {
      // Left recorded, the answer is still taken when the wait ends (research R10, step 4).
    });
    log("answer_not_sent");
    throw new ProtocolError(ProtocolErrorCode.InternalError, ANSWER_NOT_SENT);
  }
  log("recorded");
  return {};
}

/**
 * tasks/cancel (contracts/tasks-extension.md; research R6, R11): the person who started the task, or an
 * admin of its company, stops it; any other member is refused. A run in progress is cancelled in the
 * records first, with who and why, then its instance is terminated; a terminate that fails (an
 * instance already ended, or none) is logged, not answered, since every step checks the run's state
 * before it writes. A run in any other state is acknowledged and not touched. `terminate` is a
 * parameter so a test can stand in for the Workflow binding.
 */
export async function cancelTask(
  ctx: TenantContext,
  routerEnv: RouterEnv,
  taskId: unknown,
  envelope: unknown,
  terminate: TerminateRun,
): Promise<Record<string, never>> {
  const declared = declaresTasks(envelope);
  const log = logger(ctx, "tasks/cancel", declared);
  const runId = runOf(ctx, taskId, declared, log);
  const run = await readRun(ctx, routerEnv, "tasks/cancel", runId, log);

  // 1. The starter, or an admin of the company (the role the guard read for this request).
  const reason = run.created_by === ctx.userId ? CANCELLED_BY_STARTER : ctx.role === "admin" ? CANCELLED_BY_ADMIN : null;
  if (reason === null) {
    log("not_allowed");
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, CANNOT_CANCEL);
  }
  // 2. Only a run in progress can be cancelled: anything else is acknowledged as it is.
  if (run.state !== "building" && run.state !== "awaiting_confirmation") {
    log("acknowledged");
    return {};
  }
  let cancelled: boolean;
  try {
    cancelled = await withTenant(ctx, routerEnv, "write", (db) => cancelRun(db, runId, ctx.userId, reason));
  } catch (error) {
    log("error");
    throw serverError(ctx, "tasks/cancel", error);
  }
  if (!cancelled) {
    // It was saved, failed or cancelled meanwhile: its job is left as it is.
    log("acknowledged");
    return {};
  }
  try {
    // The handle is the instance's ID.
    await terminate(taskHandle(ctx.orgId, runId));
  } catch (error) {
    // Only the error's kind is logged: its message could say anything.
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, run: runId, event: "report.terminate_failed", kind }));
  }
  log("cancelled");
  return {};
}
