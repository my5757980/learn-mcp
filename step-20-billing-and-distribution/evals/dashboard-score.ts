// Scoring the dashboard eval set (evals/dashboard-intents.json; specs/step-19-generative-ui-dashboard/
// plan.md, decision 7). A call is scored as the tool-choice set scores it (tool-choice-score.ts), with
// two checks for show_sales_dashboard on top:
// - the parts the prompt needs are all there: more are free, in any order, because the model designs
//   the screen;
// - the period means the same months, whether the model named a preset (last_quarter) or gave the
//   months themselves (2026-07 to 2026-09), since both are right.
// One pure module, so the automated run (`npm run evals -- --set dashboard`), the manual pass and the
// tests count the same way. It imports only pure modules, so the Node script can use it too.
import { DEFAULT_PRESET, PERIOD_PRESETS, type PeriodPreset, currentMonth, presetRange } from "../src/dashboard/periods.ts";
import { type CallScore, type EvalPrompt, type ToolCall, scoreCalls } from "./tool-choice-score.ts";

/** One prompt of evals/dashboard-intents.json. */
export interface DashboardPrompt extends EvalPrompt {
  /** For show_sales_dashboard: the parts the screen must have, in any order. Others are free. */
  parts?: string[];
}

/** The arguments that say the period, scored together by the months they mean. */
const PERIOD_KEYS = ["period", "from_month", "to_month"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPreset(value: unknown): value is PeriodPreset {
  return (PERIOD_PRESETS as readonly unknown[]).includes(value);
}

/**
 * The months a call's period comes to on `now`'s date, as "2026-07 to 2026-09" or "all_time", or null
 * when the tool would refuse it (a preset and months together, or only one end of a range). No period
 * at all is the tool's default, the last 12 full months.
 */
export function periodOf(args: Record<string, unknown>, now: Date): string | null {
  const hasMonths = args["from_month"] !== undefined || args["to_month"] !== undefined;
  const preset = args["period"] ?? (hasMonths ? undefined : DEFAULT_PRESET);
  if (preset !== undefined) {
    if (hasMonths || !isPreset(preset)) return null;
    const range = presetRange(preset, currentMonth(now));
    return range === null ? "all_time" : `${range.from_month} to ${range.to_month}`;
  }
  const from = args["from_month"];
  const to = args["to_month"];
  return typeof from === "string" && typeof to === "string" ? `${from} to ${to}` : null;
}

/** Whether every part the prompt needs is in the call's parts. */
export function hasParts(needed: readonly string[], parts: unknown): boolean {
  return Array.isArray(parts) && needed.every((part) => parts.includes(part));
}

/** Scores the calls a model made for one dashboard-set prompt, on `now`'s date. */
export function scoreDashboardCalls(
  expected: Pick<DashboardPrompt, "tool" | "arguments" | "parts">,
  calls: readonly ToolCall[],
  now: Date = new Date(),
): CallScore {
  const periodStated = PERIOD_KEYS.some((key) => key in expected.arguments);
  const stated = Object.fromEntries(Object.entries(expected.arguments).filter(([key]) => !PERIOD_KEYS.includes(key)));
  const score = scoreCalls({ tool: expected.tool, arguments: stated }, calls);
  const extra = [...(periodStated ? ["period"] : []), ...(expected.parts === undefined ? [] : ["parts"])];
  if (!score.toolMatches) return { ...score, wrong: [...score.wrong, ...extra] };
  // scoreCalls scored the first call of the expected tool, so these checks read the same call.
  const call = calls.find((candidate) => candidate.name === expected.tool);
  const input = call !== undefined && isRecord(call.input) ? call.input : {};
  const wrong = [...score.wrong];
  if (periodStated) {
    const want = periodOf(expected.arguments, now);
    if (want === null || periodOf(input, now) !== want) wrong.push("period");
  }
  if (expected.parts !== undefined && !hasParts(expected.parts, input["parts"])) wrong.push("parts");
  return { ...score, wrong, argumentsMatch: wrong.length === 0, pass: wrong.length === 0 };
}
