// Scoring the tool-choice eval set (specs/step-17-testing-and-observability/spec.md US3, FR-005): a
// tool matches by name, and its arguments by the expected keys and values. Arguments the prompt
// doesn't state are free. One pure module, so the automated run (`npm run evals`), the manual pass and
// the tests (test/evals/) count the same way. No Worker-only import: the Node script uses it too.

export type Asker = "manager" | "staff";

/** One prompt of evals/tool-choice.json. */
export interface EvalPrompt {
  id: string;
  asker: Asker;
  prompt: string;
  /** The tool a good client calls first. */
  tool: string;
  /** The arguments that call must have, with these values. */
  arguments: Record<string, unknown>;
  /** The screen that tool shows, or null. */
  widget: string | null;
  /** Whether the tool only reads, so the connector run may really call it. */
  readOnly: boolean;
}

/** One tool call the model made. */
export interface ToolCall {
  name: string;
  input: unknown;
}

export interface CallScore {
  /** The call that was scored: the first call of the expected tool, or else the first call. */
  chosen: string | null;
  toolMatches: boolean;
  argumentsMatch: boolean;
  /** The expected arguments that were missing or had another value. */
  wrong: string[];
  pass: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Whether `actual` has `expected`'s value. Strings are compared without surrounding spaces; an object
 * needs every expected key (more keys are free); an array needs the same number of items, each
 * expected item matching a different actual item, in any order (the lines of an order, for example).
 */
export function sameValue(expected: unknown, actual: unknown): boolean {
  if (typeof expected === "string") return typeof actual === "string" && actual.trim() === expected.trim();
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return false;
    const unused = [...actual];
    for (const item of expected) {
      const index = unused.findIndex((candidate) => sameValue(item, candidate));
      if (index === -1) return false;
      unused.splice(index, 1);
    }
    return true;
  }
  if (isRecord(expected)) {
    return isRecord(actual) && Object.entries(expected).every(([key, value]) => key in actual && sameValue(value, actual[key]));
  }
  return Object.is(expected, actual);
}

/** Scores the calls a model made for one prompt against what the prompt expects. */
export function scoreCalls(expected: Pick<EvalPrompt, "tool" | "arguments">, calls: readonly ToolCall[]): CallScore {
  const call = calls.find((candidate) => candidate.name === expected.tool) ?? calls[0];
  if (call === undefined) return { chosen: null, toolMatches: false, argumentsMatch: false, wrong: Object.keys(expected.arguments), pass: false };
  const toolMatches = call.name === expected.tool;
  const input = isRecord(call.input) ? call.input : {};
  const wrong = toolMatches
    ? Object.entries(expected.arguments)
        .filter(([key, value]) => !(key in input) || !sameValue(value, input[key]))
        .map(([key]) => key)
    : Object.keys(expected.arguments);
  const argumentsMatch = toolMatches && wrong.length === 0;
  return { chosen: call.name, toolMatches, argumentsMatch, wrong, pass: argumentsMatch };
}

/** How many prompts passed, out of how many, overall and for each asker. */
export function summarize(rows: readonly { asker: Asker; pass: boolean }[]): Record<"all" | Asker, { passed: number; total: number }> {
  const count = (asker?: Asker) => {
    const mine = rows.filter((row) => asker === undefined || row.asker === asker);
    return { passed: mine.filter((row) => row.pass).length, total: mine.length };
  };
  return { all: count(), manager: count("manager"), staff: count("staff") };
}
