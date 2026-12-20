// npm run oracle:staging (specs/step-21-capstone-mcp-app/spec.md US12, FR-040): asks staging the questions of
// verification/oracle.md over MCP, as its made-up people, and compares each answer with the one that the learner worked
// out. It runs before every production release (RELEASE.md), writes the comparison to verification/oracle-results.md,
// prints every mismatch, and exits with 1 when there is one. It changes nothing in the code or the oracle: after a
// mismatch, the learner decides which side is wrong.
//
// It puts the two sample companies back first, because the answers were worked out from them as they start.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadAccounts, mcpClient, signIn } from "./live-sign-in.ts";
import { CASES } from "./oracle-cases.ts";
import { ASKED_AS, compare, parseOracle } from "./oracle-match.ts";

const PROJECT = join(import.meta.dirname, "..");
const FOLDER = join(PROJECT, "verification");

if (CASES.length === 0) {
  console.error("There are no cases yet: they come from the client's acceptance tests (CLIENT.md).");
  process.exit(1);
}
const rows = parseOracle(readFileSync(join(FOLDER, "oracle.md"), "utf8"), CASES);
const answerTo = (id: string): string => rows.get(id)?.answer ?? "";
const unanswered = CASES.filter((one) => answerTo(one.id) === "").map((one) => one.id);
if (unanswered.length > 0) {
  // Before the server is asked anything, so that nobody can see its answer first and copy it.
  console.error(`No answer yet for ${unanswered.join(", ")}: work them out from verification/rows/ first. The server wasn't asked.`);
  process.exit(1);
}

const { origin, people, companies } = loadAccounts("staging");
const day = () => new Date().toISOString().slice(0, 10);
const started = day();
// A process of its own, so that the owner's address never reaches this one.
execFileSync(process.execPath, ["--env-file=.env.staging", "scripts/samples.ts", "staging"], { cwd: PROJECT, stdio: "inherit" });

console.log(`Comparing ${origin} with verification/oracle.md`);
const clients = {
  manager: mcpClient(origin, (await signIn(origin, people.manager)).accessToken),
  staff: mcpClient(origin, (await signIn(origin, people.staff, { chooseOrgId: companies.a })).accessToken),
  other: mcpClient(origin, (await signIn(origin, people.other)).accessToken),
};

const lines: string[] = [];
let failed = 0;
for (const one of CASES) {
  const server = await one.ask(clients[one.asker]);
  const oracle = answerTo(one.id);
  const { match, passed } = compare(one, oracle, server);
  if (!passed) failed += 1;
  const result = passed ? (match ? "match" : "differs, as it must") : match ? "MATCHES, AND MUST NOT" : "MISMATCH";
  console.log(`${one.id} ${result}: oracle ${oracle} | server ${server}`);
  lines.push(`| ${one.id} | ${ASKED_AS[one.asker]} | ${one.tools} | ${oracle} | ${server} | ${result} |`);
}
if (day() !== started) {
  // The samples count from the day they were filled, so "in the last 28 days" has moved by one since then.
  console.error("Midnight (UTC) passed during the comparison, so it says nothing. Run it again.");
  process.exit(1);
}

const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
const summary = failed === 0 ? `All ${CASES.length} cases came out as they should.` : `${failed} of ${CASES.length} cases did not come out as they should.`;
writeFileSync(
  join(FOLDER, "oracle-results.md"),
  [
    "# The last comparison with the oracle",
    "",
    `Written by \`npm run oracle:staging\` on ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC, at commit ${commit}, against`,
    `${origin}/mcp. The server's answers are its tools' structured results.`,
    "",
    "| ID | Asked as | Tools | Oracle | Server | Result |",
    "| --- | --- | --- | --- | --- | --- |",
    ...lines,
    "",
    summary,
    "",
  ].join("\n"),
);
console.log(summary);
process.exit(failed === 0 ? 0 : 1);
