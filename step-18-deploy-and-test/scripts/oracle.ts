// npm run oracle:staging (and oracle:production; specs/step-18-deploy-and-test/spec.md US7, FR-010): asks a
// deployed environment the questions of verification/oracle.md over MCP, as its made-up people, and compares
// each structured result with the answer that the learner worked out. It runs on staging before every
// production release (RELEASE.md). It writes the comparison to verification/oracle-results.<mode>.md,
// prints every mismatch, and exits with 1 when there is one. It changes nothing in the code or the oracle:
// after a mismatch, a person decides which side is wrong.
//
// The cases and the match rule are in scripts/oracle-cases.ts. The only thing it writes on the server is
// one order in company A, when there is none since 1 December 2026: company B's "none" (O10) shows that the
// companies are kept apart only if company A does have an order then.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type DeployedMode, deployedEnvironment } from "../environments.ts";
import { type McpAnswer, loadAccounts, mcpClient, signIn, textOf } from "./live-sign-in.ts";
import { ASKED_AS, CASES, compare, parseOracle } from "./oracle-cases.ts";

const mode = process.argv[2];
deployedEnvironment(mode);
const FOLDER = join(import.meta.dirname, "..", "verification");

const rows = parseOracle(readFileSync(join(FOLDER, "oracle.md"), "utf8"));
const answerTo = (id: string): string => rows.get(id)?.answer ?? "";
const unanswered = CASES.filter((one) => answerTo(one.id) === "").map((one) => one.id);
if (unanswered.length > 0) {
  // Before the server is asked anything, so that nobody can see its answer first and copy it.
  console.error(`No answer yet for ${unanswered.join(", ")}: work them out from verification/seed-rows.csv first. The server wasn't asked.`);
  process.exit(1);
}

/** A tool's structured result, or a stop that says why there is none. */
function structured(answer: McpAnswer, tool: string): unknown {
  const value = answer.result?.structuredContent;
  if (answer.result?.isError === true || value === undefined) {
    throw new Error(`${tool} failed: ${answer.error?.message ?? textOf(answer.result).slice(0, 200)}`);
  }
  return value;
}

const { origin, people, companies } = loadAccounts(mode as DeployedMode);
console.log(`Comparing ${origin} with verification/oracle.md`);
const clients = {
  manager: mcpClient(origin, (await signIn(origin, people.manager)).accessToken),
  staff: mcpClient(origin, (await signIn(origin, people.staff, { chooseOrgId: companies.a })).accessToken),
  other: mcpClient(origin, (await signIn(origin, people.other)).accessToken),
};

const sinceDecember = structured(await clients.manager.callTool("list_orders", { from_date: "2026-12-01" }), "list_orders") as { orders: unknown[] };
if (sinceDecember.orders.length === 0) {
  structured(await clients.staff.callTool("create_order", { customer_id: 7, lines: [{ product_code: "P-02", quantity: 1 }] }), "create_order");
  console.log("Company A had no order since 1 December 2026, so its staff member placed one.");
}

const lines: string[] = [];
let failed = 0;
for (const one of CASES) {
  const server = one.read(structured(await clients[one.asker].callTool(one.tool, one.args), one.tool));
  const oracle = answerTo(one.id);
  const { match, passed } = compare(one, oracle, server);
  if (!passed) failed += 1;
  const result = passed ? (match ? "match" : "differs, as it must") : match ? "MATCHES, AND MUST NOT" : "MISMATCH";
  console.log(`${one.id} ${result}: oracle ${oracle} | server ${server}`);
  lines.push(`| ${one.id} | ${ASKED_AS[one.asker]} | \`${one.tool}\` | ${oracle} | ${server} | ${result} |`);
}

const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
const summary = failed === 0 ? `All ${CASES.length} cases came out as they should.` : `${failed} of ${CASES.length} cases did not come out as they should.`;
writeFileSync(
  join(FOLDER, `oracle-results.${mode}.md`),
  [
    `# The last comparison of ${mode} with the oracle`,
    "",
    `Written by \`npm run oracle:${mode}\` on ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC, at commit ${commit}, against`,
    `${origin}/mcp. The server's answers are its tools' structured results.`,
    "",
    "| ID | Asked as | Tool | Oracle | Server | Result |",
    "| --- | --- | --- | --- | --- | --- |",
    ...lines,
    "",
    summary,
    "",
  ].join("\n"),
);
console.log(summary);
process.exit(failed === 0 ? 0 : 1);
