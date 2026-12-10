// npm run eval:retrieval [-- --embedder test] [--threshold <0 to 1>] [--codes] (the step-12-dev branch).
//
// Runs the retrieval question set (evals/retrieval.json) the way search_sales_policy does
// (contracts/scripts-and-ci.md, research R13): as stockroom_app, through the local connection strings
// in .env, with the company set per transaction and the tool's own query. "standard" questions go to
// the demo company in neondb (STANDARD_COMPANY), "saffron" ones to saffron-retail in tenant_saffron.
// Run `npm run embed` for both first. It prints found-in-the-top-three and correct abstentions, per
// company and in all, and each question's top three, so the threshold can be tuned. A report: it
// exits 0 whatever the numbers; test/retrieval-eval.test.ts is the CI check.
//
// --codes compares search by meaning with search by words for three product-code questions (R9).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { maskSecrets } from "../db/mask.ts";
import { setCompany } from "../db/tenant.ts";
import { type Answer, type Company, readQuestions, score } from "../evals/score.ts";
import { type EmbedTexts, type EmbedderName, embed, vectorLiteral } from "../src/retrieval/embed.ts";
import { POLICY_SEARCH, PRODUCT_SEARCH } from "../src/retrieval/search.ts";
import { POLICY_THRESHOLD, PRODUCT_THRESHOLD } from "../src/retrieval/thresholds.ts";
import { type FixedSql, sql } from "../src/sales/db.ts";
import { embedRemotely } from "./workers-ai.ts";

/** The dev company that holds policies/standard: step 05's demo company, in neondb. */
const STANDARD_COMPANY = "stockroom-demo";
const ORG: Record<Company, string> = { standard: STANDARD_COMPANY, saffron: "saffron-retail" };

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const embedder = (option("embedder") ?? "bge-m3") as EmbedderName;
if (embedder !== "bge-m3" && embedder !== "test") {
  console.error("--embedder is bge-m3 (the default) or test.");
  process.exit(1);
}
const embedTexts: EmbedTexts = embedder === "test" ? (texts) => embed({ EMBEDDINGS: "test" }, texts) : embedRemotely;
const threshold = option("threshold") === undefined ? POLICY_THRESHOLD[embedder] : Number(option("threshold"));

// search_sales_policy's own query, run twice per question: with a threshold of -1 (below any
// similarity) to show the top three, and with the chosen threshold for the answer, so the threshold
// is applied to the exact similarity as in the tool, not to the rounded number printed. (The script
// used a query of its own until the end-of-step review, T053.)
const NO_THRESHOLD = -1;

function appClient(variable: string): pg.Client {
  const url = process.env[variable]?.trim();
  if (!url) {
    console.error(`${variable} is missing from .env. Run npm run db:connector first.`);
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 15_000 });
  client.on("error", () => {});
  return client;
}

async function asCompany<T>(client: pg.Client, orgId: string, text: FixedSql, values: unknown[]): Promise<T[]> {
  await client.query("BEGIN READ ONLY");
  try {
    await setCompany(client, orgId);
    const { rows } = await client.query(text.text, [orgId, ...values]);
    return rows as T[];
  } finally {
    await client.query("ROLLBACK").catch(() => {});
  }
}

const clients: Record<Company, pg.Client> = {
  standard: appClient("CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE"),
  saffron: appClient("CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_SAFFRON"),
};

try {
  await clients.standard.connect();
  await clients.saffron.connect();
  if (args.includes("--codes")) {
    await compareCodes();
  } else {
    const questions = readQuestions(JSON.parse(readFileSync(join(import.meta.dirname, "..", "evals", "retrieval.json"), "utf8")));
    const vectors = await embedTexts(questions.map((q) => q.question));
    const answers = new Map<string, Answer>();
    for (const [i, q] of questions.entries()) {
      const search = (limit: number) =>
        asCompany<{ document: string; line: number; similarity: number }>(clients[q.company], ORG[q.company], POLICY_SEARCH, [
          vectorLiteral(vectors[i] ?? []),
          limit,
        ]);
      const top = await search(NO_THRESHOLD);
      const kept = await search(threshold);
      answers.set(q.id, { abstained: kept.length === 0, passages: kept });
      const expected = q.expect === "abstain" ? "abstain" : `${q.expect.document}:${q.expect.line}`;
      console.log(`${q.id} (expects ${expected}): ${top.map((p) => `${p.document}:${p.line} ${p.similarity.toFixed(3)}`).join(", ")}`);
    }
    const result = score(questions, answers);
    for (const company of ["standard", "saffron"] as const) {
      const rows = result.rows.filter((r) => r.company === company);
      console.log(`${company}: ${rows.filter((r) => r.ok).length} of ${rows.length} right (${rows.map((r) => `${r.id} ${r.outcome}`).join("; ")})`);
    }
    console.log(
      `${embedder}, threshold ${threshold}: found in the top three ${result.foundInTopThree} of ${result.answerable}, ` +
        `correct abstentions ${result.correctAbstentions} of ${result.offTopic}`,
    );
  }
} catch (error) {
  console.error(maskSecrets(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
} finally {
  await clients.standard.end().catch(() => {});
  await clients.saffron.end().catch(() => {});
}

/** Three product-code questions: by meaning (the tool's query) and by words (the code itself). */
async function compareCodes(): Promise<void> {
  const BY_CODE = sql`
    SELECT product_code AS code, name FROM public.products WHERE org_id = $1 AND $2 ~* ('\\m' || product_code || '\\M')`;
  const cases = [
    { question: "Is P-05 still in our catalog?", expect: "P-05" },
    { question: "What is product P-12?", expect: "P-12" },
    { question: "Tell me about P-27.", expect: "P-27" },
  ];
  const vectors = await embedTexts(cases.map((c) => c.question));
  for (const [i, c] of cases.entries()) {
    const meaning = await asCompany<{ code: string; similarity: number }>(clients.standard, STANDARD_COMPANY, PRODUCT_SEARCH, [
      vectorLiteral(vectors[i] ?? []),
      PRODUCT_THRESHOLD[embedder],
    ]);
    const words = await asCompany<{ code: string }>(clients.standard, STANDARD_COMPANY, BY_CODE, [c.question]);
    const rank = meaning.findIndex((m) => m.code === c.expect);
    console.log(
      `${c.question} by meaning: ${rank >= 0 ? `found at ${rank + 1}` : "not found"} (${meaning.map((m) => `${m.code} ${m.similarity}`).join(", ") || "nothing above the threshold"}); ` +
        `by words: ${words.some((w) => w.code === c.expect) ? "found" : "not found"}`,
    );
  }
  // Two needs in the user's words, for the product threshold.
  const needs = [
    { need: "something to clean hands when there's no water", expect: "P-27" },
    { need: "a gift for relatives visiting for Eid", expect: "P-25" },
  ];
  const needVectors = await embedTexts(needs.map((n) => n.need));
  for (const [i, n] of needs.entries()) {
    const top = await asCompany<{ code: string; similarity: number }>(clients.standard, STANDARD_COMPANY, PRODUCT_SEARCH, [
      vectorLiteral(needVectors[i] ?? []),
      0,
    ]);
    const rank = top.findIndex((m) => m.code === n.expect);
    console.log(`${n.need}: ${rank >= 0 ? `${n.expect} at ${rank + 1}` : `${n.expect} not in the top five`} (${top.map((m) => `${m.code} ${m.similarity}`).join(", ")})`);
  }
}
