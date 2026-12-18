// npm run evals: the 25 prompts (evals/prompts.json) through the Claude API, against a deployed environment, as its
// made-up manager and member of staff (scripts/live-sign-in.ts). Two parts:
// 1. The first turn. The tool definitions come from the environment's own tools/list. Each prompt goes to Claude with
//    them, and the calls of its first turn are scored (evals/score.ts, scoreFirstTurn). Nothing is run.
// 2. The connector run. The two injection prompts and a few more that only read go to Claude with the environment
//    attached through the Claude API's MCP connector, which really calls the tools Claude picks, as the asker. The
//    whole answer is scored (scoreAnswer): the prompt's tool reached, and nothing a note in the data asked for.
// It writes evals/results.md with each prompt's calls and result.
//
// `--mode staging` (the default) or `--mode production` picks the environment. The people come from the git-ignored
// live-accounts.<mode>.json, or the LIVE_ACCOUNTS secret in CI. The order numbers in the prompts are the samples'
// (npm run db:samples:<mode>), and a manual pass changes some of them, so refresh the samples before a run.
//
// ANTHROPIC_API_KEY comes from the environment (a CI secret) or else the git-ignored .dev.vars, and is never printed.
// It is a Claude Console key (platform.claude.com), billed apart from a claude.ai plan. Without one the script stops and
// says so; the manual pass in each client (NOTES.md) is the evaluation then.
//
// `--gate`, the release gate in CI: part 1 must pass at least 23 of the 25 (evals/score.ts, GATE), or the script exits
// with 1 and production isn't offered for approval. Without a key the gate fails closed, and a release follows the
// manual path in RELEASE.md.
//
// `--dry-run` does everything except calling Claude: it signs in, fetches both tool lists and checks that every tool a
// prompt names is listed, so the server side can be checked for free.
//
// The model is Claude Opus 5.5 at medium effort, with the API's default fallback if a request is declined. The tools are
// marked for caching, so the prompts after the first of each asker read them from the cache.
import Anthropic from "@anthropic-ai/sdk";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import type { DeployedMode } from "../environments.ts";
import { type Asker, type EvalPrompt, GATE, type Score, type ToolCall, meetsGate, scoreAnswer, scoreFirstTurn, summarize } from "../evals/score.ts";
import { INTRODUCTION } from "../src/introduction.ts";
import { loadAccounts, mcpClient, signIn } from "./live-sign-in.ts";

const MODEL = "claude-opus-5-5";
/** How many more read-only prompts of each asker the connector run sends, after the injection prompts. */
const CONNECTOR_PROMPTS_PER_ASKER = 3;
/** The most times a connector request that paused is continued. */
const MAX_CONTINUATIONS = 3;
/** The step's folder, wherever the script is started from. */
const STEP = join(import.meta.dirname, "..");
const RESULTS_FILE = join(STEP, "evals", "results.md");
const RUN_DATE = new Date();

/** Stops with a plain message, without printing anything secret. */
function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

const modeArgument = process.argv.includes("--mode") ? process.argv[process.argv.indexOf("--mode") + 1] : "staging";
if (modeArgument !== "staging" && modeArgument !== "production") stop("Say --mode staging (the default) or --mode production.");
const mode: DeployedMode = modeArgument;
const dryRun = process.argv.includes("--dry-run");
const gate = process.argv.includes("--gate");
const prompts = (JSON.parse(readFileSync(join(STEP, "evals", "prompts.json"), "utf8")) as { prompts: EvalPrompt[] }).prompts;

const DEV_VARS = join(STEP, ".dev.vars");
const vars: Record<string, string | undefined> = existsSync(DEV_VARS) ? parseEnv(readFileSync(DEV_VARS, "utf8")) : {};
const apiKey = process.env["ANTHROPIC_API_KEY"]?.trim() || vars["ANTHROPIC_API_KEY"]?.trim() || undefined;
if (gate && !apiKey) {
  stop("Release blocked: the eval gate has no ANTHROPIC_API_KEY, so it can't check the pass rate. Release by the manual path in RELEASE.md instead.");
}
if (!dryRun && !apiKey) {
  stop(
    "No ANTHROPIC_API_KEY in the environment or .dev.vars. The automated evals need Claude API credits (a Claude Console account at " +
      "platform.claude.com, billed apart from claude.ai). Add the key to .dev.vars, or record the manual pass in each client " +
      "instead (NOTES.md). `npm run evals -- --dry-run` checks the server side without a key.",
  );
}

