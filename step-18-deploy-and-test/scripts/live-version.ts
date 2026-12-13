// npm run version:staging and npm run version:production (step 18, RELEASE.md): which release answers
// an environment's /mcp, and how often. It signs in the made-up manager (scripts/live-sign-in.ts), asks
// server/discover a number of times (20 by default: npm run version:production -- 50), and counts the
// version in each answer's serverInfo. During a gradual rollout the counts show the split; after a
// rollback, only the previous version should answer.
import { type DeployedMode, deployedEnvironment } from "../environments.ts";
import { loadAccounts, mcpClient, signIn } from "./live-sign-in.ts";

const [mode, times = "20"] = process.argv.slice(2);
deployedEnvironment(mode);
const count = Number(times);
if (!Number.isInteger(count) || count < 1 || count > 200) {
  console.error("Give how many times to ask, from 1 to 200.");
  process.exit(1);
}
const accounts = loadAccounts(mode as DeployedMode);
const { accessToken } = await signIn(accounts.origin, accounts.people.manager);
const client = mcpClient(accounts.origin, accessToken);

/** The version in an answer: the 2026-07-28 spec puts serverInfo in every result's _meta. */
function versionOf(result: Record<string, unknown> | undefined): string {
  const meta = result?._meta as Record<string, { version?: string } | undefined> | undefined;
  const info = meta?.["io.modelcontextprotocol/serverInfo"] ?? (result?.serverInfo as { version?: string } | undefined);
  return info?.version ?? "no version";
}

const counts = new Map<string, number>();
for (let i = 0; i < count; i++) {
  const answer = await client.request("server/discover", {});
  const version = answer.error ? `error ${answer.error.code ?? answer.status}` : versionOf(answer.result);
  counts.set(version, (counts.get(version) ?? 0) + 1);
}
console.log(`${accounts.origin}/mcp, ${count} answers:`);
for (const [version, seen] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`- ${version}: ${seen}`);
