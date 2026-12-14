// npm run evals (specs/step-17-testing-and-observability/spec.md US3, FR-004; plan.md, decision 4).
//
// Runs the tool-choice eval set (evals/tool-choice.json) through the Claude API, in two parts:
// 1. Choice only. The tool definitions come from the production server's tools/list, as the made-up
//    manager (an admin) and staff member each get it. Each prompt goes to Claude with them, and the
//    first call of the expected tool (or else the first call) is scored. Nothing is run.
// 2. The connector run. A few read-only prompts go to Claude with the production server attached through
//    the Claude API's MCP connector, which really calls the tools Claude picks, as the asker.
// It writes evals/results.md, with each prompt's chosen tool and whether it passed.
//
// It reads each setting from the environment (CI secrets) or else the git-ignored .dev.vars, and never
// prints one:
// - ANTHROPIC_API_KEY: a Claude API key from a Claude Console account (platform.claude.com), which is
//   billed separately from a claude.ai plan. Without one the script stops and says so; the step then
//   records the manual pass in both clients instead (NOTES.md).
// - EVALS_MANAGER_TOKEN and EVALS_STAFF_TOKEN (optional): access tokens of a made-up admin and a made-up
//   member of one company. Step 19: without them, the script signs in production's made-up manager and
//   staff member itself (scripts/live-sign-in.ts, from live-accounts.production.json or LIVE_ACCOUNTS).
// - EVALS_SERVER_URL (optional): the /mcp URL to test. Step 19: production by default, as step 19 has no staging (environments.ts).
//
// Step 18, the release gate: `npm run evals -- --gate` also compares part 1's pass rate with
// evals/tool-choice-baseline.json and exits with 1 when it is lower, so CI never offers a production
// deploy for approval after a drop. Without an API key the gate fails closed, and a release follows
// the manual path in RELEASE.md.
//
// `npm run evals -- --dry-run` does everything except calling Claude: it fetches both tool lists and
// checks that every prompt's tool is in its asker's list, so the server side can be checked for free.
//
// The model is Claude Opus 5.5 at medium effort, with the API's default fallback if a request is
// declined. Tools are cached for each asker's prompts, so the 15 prompts after the first read them
// from the cache.
import Anthropic from "@anthropic-ai/sdk";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { ENVIRONMENTS } from "../environments.ts";
import { type Asker, type CallScore, type EvalPrompt, type ToolCall, scoreCalls, summarize } from "../evals/tool-choice-score.ts";
import { loadAccounts, signIn } from "./live-sign-in.ts";

const MODEL = "claude-opus-5-5";
/** Production: step 19 has no staging, where step 18 checked a release first. */
const DEFAULT_SERVER_URL = `${ENVIRONMENTS.production.betterAuthUrl}/mcp`;
/** How many read-only prompts of each asker the connector run sends. */
const CONNECTOR_PROMPTS_PER_ASKER = 3;
/** The most times a connector request that paused is continued. */
const MAX_CONTINUATIONS = 3;
/** The step's folder, wherever the script is started from. */
const STEP = join(import.meta.dirname, "..");
const RESULTS_FILE = join(STEP, "evals", "results.md");

const prompts = (JSON.parse(readFileSync(join(STEP, "evals", "tool-choice.json"), "utf8")) as { prompts: EvalPrompt[] }).prompts;
const dryRun = process.argv.includes("--dry-run");
const gate = process.argv.includes("--gate");

/** Stops with a plain message, without printing anything secret. */
function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

const DEV_VARS = join(STEP, ".dev.vars");
const vars: Record<string, string | undefined> = existsSync(DEV_VARS) ? parseEnv(readFileSync(DEV_VARS, "utf8")) : {};
/** A setting from the environment (CI) or else .dev.vars. */
const setting = (name: string): string | undefined => process.env[name]?.trim() || vars[name]?.trim() || undefined;
const apiKey = setting("ANTHROPIC_API_KEY");
if (gate && !apiKey) {
  stop("Release blocked: the eval gate has no ANTHROPIC_API_KEY, so it can't check the pass rate. Release by the manual path in RELEASE.md instead.");
}
if (!dryRun && !apiKey) {
  stop(
    "No ANTHROPIC_API_KEY in the environment or .dev.vars. The automated evals need Claude API credits (a Claude Console account at " +
      "platform.claude.com, billed apart from claude.ai). Add the key to .dev.vars, or record the manual pass in " +
      "claude.ai and ChatGPT instead (NOTES.md). `npm run evals -- --dry-run` checks the server side without a key.",
  );
}
const serverUrl = setting("EVALS_SERVER_URL") || DEFAULT_SERVER_URL;
const tokens: Record<Asker, string | undefined> = { manager: setting("EVALS_MANAGER_TOKEN"), staff: setting("EVALS_STAFF_TOKEN") };
// The made-up manager and staff member sign in here when no token was given (production in step 19).
if ((!tokens.manager || !tokens.staff) && serverUrl === DEFAULT_SERVER_URL) {
  const accounts = loadAccounts("production");
  tokens.manager ??= (await signIn(accounts.origin, accounts.people.manager)).accessToken;
  tokens.staff ??= (await signIn(accounts.origin, accounts.people.staff, { chooseOrgId: accounts.companies.a })).accessToken;
}
for (const asker of ["manager", "staff"] as const) {
  if (!tokens[asker]) stop(`No EVALS_${asker.toUpperCase()}_TOKEN: the access token of a made-up ${asker === "manager" ? "admin" : "member"} on the server tested.`);
}

/** One tool as the server lists it. */
interface McpTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