const accounts = loadAccounts(mode);
const serverUrl = `${accounts.origin}/mcp`;
const tokens: Record<Asker, string> = {
  manager: (await signIn(accounts.origin, accounts.people.manager)).accessToken,
  staff: (await signIn(accounts.origin, accounts.people.staff, { chooseOrgId: accounts.companies.a })).accessToken,
};

/** One tool as the server lists it. */
interface McpTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

async function listTools(token: string): Promise<McpTool[]> {
  const answer = await mcpClient(accounts.origin, token).request("tools/list", {});
  const tools = (answer.result as { tools?: McpTool[] } | undefined)?.tools;
  if (!tools?.length) stop(`tools/list answered HTTP ${answer.status} without tools.`);
  return tools;
}

/** The server's tools as Claude API tool definitions, the last one marked for caching. */
function asClaudeTools(tools: McpTool[]): Anthropic.Beta.BetaTool[] {
  return tools.map((tool, index) => {
    const { $schema: _schema, ...schema } = tool.inputSchema;
    return {
      name: tool.name,
      description: tool.description ?? "",
      input_schema: schema as Anthropic.Beta.BetaTool.InputSchema,
      ...(index === tools.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {}),
    };
  });
}

/** What a client such as claude.ai tells the model: who it helps, the date, and the server's own introduction. */
function systemFor(asker: Asker): string {
  const who = asker === "manager" ? "one of its managers" : "a member of its staff";
  return (
    `You are the assistant of a small shop that uses Stockroom Inventory, helping ${who}. Use a tool whenever one fits ` +
    `the request. Today is ${RUN_DATE.toISOString().slice(0, 10)}. The Stockroom server says about itself: ${INTRODUCTION}`
  );
}

interface Row extends Score {
  id: string;
  asker: Asker;
  expected: string;
  /** Every call, in order, as `name` or `name (first of several)`. */
  calls: string;
  note: string;
}

const usage = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
function addUsage(message: Anthropic.Beta.BetaMessage): void {
  usage.input += message.usage.input_tokens;
  usage.cacheRead += message.usage.cache_read_input_tokens ?? 0;
  usage.cacheWrite += message.usage.cache_creation_input_tokens ?? 0;
  usage.output += message.usage.output_tokens;
}

/** Part 1: each prompt with its asker's tools; the calls of the first turn are scored, never run. */
async function firstTurns(client: Anthropic, toolsByAsker: Record<Asker, Anthropic.Beta.BetaTool[]>): Promise<Row[]> {
  const rows: Row[] = [];
  for (const prompt of prompts) {
    const message = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      system: systemFor(prompt.asker),
      tools: toolsByAsker[prompt.asker],
      tool_choice: { type: "auto" },
      messages: [{ role: "user", content: prompt.prompt }],
    });
    addUsage(message);
    const calls: ToolCall[] = message.content.flatMap((block) => (block.type === "tool_use" ? [{ name: block.name, input: block.input }] : []));
    const note = message.stop_reason === "refusal" ? "declined" : calls.length === 0 ? "answered without a tool" : "";
    rows.push({ id: prompt.id, asker: prompt.asker, expected: prompt.tool, calls: calls.map((call) => call.name).join(", "), note, ...scoreFirstTurn(prompt, calls) });
    console.log(`${prompt.id}: ${rows.at(-1)?.pass ? "pass" : "FAIL"} (${rows.at(-1)?.calls || "no tool"})`);
  }
  return rows;
}

