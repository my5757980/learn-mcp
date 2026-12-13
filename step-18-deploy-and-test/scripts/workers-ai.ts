// Workers AI for the scripts that run on the learner's computer (research R3): the same model as the
// Worker's AI binding (bge-m3), with every vector checked by the same function.
//
// The credential, in this order:
// - WORKERS_AI_API_TOKEN, with WORKERS_AI_ACCOUNT_ID, from the git-ignored .env files, for a computer
//   without cf's sign-in. The names aren't ones cf reads, so the token is never used for a deploy;
// - otherwise cf itself (`cf ai run`), signed in as the learner with `cf auth login`, so no new
//   long-lived token exists anywhere. Step 18: this replaced Wrangler's sign-in, which step 08 read
//   from Wrangler's config file, because the bootcamp now runs every Cloudflare job with cf.
// No credential and no account ID is ever printed.
import { BATCH_SIZE, EMBEDDING_MODEL, checkVectors } from "../src/retrieval/embed.ts";
import { CfError, jsonIn, runCf } from "./run-cf.ts";

/** Stops with a plain message, without printing anything secret. */
function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

/** One batch through the REST API with an API token; returns the model's `data`, still unchecked. */
async function embedWithToken(batch: string[], token: string, accountId: string): Promise<unknown> {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${EMBEDDING_MODEL}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text: batch }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    result?: { data?: unknown };
    errors?: { code?: number; message?: string }[];
  };
  // A refused credential is said so, not reported as an unknown account (end-of-step review, T053).
  if (response.status === 401 || response.status === 403) {
    stop(`Cloudflare refused WORKERS_AI_API_TOKEN (HTTP ${response.status}). Check it, or remove it to use cf's sign-in.`);
  }
  if (!response.ok || body.success === false) {
    const why = (body.errors ?? []).map((e) => `${e.code ?? ""} ${e.message ?? ""}`.trim()).join("; ") || "no reason given";
    throw new Error(`Workers AI answered ${response.status}: ${why}`);
  }
  return body.result?.data;
}

/** One batch through `cf ai run`, signed in as the learner; returns the model's `data`, still unchecked. */
async function embedWithCf(batch: string[]): Promise<unknown> {
  let output: string;
  try {
    output = await runCf(["ai", "run", EMBEDDING_MODEL, "--body", JSON.stringify({ text: batch })]);
  } catch (error) {
    if (error instanceof CfError && /not logged in|authenticat/i.test(error.output)) {
      stop("cf isn't signed in to Cloudflare. Run npx cf auth login in this folder, approve it in the browser, then try again.");
    }
    throw error;
  }
  // cf prints the model's answer as JSON: on its own, or under result.
  const parsed = jsonIn(output) as { data?: unknown; result?: { data?: unknown } } | undefined;
  return parsed?.data ?? parsed?.result?.data;
}

/** Embeds texts with bge-m3, in batches, checking every vector. */
export async function embedRemotely(texts: string[]): Promise<number[][]> {
  const token = process.env.WORKERS_AI_API_TOKEN?.trim();
  const accountId = process.env.WORKERS_AI_ACCOUNT_ID?.trim();
  if (token && !accountId) stop("WORKERS_AI_API_TOKEN needs WORKERS_AI_ACCOUNT_ID beside it, in the same .env file, without printing either.");
  const vectors: number[][] = [];
  for (let start = 0; start < texts.length; start += BATCH_SIZE) {
    const batch = texts.slice(start, start + BATCH_SIZE);
    const data = token && accountId ? await embedWithToken(batch, token, accountId) : await embedWithCf(batch);
    vectors.push(...checkVectors(data, batch.length));
  }
  return vectors;
}
