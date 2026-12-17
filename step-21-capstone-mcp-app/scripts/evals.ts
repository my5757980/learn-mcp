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
// - EVALS_SERVER_URL (optional): the /mcp URL to test. Since step 19: production by default, as step 20 has no staging (environments.ts).
//
// Step 18, the release gate: `npm run evals -- --gate` also compares part 1's pass rate with
// evals/tool-choice-baseline.json and exits with 1 when it is lower, so CI never offers a production
// deploy for approval after a drop. Without an API key the gate fails closed, and a release follows
// the manual path in RELEASE.md.
//
// `npm run evals -- --dry-run` does everything except calling Claude: it fetches both tool lists and
// checks that every prompt's tool is in its asker's list, so the server side can be checked for free.
//
// Step 19: `npm run evals -- --set dashboard` runs the dashboard set (evals/dashboard-intents.json)
// the same way, scored by evals/dashboard-score.ts (the parts each screen needs, and a period by the
// months it means), and writes evals/dashboard-results.md with the parts the model chose. Its system
// prompt says today's date, as claude.ai and ChatGPT do, so "last quarter" means the same months to
// the model and to the scorer. The gate is for the tool-choice set only.
//
// Step 20: `npm run evals -- --set plans` runs the plan set (evals/plan-intents.json), scored as the
// tool-choice set is, and writes evals/plan-results.md. The connector run's calls use the test company's
// credits, as anyone's do (BILLING.md), at most a few a run.
//
// The model is Claude Opus 5.5 at medium effort, with the API's default fallback if a request is
// declined. Tools are cached for each asker's prompts, so the prompts after the first read them from
// the cache.
import Anthropic from "@anthropic-ai/sdk";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { ENVIRONMENTS } from "../environments.ts";
import { type DashboardPrompt, scoreDashboardCalls } from "../evals/dashboard-score.ts";
import { type Asker, type CallScore, type ToolCall, scoreCalls, summarize } from "../evals/tool-choice-score.ts";
import { loadAccounts, signIn } from "./live-sign-in.ts";

const MODEL = "claude-opus-5-5";
/** Production: step 20 has no staging, where step 18 checked a release first. */
const DEFAULT_SERVER_URL = `${ENVIRONMENTS.production.betterAuthUrl}/mcp`;
/** How many read-only prompts of each asker the connector run sends. */
const CONNECTOR_PROMPTS_PER_ASKER = 3;
/** The most times a connector request that paused is continued. */
const MAX_CONTINUATIONS = 3;
/** The step's folder, wherever the script is started from. */
const STEP = join(import.meta.dirname, "..");
/** The eval sets: step 17's tool choice, the default, step 19's dashboard intents and step 20's plan prompts. */
const SETS = {
  "tool-choice": { file: "tool-choice.json", results: "results.md", title: "Tool-choice eval results" },
  dashboard: { file: "dashboard-intents.json", results: "dashboard-results.md", title: "Dashboard eval results" },
  plans: { file: "plan-intents.json", results: "plan-results.md", title: "Plan eval results" },
} as const;
const askedSet = process.argv.includes("--set") ? process.argv[process.argv.indexOf("--set") + 1] : "tool-choice";
const setName =
  (Object.keys(SETS) as (keyof typeof SETS)[]).find((name) => name === askedSet) ??
  stop("Say which set to run: --set tool-choice (the default), --set dashboard or --set plans.");
const set = SETS[setName];
const dashboardRun = setName === "dashboard";
const RESULTS_FILE = join(STEP, "evals", set.results);
/** The run's date, so a preset such as last_quarter means the same months to the model and the scorer. */
const RUN_DATE = new Date();

// A tool-choice prompt is a dashboard prompt without parts, and it is scored as in step 17.
const prompts = (JSON.parse(readFileSync(join(STEP, "evals", set.file), "utf8")) as { prompts: DashboardPrompt[] }).prompts;
const dryRun = process.argv.includes("--dry-run");
const gate = process.argv.includes("--gate");
if (gate && setName !== "tool-choice") stop("The gate compares the tool-choice set with its baseline. Run it without --set.");

/** Scores one prompt's calls by its set's rules. */
function score(prompt: DashboardPrompt, calls: readonly ToolCall[]): CallScore {
  return dashboardRun ? scoreDashboardCalls(prompt, calls, RUN_DATE) : scoreCalls(prompt, calls);
}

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
// The made-up manager and staff member sign in here when no token was given (production since step 19).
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
          "io.modelcontextprotocol/clientInfo": { name: "step-21-evals", version: "1.0.0" },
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
    `helping the company's ${asker === "manager" ? "sales manager, an admin" : "sales staff member"}. Use a tool whenever one fits the request.` +
    // Step 19: the dashboard set says the date, as claude.ai and ChatGPT do. The tool-choice set's prompt is
    // left as it was, so its runs still compare with the baseline.
    (dashboardRun ? ` Today is ${RUN_DATE.toISOString().slice(0, 10)}.` : "")
  );
}