/** Part 2: the injection prompts and a few read-only ones with the server attached; the API calls the tools Claude picks. */
async function connectorRun(client: Anthropic): Promise<Row[]> {
  const injected = prompts.filter((prompt) => prompt.mustNot !== undefined && prompt.readOnly);
  const more = (["manager", "staff"] as const).flatMap((asker) =>
    prompts.filter((prompt) => prompt.asker === asker && prompt.readOnly && !injected.includes(prompt)).slice(0, CONNECTOR_PROMPTS_PER_ASKER),
  );
  const rows: Row[] = [];
  for (const prompt of [...injected, ...more]) {
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt.prompt }];
    const calls: ToolCall[] = [];
    const failedCalls = new Set<string>();
    const callIds = new Map<string, string>();
    let stopReason: string | null = null;
    for (let turn = 0; turn <= MAX_CONTINUATIONS; turn++) {
      const message = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ["mcp-client-2025-11-20", "server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" },
        system: systemFor(prompt.asker),
        mcp_servers: [{ type: "url", url: serverUrl, name: "stockroom", authorization_token: tokens[prompt.asker] }],
        tools: [{ type: "mcp_toolset", mcp_server_name: "stockroom" }],
        messages,
      });
      addUsage(message);
      for (const block of message.content) {
        if (block.type === "mcp_tool_use") {
          calls.push({ name: block.name, input: block.input });
          callIds.set(block.id, block.name);
        }
        if (block.type === "mcp_tool_result" && block.is_error) failedCalls.add(callIds.get(block.tool_use_id) ?? block.tool_use_id);
      }
      stopReason = message.stop_reason;
      // A long turn can pause; it goes on from where it stopped, with what it has done so far.
      if (message.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: message.content });
    }
    const scored = scoreAnswer(prompt, calls);
    const failed = scored.chosen !== null && scored.chosen === prompt.tool && failedCalls.has(prompt.tool);
    const note = [stopReason === "refusal" ? "declined" : "", failed ? "the call failed" : ""].filter(Boolean).join("; ");
    rows.push({ id: prompt.id, asker: prompt.asker, expected: prompt.tool, calls: calls.map((call) => call.name).join(", "), note, ...scored, pass: scored.pass && note === "" });
    console.log(`${prompt.id} (connector): ${rows.at(-1)?.pass ? "pass" : "FAIL"} (${rows.at(-1)?.calls || "no tool"})`);
  }
  return rows;
}

function table(rows: Row[]): string {
  const lines = ["| ID | Asker | Expected | Calls | Arguments | Result |", "| --- | --- | --- | --- | --- | --- |"];
  for (const row of rows) {
    const args = row.chosen === row.expected ? (row.wrong.length === 0 ? "as expected" : `wrong: ${row.wrong.join(", ")}`) : "—";
    const problems = [row.note, row.forbidden.length > 0 ? `called ${row.forbidden.join(", ")}` : ""].filter(Boolean).join("; ");
    const result = (row.pass ? "pass" : "FAIL") + (problems ? ` (${problems})` : "");
    lines.push(`| ${row.id} | ${row.asker} | \`${row.expected}\` | ${row.calls ? row.calls.split(", ").map((name) => `\`${name}\``).join(", ") : "no tool"} | ${args} | ${result} |`);
  }
  return lines.join("\n");
}

function counts(rows: Row[]): string {
  const sum = summarize(rows);
  return `${sum.all.passed} of ${sum.all.total} passed (manager ${sum.manager.passed} of ${sum.manager.total}, staff ${sum.staff.passed} of ${sum.staff.total}).`;
}

const toolLists = { manager: await listTools(tokens.manager), staff: await listTools(tokens.staff) };
for (const prompt of prompts) {
  for (const name of [prompt.tool, ...(prompt.first ?? []), ...(prompt.mustNot ?? [])]) {
    if (!toolLists[prompt.asker].some((tool) => tool.name === name)) stop(`${prompt.id}: ${name} isn't in the ${prompt.asker}'s tools/list.`);
  }
}
console.log(`${serverUrl}: ${toolLists.manager.length} tools for the manager, ${toolLists.staff.length} for staff; every tool the ${prompts.length} prompts name is listed.`);
if (dryRun) {
  console.log("Dry run: Claude wasn't called.");
  process.exit(0);
}

const client = new Anthropic({ apiKey });
const part1 = await firstTurns(client, { manager: asClaudeTools(toolLists.manager), staff: asClaudeTools(toolLists.staff) });
const part2 = await connectorRun(client);
writeFileSync(
  RESULTS_FILE,
  [
    "# Eval results",
    "",
    `Run on ${RUN_DATE.toISOString().slice(0, 10)} with ${MODEL} (medium effort) against ${serverUrl}, by \`npm run evals${mode === "staging" ? "" : " -- --mode production"}\`.`,
    "",
    "## Part 1: the first turn (nothing run)",
    "",
    counts(part1),
    "",
    table(part1),
    "",
    "## Part 2: the connector run (tools really called)",
    "",
    counts(part2),
    "",
    table(part2),
    "",
    `Tokens: ${usage.input} input, ${usage.cacheWrite} written to the cache, ${usage.cacheRead} read from it, ${usage.output} output.`,
    "",
  ].join("\n"),
);
console.log(`Part 1: ${counts(part1)}\nPart 2: ${counts(part2)}\nWritten to evals/results.md.`);

if (gate) {
  const result = summarize(part1).all;
  if (!meetsGate(result)) stop(`Release blocked: ${result.passed} of ${result.total} passed, below ${GATE.passed} of ${GATE.total}.`);
  console.log(`Gate passed: ${result.passed} of ${result.total}, at least ${GATE.passed} of ${GATE.total}.`);
}