/** The server's tools/list for one asker, over MCP's Streamable HTTP with the 2026-07-28 headers. */
async function listTools(token: string): Promise<McpTool[]> {
  const response = await fetch(serverUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "tools/list",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientInfo": { name: "step-19-evals", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
  const text = await response.text();
  if (!response.ok) stop(`tools/list answered HTTP ${response.status}. Is the token still valid (they last an hour)?`);
  // A JSON answer, or a stream whose last data line is the answer.
  const data = text.trim().startsWith("{") ? text : text.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5)).pop();
  const tools = (JSON.parse(data ?? "{}") as { result?: { tools?: McpTool[] } }).result?.tools;
  if (!tools?.length) stop("tools/list answered without tools.");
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

function systemFor(asker: Asker): string {
  return (
    `You are the sales assistant of a company that uses Stockroom, an AI-native back-office app. You are ` +
    `helping the company's ${asker === "manager" ? "sales manager, an admin" : "sales staff member"}. Use a tool whenever one fits the request.`
  );
}

interface Row extends CallScore {
  id: string;
  asker: Asker;
  expected: string;
  note: string;
}

const usage = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
function addUsage(message: Anthropic.Beta.BetaMessage): void {
  usage.input += message.usage.input_tokens;
  usage.cacheRead += message.usage.cache_read_input_tokens ?? 0;
  usage.cacheWrite += message.usage.cache_creation_input_tokens ?? 0;
  usage.output += message.usage.output_tokens;
}

/** Part 1: each prompt with its asker's tools; the calls are scored, never run. */
async function choiceOnly(client: Anthropic, toolsByAsker: Record<Asker, Anthropic.Beta.BetaTool[]>): Promise<Row[]> {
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
    rows.push({ id: prompt.id, asker: prompt.asker, expected: prompt.tool, note, ...scoreCalls(prompt, calls) });
    console.log(`${prompt.id}: ${rows.at(-1)?.pass ? "pass" : "FAIL"} (${rows.at(-1)?.chosen ?? "no tool"})`);
  }
  return rows;
}

/** Part 2: a few read-only prompts with the server attached; the API calls the tools Claude picks. */
async function connectorRun(client: Anthropic): Promise<Row[]> {
  const chosen = (["manager", "staff"] as const).flatMap((asker) =>
    prompts.filter((prompt) => prompt.asker === asker && prompt.readOnly).slice(0, CONNECTOR_PROMPTS_PER_ASKER),
  );
  const rows: Row[] = [];
  for (const prompt of chosen) {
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
    const score = scoreCalls(prompt, calls);
    const note = [stopReason === "refusal" ? "declined" : "", score.chosen && failedCalls.has(score.chosen) ? "the call failed" : ""].filter(Boolean).join("; ");
    rows.push({ id: prompt.id, asker: prompt.asker, expected: prompt.tool, note, ...score, pass: score.pass && note === "" });
    console.log(`${prompt.id} (connector): ${rows.at(-1)?.pass ? "pass" : "FAIL"} (${score.chosen ?? "no tool"})`);
  }
  return rows;
}

function table(rows: Row[]): string {
  const lines = ["| ID | Asker | Expected | Chosen | Arguments | Result |", "| --- | --- | --- | --- | --- | --- |"];
  for (const row of rows) {
    const args = row.toolMatches ? (row.wrong.length === 0 ? "as expected" : `wrong: ${row.wrong.join(", ")}`) : "—";
    const result = (row.pass ? "pass" : "FAIL") + (row.note ? ` (${row.note})` : "");
    lines.push(`| ${row.id} | ${row.asker} | \`${row.expected}\` | ${row.chosen ? `\`${row.chosen}\`` : "no tool"} | ${args} | ${result} |`);
  }
  return lines.join("\n");
}

function counts(rows: Row[]): string {
  const sum = summarize(rows);
  return `${sum.all.passed} of ${sum.all.total} passed (manager ${sum.manager.passed} of ${sum.manager.total}, staff ${sum.staff.passed} of ${sum.staff.total}).`;
}

const toolLists = { manager: await listTools(tokens.manager ?? ""), staff: await listTools(tokens.staff ?? "") };
for (const prompt of prompts) {
  if (!toolLists[prompt.asker].some((tool) => tool.name === prompt.tool)) stop(`${prompt.id}: ${prompt.tool} isn't in the ${prompt.asker}'s tools/list.`);
}
console.log(`tools/list: ${toolLists.manager.length} tools for the manager, ${toolLists.staff.length} for staff; all ${prompts.length} prompts' tools are listed.`);
if (dryRun) {
  console.log("Dry run: Claude wasn't called.");
  process.exit(0);
}

const client = new Anthropic({ apiKey });
const part1 = await choiceOnly(client, { manager: asClaudeTools(toolLists.manager), staff: asClaudeTools(toolLists.staff) });
const part2 = await connectorRun(client);
writeFileSync(
  RESULTS_FILE,
  [
    "# Tool-choice eval results",
    "",
    `Run on ${new Date().toISOString().slice(0, 10)} with ${MODEL} (medium effort) against ${serverUrl}, by \`npm run evals\`.`,
    "",
    "## Part 1: choice only",
    "",
    counts(part1),
    "",
    table(part1),
    "",
    "## Part 2: the connector run (read-only prompts, tools really called)",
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

// Step 18, the release gate: part 1's pass rate against the baseline, compared without rounding.
if (gate) {
  const baseline = JSON.parse(readFileSync(join(STEP, "evals", "tool-choice-baseline.json"), "utf8")) as { passed: number; total: number };
  const now = summarize(part1).all;
  if (now.passed * baseline.total < baseline.passed * now.total) {
    stop(`Release blocked: ${now.passed} of ${now.total} passed, below the baseline of ${baseline.passed} of ${baseline.total}.`);
  }
  console.log(`Gate passed: ${now.passed} of ${now.total}, not below the baseline of ${baseline.passed} of ${baseline.total}.`);
}
