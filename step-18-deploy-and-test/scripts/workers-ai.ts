// Workers AI's REST API, for the scripts that run on the learner's computer (research R3): the same
// model as the Worker's AI binding (bge-m3), with every vector checked by the same function.
//
// The credential, in this order:
// - WORKERS_AI_API_TOKEN from the git-ignored .env or .env.live, under a name Wrangler doesn't read,
//   so it is never used for a deploy (README prompt 4);
// - otherwise Wrangler's own sign-in (its OAuth token has the ai:write scope), read from Wrangler's
//   config file when the script runs, so no new long-lived token exists anywhere (the learner's
//   choice, 2026-12-07). If it has expired, any wrangler command renews it.
// The account ID comes from WORKERS_AI_ACCOUNT_ID, or else from Wrangler's account cache in this
// folder. No credential and no account ID is ever printed.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { BATCH_SIZE, EMBEDDING_MODEL, checkVectors } from "../src/retrieval/embed.ts";

/** Stops with a plain message, without printing anything secret. */
function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Wrangler's OAuth token from its config file, or undefined when Wrangler isn't signed in. */
function wranglerToken(): string | undefined {
  const folders = [
    process.env.APPDATA ? join(process.env.APPDATA, "xdg.config", ".wrangler") : undefined,
    join(homedir(), ".config", ".wrangler"),
    join(homedir(), ".wrangler"),
  ];
  for (const folder of folders) {
    const file = folder === undefined ? undefined : join(folder, "config", "default.toml");
    if (file === undefined || !existsSync(file)) continue;
    const toml = readFileSync(file, "utf8");
    const token = /^oauth_token\s*=\s*"([^"]+)"/m.exec(toml)?.[1];
    const expires = /^expiration_time\s*=\s*"([^"]+)"/m.exec(toml)?.[1];
    if (token && expires && Date.parse(expires) < Date.now() + 60_000) {
      stop("Wrangler's sign-in has expired. Run any wrangler command once, such as npx wrangler whoami, then try again.");
    }
    if (token) return token;
  }
  return undefined;
}

function token(): string {
  const value = process.env.WORKERS_AI_API_TOKEN?.trim() || wranglerToken();
  if (!value) {
    stop(
      "No credential for Workers AI: sign Wrangler in (npx wrangler login), or put a Cloudflare API token with " +
        "Workers AI rights in .env as WORKERS_AI_API_TOKEN=…, without printing it (quickstart.md, section 4).",
    );
  }
  return value;
}

/** The account ID: WORKERS_AI_ACCOUNT_ID, Wrangler's account cache, or the only account the credential sees. */
async function account(auth: string): Promise<string> {
  const fromEnv = process.env.WORKERS_AI_ACCOUNT_ID?.trim();
  if (fromEnv) return fromEnv;
  const cache = "node_modules/.cache/wrangler/wrangler-account.json";
  const cached = existsSync(cache) ? (JSON.parse(readFileSync(cache, "utf8")) as { account?: { id?: string } }).account?.id : undefined;
  if (cached) return cached;
  const response = await fetch("https://api.cloudflare.com/client/v4/accounts", { headers: { Authorization: `Bearer ${auth}` } });
  // A refused credential is said so, not reported as an unknown account (end-of-step review, T053).
  if (response.status === 401 || response.status === 403) {
    stop(
      `Cloudflare refused the credential (HTTP ${response.status}). Run npx wrangler login again, or check ` +
        "WORKERS_AI_API_TOKEN in .env.",
    );
  }
  const body = (await response.json().catch(() => ({}))) as { success?: boolean; result?: { id?: string }[] };
  const accounts = body.success ? (body.result ?? []) : [];
  const only = accounts.length === 1 ? accounts[0]?.id : undefined;
  if (!only) {
    stop(
      `The credential sees ${accounts.length} Cloudflare accounts, so the script can't choose one. Put the account ` +
        "to use in .env as WORKERS_AI_ACCOUNT_ID=…, without printing it.",
    );
  }
  return only;
}

/** Embeds texts with bge-m3 through the REST API, in batches, checking every vector. */
export async function embedRemotely(texts: string[]): Promise<number[][]> {
  const auth = token();
  const url = `https://api.cloudflare.com/client/v4/accounts/${await account(auth)}/ai/run/${EMBEDDING_MODEL}`;
  const vectors: number[][] = [];
  for (let start = 0; start < texts.length; start += BATCH_SIZE) {
    const batch = texts.slice(start, start + BATCH_SIZE);
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: batch }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      result?: { data?: unknown };
      errors?: { code?: number; message?: string }[];
    };
    if (!response.ok || body.success === false) {
      const why = (body.errors ?? []).map((e) => `${e.code ?? ""} ${e.message ?? ""}`.trim()).join("; ") || "no reason given";
      throw new Error(`Workers AI answered ${response.status}: ${why}`);
    }
    vectors.push(...checkVectors(body.result?.data, batch.length));
  }
  return vectors;
}