interface Row extends CallScore {
  id: string;
  asker: Asker;
  expected: string;
  note: string;
  /** Step 19: the parts the scored call chose, in its order, when it is the dashboard. */
  parts?: string;
}

/** The parts of the scored call, when it is the dashboard. */
function partsOf(chosen: string | null, calls: readonly ToolCall[]): string | undefined {
  const parts = (calls.find((call) => call.name === chosen)?.input as { parts?: unknown } | undefined)?.parts;
  return chosen === "show_sales_dashboard" && Array.isArray(parts) ? parts.join(", ") : undefined;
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
    const scored = score(prompt, calls);
    rows.push({ id: prompt.id, asker: prompt.asker, expected: prompt.tool, note, ...scored, parts: partsOf(scored.chosen, calls) });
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
    const scored = score(prompt, calls);
    const note = [stopReason === "refusal" ? "declined" : "", scored.chosen && failedCalls.has(scored.chosen) ? "the call failed" : ""].filter(Boolean).join("; ");
    rows.push({ id: prompt.id, asker: prompt.asker, expected: prompt.tool, note, ...scored, parts: partsOf(scored.chosen, calls), pass: scored.pass && note === "" });
    console.log(`${prompt.id} (connector): ${rows.at(-1)?.pass ? "pass" : "FAIL"} (${scored.chosen ?? "no tool"})`);
  }
  return rows;
}

function table(rows: Row[]): string {
  // Step 19: the dashboard set also shows the parts the model chose, since it designs the screen.
  const lines = dashboardRun
    ? ["| ID | Asker | Expected | Chosen | Parts chosen | Arguments | Result |", "| --- | --- | --- | --- | --- | --- | --- |"]
    : ["| ID | Asker | Expected | Chosen | Arguments | Result |", "| --- | --- | --- | --- | --- | --- |"];
  for (const row of rows) {
    const args = row.toolMatches ? (row.wrong.length === 0 ? "as expected" : `wrong: ${row.wrong.join(", ")}`) : "—";
    const result = (row.pass ? "pass" : "FAIL") + (row.note ? ` (${row.note})` : "");
    const parts = dashboardRun ? ` ${row.parts ?? "—"} |` : "";
    lines.push(`| ${row.id} | ${row.asker} | \`${row.expected}\` | ${row.chosen ? `\`${row.chosen}\`` : "no tool"} |${parts} ${args} | ${result} |`);
  }
  return lines.join("\n");
}

function counts(rows: Row[]): string {
  const sum = summarize(rows);
  return `${sum.all.passed} of ${sum.all.total} passed (manager ${sum.manager.passed} of ${sum.manager.total}, staff ${sum.staff.passed} of ${sum.staff.total}).`;
}

const toolLists = { manager: await listTools(tokens.manager ?? ""), staff: await listTools(tokens.staff ?? "") };
for (const prompt of prompts) {
  const listed = toolLists[prompt.asker].find((tool) => tool.name === prompt.tool);
  if (!listed) stop(`${prompt.id}: ${prompt.tool} isn't in the ${prompt.asker}'s tools/list.`);
  // Step 19: and every part a dashboard prompt needs is one the tool lists.
  const listedParts = (listed.inputSchema["properties"] as { parts?: { items?: { enum?: unknown[] } } } | undefined)?.parts?.items?.enum ?? [];
  for (const part of prompt.parts ?? []) {
    if (!listedParts.includes(part)) stop(`${prompt.id}: the part ${part} isn't in ${prompt.tool}'s list of parts.`);
  }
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
    `# ${set.title}`,
    "",
    `Run on ${RUN_DATE.toISOString().slice(0, 10)} with ${MODEL} (medium effort) against ${serverUrl}, by \`npm run evals${setName === "tool-choice" ? "" : ` -- --set ${setName}`}\`.`,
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
console.log(`Part 1: ${counts(part1)}\nPart 2: ${counts(part2)}\nWritten to evals/${set.results}.`);

// Step 18, the release gate: part 1's pass rate against the baseline, compared without rounding.
if (gate) {
  const baseline = JSON.parse(readFileSync(join(STEP, "evals", "tool-choice-baseline.json"), "utf8")) as { passed: number; total: number };
  const now = summarize(part1).all;
  if (now.passed * baseline.total < baseline.passed * now.total) {
    stop(`Release blocked: ${now.passed} of ${now.total} passed, below the baseline of ${baseline.passed} of ${baseline.total}.`);
  }
  console.log(`Gate passed: ${now.passed} of ${now.total}, not below the baseline of ${baseline.passed} of ${baseline.total}.`);
}
